'use strict';
const { app, BrowserWindow, screen, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { ffmpegArgs, FORMATE, TEMPO, basis, baueFilter, normModus, messwerte, eingaben } = require('./filter');

// ffmpeg liegt im Installer ausserhalb des asar-Archivs
const FFMPEG = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

const argv = process.argv.slice(1);
const flag = (n) => { const a = argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
const TEST = !!flag('test-js') || !!flag('test-shot') || !!flag('test-video');
if (process.env.KLANGSCHNITT_TEST || TEST) app.setPath('userData', path.join(app.getPath('temp'), 'klangschnitt-test'));
// Film fürs Erklärvideo: auch weiterzeichnen, wenn das Fenster verdeckt ist
if (flag('test-film')) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let win = null;
const AUDIO = /\.(mp3|wav|flac|m4a|aac|ogg|oga|opus|aif|aiff|aifc|wma|mp4|webm)$/i;
const ersteDatei = (liste) => liste.find((a) => AUDIO.test(a) && fs.existsSync(a)) || null;
let offeneDatei = ersteDatei(argv);

if (!TEST && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, args) => {
  const d = ersteDatei(args.slice(1));
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
    if (d) win.webContents.send('datei-oeffnen', d);
  }
});

function fenster() {
  win = new BrowserWindow({
    width: flag('test-film') ? 1280 : flag('test-video') ? 1600 : 1280, height: flag('test-film') ? 720 : flag('test-video') ? 900 : 960, useContentSize: !!flag('test-video'), minWidth: flag('test-film') ? 600 : 1000, minHeight: flag('test-film') ? 400 : 760,
    ...(flag('test-film') ? { frame: false, x: 0, y: 0, focusable: false } : {}),
    backgroundColor: '#14161b', title: 'Nicole schneidet den Song', show: !flag('test-shot'),
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { backgroundThrottling: !flag('test-film'), additionalArguments: TEST ? ['--test-modus'] : [], preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  win.removeMenu();
  // Auf kleineren Bildschirmen das ganze Fenster nutzen, damit die Teile-Leiste Platz hat
  if (!flag('test-shot') && !flag('test-video') && screen.getPrimaryDisplay().workAreaSize.height < 1000) win.maximize();
  // Prüfmodus: kleinstes Fenster nachstellen (--test-breite=1000)
  if (flag('test-breite')) win.setSize(Number(flag('test-breite')), 760);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Erklärvideo: Bilder aus dem Programm aufnehmen (nur im Prüfmodus)
  if (flag('test-video')) {
    win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(flag('test-film') ? 0.85 : 0.8));
    ipcMain.handle('test-bild', async (_e, datei) => { const b = await win.webContents.capturePage(); fs.writeFileSync(datei, b.toPNG()); return b.getSize(); });
  }
  // Echte Filmaufnahme (nur Prüfmodus): jedes gezeichnete Bild als JPEG mit Zeitstempel,
  // Maus- und Tastenereignisse wie von einer echten Maus
  if (flag('test-film')) {
    // Die echte Maus und Tastatur gehen durch das Filmfenster hindurch: man kann daneben weiterarbeiten
    win.setIgnoreMouseEvents(true);
    let film = null;
    ipcMain.handle('test-film', (_e, an, ordner) => {
      if (an) {
        fs.mkdirSync(ordner, { recursive: true });
        film = { ordner, n: 0, liste: [], letzt: 0, t0: Date.now() };
        win.webContents.beginFrameSubscription(false, (img) => {
          const t = Date.now();
          if (!film || t - film.letzt < 30) return;
          film.letzt = t;
          const datei = path.join(film.ordner, `b${String(++film.n).padStart(6, '0')}.jpg`);
          fs.writeFile(datei, img.toJPEG(92), () => {});
          film.liste.push([t, path.basename(datei)]);
        });
        win.webContents.invalidate();
        return film.t0;
      }
      win.webContents.endFrameSubscription();
      fs.writeFileSync(path.join(film.ordner, 'bilder.json'), JSON.stringify(film.liste));
      const n = film.n; film = null;
      return n;
    });
    ipcMain.handle('test-maus', (_e, typ, x, y, opt = {}) => {
      const z = win.webContents.getZoomFactor();
      win.webContents.sendInputEvent({ type: typ, x: Math.round(x * z), y: Math.round(y * z), button: opt.button || 'left', clickCount: opt.clickCount || 1, modifiers: opt.modifiers || [], ...(typ === 'mouseWheel' ? { deltaX: 0, deltaY: opt.deltaY || 0, canScroll: true } : {}) });
    });
    ipcMain.handle('test-taste', (_e, typ, keyCode, modifiers = []) => win.webContents.sendInputEvent({ type: typ, keyCode, modifiers }));
    ipcMain.handle('test-datei', (_e, datei, daten) => { fs.writeFileSync(datei, Buffer.from(daten)); return true; });
    ipcMain.handle('test-zeit', () => Date.now());
  }
  win.webContents.on('did-finish-load', async () => {
    if (offeneDatei) win.webContents.send('datei-oeffnen', offeneDatei);
    const js = flag('test-js');
    if (js) {
      try {
        const r = await win.webContents.executeJavaScript(fs.readFileSync(js, 'utf8'));
        if (r !== undefined) console.log(JSON.stringify(r));
      } catch (e) { console.error('TESTFEHLER', e.message); }
      if (flag('test-ende')) app.exit(0);
    }
    const shot = flag('test-shot');
    if (shot) {
      await new Promise((r) => setTimeout(r, Number(flag('test-wait') || 1500)));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(shot, img.toPNG());
      app.exit(0);
    }
  });
}

// ---------- ffmpeg ----------
function lauf(args, { roh = false, aufFortschritt, dauer } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, args, { windowsHide: true });
    const teile = [];
    let fehler = '';
    if (roh) p.stdout.on('data', (d) => teile.push(d));
    p.stderr.on('data', (d) => {
      const s = d.toString();
      fehler = (fehler + s).slice(-6000);
      if (aufFortschritt && dauer) {
        const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
        if (m) aufFortschritt(Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / dauer));
      }
    });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) resolve(roh ? Buffer.concat(teile) : fehler);
      else reject(new Error(fehler.split('\n').filter(Boolean).slice(-3).join(' ')));
    });
  });
}

// Angaben zur Datei aus der ffmpeg-Ausgabe lesen
async function info(datei) {
  const p = spawn(FFMPEG, ['-hide_banner', '-i', datei], { windowsHide: true });
  const txt = await new Promise((r) => { let s = ''; p.stderr.on('data', (d) => (s += d)); p.on('close', () => r(s)); });
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(txt);
  const b = /bitrate: (\d+) kb\/s/.exec(txt);
  const a = /Audio: ([^,\n]+)/.exec(txt);
  return {
    dauer: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    kbit: b ? +b[1] : 0,
    codec: a ? a[1].trim() : '',
  };
}

// Ganze Datei als 44,1 kHz Stereo 16 Bit (für Wellenform und Vorschau)
function pcm(datei, tempo) {
  const args = ['-hide_banner', '-loglevel', 'error', '-i', datei, '-vn', '-ac', '2', '-ar', '44100'];
  if (tempo && Math.abs(tempo - 1) > 0.001) args.push('-af', TEMPO(tempo));
  args.push('-f', 's16le', 'pipe:1');
  return lauf(args, { roh: true });
}

function frei(ziel) {
  if (!fs.existsSync(ziel)) return ziel;
  const { dir, name, ext } = path.parse(ziel);
  for (let i = 2; ; i++) {
    const p = path.join(dir, `${name} (${i})${ext}`);
    if (!fs.existsSync(p)) return p;
  }
}

async function speichern(quelle, ziel, einst, format, fortschritt) {
  const liste = einst.quellen && einst.quellen.length ? einst.quellen : [quelle];
  if (liste.some((q) => path.resolve(q).toLowerCase() === path.resolve(ziel).toLowerCase())) throw new Error('Das Original wird nie überschrieben. Wähle einen anderen Namen.');
  const tmp = ziel + '.klangschnitt-tmp.' + (FORMATE[format] || FORMATE.mp3).ext;
  // Normalisieren: zuerst das fertige Ergebnis genau messen (erste Hälfte des Balkens)
  const norm = normModus(einst);
  let e2 = einst;
  if (norm) {
    const { graph, dauer } = baueFilter({ ...einst, nurMessen: true });
    const txt = await lauf(['-hide_banner', ...eingaben(liste, einst), '-filter_complex', graph, '-map', '[aus]', '-f', 'null', '-'],
      { aufFortschritt: (p) => fortschritt(p / 2), dauer });
    e2 = { ...einst, messung: messwerte(txt, norm) };
  }
  const machen = async (mitBild) => {
    const { args, dauer } = ffmpegArgs(liste, tmp, e2, format, mitBild);
    await lauf(args, { aufFortschritt: (p) => fortschritt(norm ? 0.5 + p / 2 : p), dauer });
  };
  try {
    try { await machen(true); } catch { await machen(false); }
    fs.renameSync(tmp, ziel);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  return ziel;
}

// ---------- Vorlagen ----------
const vorlagenDatei = () => path.join(app.getPath('userData'), 'vorlagen.json');
const einstDatei = () => path.join(app.getPath('userData'), 'einstellungen.json');
const lies = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const schreib = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); };

// ---------- IPC ----------
// Letzter Ordner beim Öffnen wird gemerkt (Wunsch 20.12.2026: nicht jedes Mal zurücksuchen)
const ORDNER_DATEI = () => path.join(app.getPath('userData'), 'letzter-ordner.json');
ipcMain.handle('oeffnen-dialog', async (_e, mehrere) => {
  const letzter = lies(ORDNER_DATEI(), {}).ordner;
  const r = await dialog.showOpenDialog(win, {
    ...(letzter && fs.existsSync(letzter) ? { defaultPath: letzter } : {}),
    title: mehrere ? 'Mehrere Musikdateien wählen' : 'Musikdatei öffnen',
    properties: mehrere ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [{ name: 'Musik', extensions: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'aif', 'aiff', 'aifc', 'wma'] }, { name: 'Alle Dateien', extensions: ['*'] }],
  });
  if (!r.canceled && r.filePaths[0]) try { schreib(ORDNER_DATEI(), { ordner: path.dirname(r.filePaths[0]) }); } catch {}
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('ordner-dialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Zielordner wählen', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('speichern-dialog', async (_e, vorschlag, format) => {
  const ext = (FORMATE[format] || FORMATE.mp3).ext;
  const r = await dialog.showSaveDialog(win, {
    title: 'Bearbeitetes Lied speichern', defaultPath: frei(vorschlag),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  return r.canceled ? null : r.filePath;
});
ipcMain.handle('laden', async (_e, datei) => {
  try { if (datei && fs.existsSync(datei)) schreib(ORDNER_DATEI(), { ordner: path.dirname(datei) }); } catch {}
  const [i, daten] = await Promise.all([info(datei), pcm(datei)]);
  return { ...i, name: path.basename(datei), pfad: datei, daten };
});
ipcMain.handle('gestreckt', (_e, dateien, tempo, teile, uebergang, kurveUeber) => {
  const datei = Array.isArray(dateien) ? dateien[0] : dateien;
  if (!teile || !teile.length) return pcm(datei, tempo);
  // Zusammengesetzte Teile, gleiche Rechnung wie beim Speichern, dann gestreckt
  const b = basis({ teile, uebergang, kurveUeber });
  const graph = [...b.zeilen, `[roh]${Math.abs(tempo - 1) > 0.001 ? TEMPO(tempo) : 'anull'},aresample=44100[aus]`].join(';');
  return lauf(['-hide_banner', '-loglevel', 'error', ...eingaben([].concat(dateien), { teile, uebergang }), '-filter_complex', graph, '-map', '[aus]', '-ac', '2', '-ar', '44100', '-f', 's16le', 'pipe:1'], { roh: true });
});
ipcMain.handle('speichern', (e, quelle, ziel, einst, format) =>
  speichern(quelle, ziel, einst, format, (p) => e.sender.send('fortschritt', p)));
ipcMain.handle('zielname', (_e, quelle, ordner, format) => {
  const { name } = path.parse(quelle);
  return frei(path.join(ordner || path.dirname(quelle), `${name} (bearbeitet).${(FORMATE[format] || FORMATE.mp3).ext}`));
});
ipcMain.handle('zeigen', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('vorlagen-lesen', () => lies(vorlagenDatei(), []));
ipcMain.handle('vorlagen-schreiben', (_e, v) => schreib(vorlagenDatei(), v));
ipcMain.handle('einst-lesen', () => lies(einstDatei(), {}));
ipcMain.handle('einst-schreiben', (_e, v) => schreib(einstDatei(), v));
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('update-jetzt', () => {
  if (updateBereit && autoUpdater) autoUpdater.quitAndInstall(true, true);
});
ipcMain.handle('update-suchen', async () => {
  if (!autoUpdater) return 'nicht verfügbar';
  try {
    const r = await autoUpdater.checkForUpdates();
    if (!r || !r.updateInfo || r.updateInfo.version === app.getVersion()) return 'aktuell';
    return 'lädt';
  } catch { return 'fehler'; }
});

// ---------- Updates ----------
let autoUpdater = null;
let updateBereit = false;
function updates() {
  if (!app.isPackaged || TEST) return;
  try {
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('error', () => {});
    autoUpdater.on('update-downloaded', (i) => {
      updateBereit = true;
      if (win) win.webContents.send('update-bereit', i.version);
    });
    const pruefen = () => autoUpdater.checkForUpdates().catch(() => {});
    pruefen();
    setInterval(pruefen, 4 * 60 * 60 * 1000);
  } catch {}
}

app.whenReady().then(() => { fenster(); updates(); });
app.on('window-all-closed', () => app.quit());
