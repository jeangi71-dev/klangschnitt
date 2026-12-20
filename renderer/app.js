'use strict';
const $ = (id) => document.getElementById(id);
const ton = new Ton.Spieler();

const STANDARD = { start: 0, ende: 0, lautDb: 0, tempo: 1, einblenden: 0, ausblenden: 0, effektAnfang: 'kein', effektEnde: 'kein', normalisieren: 'aus', kurveEin: 'sinus', kurveAus: 'sinus', kurveUeber: 'sinus',
  teile: [], uebergang: 0.5, marken: [], zaehler: 0, stumm: [], solo: [] };
let E = { ...STANDARD };
// Teile: { q, z (Quelle in s), nr (Nummer/Farbe) }. Markierungen: { a, b, nr }.
const FARBEN = ['#2fbf8a', '#f0b44a', '#ff6b9a', '#5bc0eb', '#c38bff', '#ff9f43', '#7ed957', '#4f8cff'];
const farbe = (nr) => FARBEN[(nr - 1) % FARBEN.length];
// Jedes Lied hat seine Farbe (Reiter, Welle, Spurkopf), damit man sofort sieht, in welchem Lied man ist (20.12.2026)
const LIEDFARBEN = ['#4f8cff', '#ff6b9a', '#5bc0eb', '#c38bff', '#ff9f43', '#7ed957', '#f0b44a', '#2fbf8a'];
const liedFarbe = (i) => LIEDFARBEN[i % LIEDFARBEN.length];
let wahl = -1;        // gewählter Teil in der Leiste
let kopfA = 0;        // Abspielposition in den zusammengesetzten Teilen (s, vor dem Tempo)
let arr = null;       // zusammengesetzte Teile als AudioBuffer (Tempo 100 %)
let arrSchluessel = '';
const hatTeile = () => E.teile.length > 0;
// Spur stumm (M) oder solo (S) wie in WaveLab: Teile stummer Spuren klingen nicht, bleiben aber an ihrem Platz
const spurStumm = (s) => ((E.solo || []).length ? !(E.solo || []).includes(s) : (E.stumm || []).includes(s));
const teileWirk = () => E.teile.map((t) => (spurStumm(t.s || 0) ? { ...t, g: -90 } : t));
const teilSchluessel = () => JSON.stringify([teileWirk().map((t) => [t.s || 0, t.q, t.z, t.g || 0, t.f || 1]), E.uebergang, E.kurveUeber]);
// Muss ffmpeg rechnen? (Tempo oder ein Teil mit eigenem Tempo)
const mussStrecken = () => E.tempo !== 1 || E.teile.some((t) => Math.abs((t.f || 1) - 1) > 0.0005);
// Anfang jedes Teils im Ergebnis (s, vor dem Tempo)
const teilAnfaenge = () => Ton.teilPlan(E.teile, E.uebergang).an;
const rohLaenge = () => (hatTeile() ? Ton.teilPlan(E.teile, E.uebergang).laenge : E.ende - E.start);
// Stelle im Ergebnis → Stelle in der Originaldatei
function quelleVon(a) {
  const an = teilAnfaenge();
  for (let i = E.teile.length - 1; i >= 0; i--) if (a >= an[i]) return Math.min(E.teile[i].z, E.teile[i].q + (a - an[i]) * (E.teile[i].f || 1));
  return E.teile[0] ? E.teile[0].q : 0;
}
function arrAktuell() {
  if (!hatTeile() || !orig) { arr = null; arrSchluessel = ''; return; }
  const k = teilSchluessel();
  if (k !== arrSchluessel) { arr = Ton.zusammensetzen(ton.ctx, quellen.map((q) => q.buf), teileWirk(), E.uebergang, E.kurveUeber); arrSchluessel = k; }
}
let datei = null;     // { pfad, name, dauer, kbit }
let orig = null;      // AudioBuffer
let welle = null;     // Spitzenwerte für die Breite der Leinwand
let normDb = 0;
let kopf = 0;         // Abspielposition in der Originaldatei (s)
const gestreckt = new Map(); // tempo → AudioBuffer
let rechnet = null;   // laufende Streckung
const verlauf = [];
let vorlagen = [];
let einst = {};

const EIGENE = 'eigene';
const VORLAGEN = [
  { id: 'sanft', name: 'Sanft ein und aus', e: { einblenden: 2, ausblenden: 4, effektAnfang: 'kein', effektEnde: 'kein' }, schnitt: 'stille' },
  { id: 'party', name: 'Party-Übergang', e: { einblenden: 0.5, ausblenden: 6, effektAnfang: 'kein', effektEnde: 'echo' }, schnitt: 'stille' },
  { id: 'klingelton', name: 'Klingelton 30 s', e: { einblenden: 1, ausblenden: 3, effektAnfang: 'kein', effektEnde: 'kein', normalisieren: '-14' }, schnitt: 'refrain' },
  { id: 'radio', name: 'Radio-Intro', e: { einblenden: 3, ausblenden: 3, effektAnfang: 'radio', effektEnde: 'kein' } },
  { id: 'bremse', name: 'Schluss mit Bremse', e: { einblenden: 0, ausblenden: 1.5, effektAnfang: 'kein', effektEnde: 'bremse' } },
  { id: 'hall', name: 'Ausklang mit Hall', e: { einblenden: 0, ausblenden: 5, effektAnfang: 'kein', effektEnde: 'hall' } },
];

// ---------- Hilfen ----------
function zeit(s, zehntel = true) {
  s = Math.max(0, s || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  if (!zehntel) return `${m}:${String(Math.floor(r)).padStart(2, '0')}`;
  const ganz = Math.floor(r);
  return `${m}:${String(ganz).padStart(2, '0')},${Math.floor((r - ganz) * 10)}`;
}
const dauerNeu = () => rohLaenge() / E.tempo;
const ausgabeZeit = () => (hatTeile() ? kopfA : kopf - E.start) / E.tempo;
let toastUhr = null;
function meldung(text, ms = 3200) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastUhr);
  toastUhr = setTimeout(() => (t.hidden = true), ms);
}
function merken() {
  verlauf.push(JSON.stringify(E));
  if (verlauf.length > 100) verlauf.shift();
  $('rueck').disabled = false;
}
function rueckgaengig() {
  if (!verlauf.length) return;
  const alt = E;
  E = JSON.parse(verlauf.pop());
  $('rueck').disabled = !verlauf.length;
  if (alt.tempo !== E.tempo || JSON.stringify(alt.teile) !== JSON.stringify(E.teile)) tempoVorbereiten();
  wahl = Math.min(wahl, E.teile.length - 1);
  alles();
  neuStarten();
}

// ---------- Datei laden ----------
async function laden(pfad) {
  if (!pfad) return;
  ton.stopp(true);
  $('laedt').hidden = false;
  $('laedtText').textContent = 'Wird geladen …';
  try {
    const r = await ks.laden(pfad);
    const buf = Ton.zuPuffer(ton.ctx, r.daten);
    if (buf.duration < 0.2) throw new Error('Kein Ton gefunden');
    orig = buf;
    datei = { pfad: r.pfad, name: r.name, dauer: buf.duration, kbit: r.kbit };
    gestreckt.clear();
    bpmCache.clear();
    verlauf.length = 0;
    $('rueck').disabled = true;
    const tempoAlt = E.tempo;
    E = { ...E, start: 0, ende: buf.duration, teile: [], marken: [], zaehler: 0, quellen: [r.pfad] };
    quellen = [{ pfad: r.pfad, name: r.name, dauer: buf.duration, buf }];
    aktiv = 0;
    miniCache.clear();
    E.tempo = tempoAlt;
    kopf = 0; kopfA = 0; wahl = -1;
    welle = null;
    $('leer').hidden = true;
    $('dateiInfo').innerHTML = '';
    $('dateiInfo').append('· ');
    const b = document.createElement('b');
    b.textContent = datei.name;
    $('dateiInfo').append(b, ` · ${zeit(buf.duration, false)}${datei.kbit ? ` · ${datei.kbit} kbit/s` : ''}`);
    document.title = `${datei.name} – Nicole schneidet den Song`;
    // Gewählte Vorlage mit automatischem Schnitt gleich anwenden
    const v = alleVorlagen().find((x) => x.id === $('vorlage').value);
    if (v && v.schnitt) schneiden(v.schnitt, true);
    if (E.tempo !== 1) tempoVorbereiten();
    alles();
    setTimeout(() => tipp('welle', 'Ziehe mit der Maus über die Welle, um einen Teil zu markieren. Mit dem Mausrad zoomst du hinein, um genauer zu schneiden.', cv), 600);
  } catch (e) {
    meldung('Diese Datei lässt sich nicht öffnen. ' + kurz(e));
  } finally {
    $('laedt').hidden = true;
  }
}
const kurz = (e) => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 160);

// Tempo: gestreckten Ton in Studioqualität vorbereiten (gleiche Rechnung wie beim Speichern)
// Schlüssel der gestreckten Fassung: Tempo und bei Teilen auch deren Reihenfolge
const streckSchluessel = () => E.tempo + (hatTeile() ? '|' + teilSchluessel() : '');
function tempoVorbereiten() {
  const k = streckSchluessel();
  if (!datei || !mussStrecken() || gestreckt.has(k)) return Promise.resolve();
  const t = E.tempo;
  const pfad = datei.pfad;
  if (rechnet && rechnet.k === k) return rechnet.p;
  const p = ks.gestreckt(hatTeile() ? quellen.map((q) => q.pfad) : pfad, t, hatTeile() ? teileWirk().map(({ s, q, z, g, f }) => ({ s: s || 0, q, z, g: g || 0, f: f || 1 })) : null, E.uebergang, E.kurveUeber).then((u8) => {
    if (!datei || datei.pfad !== pfad) return;
    if (gestreckt.size > 3) gestreckt.delete(gestreckt.keys().next().value);
    gestreckt.set(k, Ton.zuPuffer(ton.ctx, u8));
  }).finally(() => { if (rechnet && rechnet.k === k) rechnet = null; zeigeRechnen(); });
  rechnet = { k, p };
  zeigeRechnen();
  return p;
}
function zeigeRechnen() {
  const an = !!rechnet && rechnet.k === streckSchluessel();
  $('laedt').hidden = !an;
  if (an) $('laedtText').textContent = E.tempo !== 1 ? `Tempo ${Math.round(E.tempo * 100)} % wird in Studioqualität berechnet …` : 'Teile werden im Takt angeglichen …';
}

// ---------- Abspielen ----------
async function spielen(abX) {
  if (!orig) return;
  const k = streckSchluessel();
  if (mussStrecken() && !gestreckt.has(k)) {
    await tempoVorbereiten();
    if (!gestreckt.has(k) || k !== streckSchluessel()) return;
  }
  arrAktuell();
  // Quelle: ganzes Lied (mit Anfang/Ende) oder die zusammengesetzten Teile (ab 0)
  const puffer = mussStrecken() ? gestreckt.get(k) : hatTeile() ? arr : orig;
  const bereich = hatTeile() ? { start: 0, ende: rohLaenge() } : { start: E.start, ende: E.ende };
  if (abX === undefined) abX = Math.max(0, ausgabeZeit());
  if (abX >= dauerNeu() - 0.05) abX = 0;
  ton.spielen(puffer, { ...E, ...bereich }, abX, E.normalisieren !== 'aus' ? normDb : 0);
  $('play').textContent = '❚❚';
}
function pause() {
  ton.stopp(true);
  $('play').textContent = '▶';
}
ton.beiEnde = () => { $('play').textContent = '▶'; };
function neuStarten() {
  if (ton.laeuft) spielen();
}

// ---------- Lieder (Quellen) ----------
// quellen[0] ist das Hauptlied; weitere Lieder liefern Teile zum Einfügen.
let quellen = [];     // { pfad, name, dauer, buf }
let aktiv = 0;        // angezeigtes Lied in der Wellenform
const sicht = () => quellen[aktiv];
const BUCHST = 'ABCDEFGH';
const hauptAnsicht = () => aktiv === 0 && !hatTeile();

function reiter() {
  const box = $('quellen');
  box.innerHTML = '';
  box.hidden = !orig;
  quellen.forEach((q, i) => {
    const b = document.createElement('button');
    b.className = 'reiter' + (i === aktiv ? ' on' : '');
    b.style.setProperty('--lf', liedFarbe(i));
    const k = document.createElement('i');
    k.textContent = BUCHST[i];
    b.append(k, q.name.replace(/\.[^.]+$/, ''));
    b.title = q.name;
    b.addEventListener('click', () => { aktiv = i; welle = null; alles(); });
    box.append(b);
  });
  if (quellen.length < BUCHST.length) {
    const plus = document.createElement('button');
    plus.className = 'reiter plus';
    plus.textContent = '＋ Weiteres Lied';
    plus.title = 'Ein zweites Lied öffnen und Teile daraus einfügen';
    plus.addEventListener('click', async () => { const f = await ks.oeffnenDialog(false); if (f[0]) weiteresLied(f[0]); });
    box.append(plus);
  }
}

async function weiteresLied(pfad) {
  if (!orig) return laden(pfad);
  const da = quellen.findIndex((q) => q.pfad.toLowerCase() === pfad.toLowerCase());
  if (da >= 0) { aktiv = da; welle = null; alles(); return; }
  $('laedt').hidden = false;
  $('laedtText').textContent = 'Weiteres Lied wird geladen …';
  try {
    const r = await ks.laden(pfad);
    const buf = Ton.zuPuffer(ton.ctx, r.daten);
    if (buf.duration < 0.2) throw new Error('Kein Ton gefunden');
    merken();
    quellen.push({ pfad: r.pfad, name: r.name, dauer: buf.duration, buf });
    E.quellen = quellen.map((q) => q.pfad);
    aktiv = quellen.length - 1;
    E.marken = [];
    welle = null;
    alles();
    meldung(`Lied ${BUCHST[aktiv]} geöffnet: markiere einen Teil und drücke «Als Teil übernehmen»`, 5000);
    setTimeout(() => tipp('lieder', 'Mit den farbigen Reitern A und B wechselst du zwischen den Liedern. Jedes Lied hat seine eigene Farbe.', $('quellen')), 600);
  } catch (e) {
    meldung('Dieses Lied lässt sich nicht öffnen. ' + kurz(e));
  } finally {
    $('laedt').hidden = true;
  }
}

// ---------- Wellenform ----------
const cv = $('welle');
const g = cv.getContext('2d');
let ziehen = null;

// Sichtbarer Ausschnitt der Welle in Sekunden (Mausrad zoomt, Wunsch 20.12.2026)
function fenster() { const q = sicht(); return q.zoom || [0, q.dauer]; }
function xVon(t, w) { const [a, b] = fenster(); return ((t - a) / (b - a)) * w; }
function tVon(x, w) { const [a, b] = fenster(); return Math.max(0, Math.min(sicht().dauer, a + (x / w) * (b - a))); }
function zoomSetzen(a, b) {
  const q = sicht(), d = q.dauer;
  if (b - a >= d - 0.01) q.zoom = null;
  else {
    if (a < 0) { b -= a; a = 0; }
    if (b > d) { a -= b - d; b = d; }
    q.zoom = [Math.max(0, a), Math.min(d, b)];
  }
  welle = null;
  zoomLeiste();
  zeitachse();
  zoomLeiste();
  zeichnen();
}
function zoomLeiste() {
  const box = $('zoomLeiste');
  const z = orig && sicht() && sicht().zoom;
  box.hidden = !z;
  if (!z) return;
  const d = sicht().dauer;
  $('zoomGriff').style.left = (z[0] / d) * 100 + '%';
  $('zoomGriff').style.width = Math.max(1.5, ((z[1] - z[0]) / d) * 100) + '%';
  $('zoomWert').textContent = 'Zoom ' + Math.round((d / (z[1] - z[0])) * 100) + ' %';
}

// Wo steht der Abspielkopf in der Originaldatei? { s: Lied, t: Zeit }
function kopfQuelle() {
  if (!hatTeile()) return { s: 0, t: kopf };
  const an = teilAnfaenge();
  for (let i = E.teile.length - 1; i >= 0; i--) {
    if (kopfA >= an[i]) { const t = E.teile[i]; return { s: t.s || 0, t: Math.min(t.z, t.q + (kopfA - an[i]) * (t.f || 1)), i }; }
  }
  return { s: 0, t: 0, i: 0 };
}

function zeichnen() {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    welle = null;
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!orig) { streifenZeichnen(); return; }
  const balken = 4;
  const n = Math.floor(w / balken);
  const kq = kopfQuelle();
  // Beim Abspielen im Zoom mitblättern, damit der Abspielkopf sichtbar bleibt
  if (sicht().zoom && ton.laeuft && kq.s === aktiv) {
    const [za, zb] = sicht().zoom;
    if (kq.t > zb || kq.t < za) { const sp = zb - za; sicht().zoom = null; zoomSetzen(kq.t - sp * 0.05, kq.t + sp * 0.95); return; }
  }
  const fk = fenster().join();
  if (!welle || welle.length !== n || welle.fk !== fk) { welle = Ton.wellenform(sicht().buf, n, ...fenster()); welle.fk = fk; }
  const haupt = hauptAnsicht();
  const xk = kq.s === aktiv ? xVon(kq.t, w) : -10;
  const x1 = haupt ? xVon(E.start, w) : 0, x2 = haupt ? xVon(E.ende, w) : w;
  const lA = haupt && E.effektAnfang !== 'kein' ? Math.min(Ton.effektLaenge(E.einblenden), dauerNeu()) * E.tempo : 0;
  const lE = haupt && E.effektEnde !== 'kein' ? Math.min(Ton.effektLaenge(E.ausblenden), dauerNeu()) * E.tempo : 0;
  const mitte = h / 2;
  for (let i = 0; i < n; i++) {
    const x = i * balken;
    const a = Math.max(1, welle[i] * (h / 2 - 12));
    let f;
    if (x + balken < x1 || x > x2) f = '#3a3f4c';
    else if ((lA && x < xVon(E.start + lA, w)) || (lE && x > xVon(E.ende - lE, w))) f = '#9b8cff';
    else f = haupt && x < xk ? '#7fb0ff' : liedFarbe(aktiv);
    g.fillStyle = f;
    g.fillRect(x + 0.5, mitte - a, balken - 1.2, a * 2);
  }
  rasterZeichnen(w, h);
  abschnitteZeichnen(w);
  if (haupt) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, x1, h);
    g.fillRect(x2, 0, w - x2, h);
    g.setLineDash([5, 4]);
    g.lineWidth = 2;
    if (E.einblenden > 0) {
      g.strokeStyle = '#2fbf8a';
      g.beginPath(); g.moveTo(x1, h - 6); g.lineTo(xVon(E.start + Math.min(E.einblenden, dauerNeu() / 2) * E.tempo, w), 8); g.stroke();
    }
    if (E.ausblenden > 0) {
      g.strokeStyle = '#ff6b5a';
      g.beginPath(); g.moveTo(xVon(E.ende - Math.min(E.ausblenden, dauerNeu() / 2) * E.tempo, w), 8); g.lineTo(x2, h - 6); g.stroke();
    }
    g.setLineDash([]);
    const schild = (text, x) => {
      g.font = '11px Segoe UI';
      const tw = g.measureText(text).width + 18;
      x = Math.max(4, Math.min(w - tw - 4, x));
      g.fillStyle = '#2a2742';
      g.beginPath(); g.roundRect(x, h - 26, tw, 18, 9); g.fill();
      g.fillStyle = '#c8bfff';
      g.fillText(text, x + 9, h - 13);
    };
    const namen = { echo: 'Echo', hall: 'Hall', radio: 'Radio', dumpf: 'Dumpf', filter: 'Filter-Fahrt', anlaufen: 'Anlaufen', bremse: 'Bremse' };
    if (lA) schild(namen[E.effektAnfang], x1 + 16);
    if (lE) schild(namen[E.effektEnde], x2 - 16 - g.measureText(namen[E.effektEnde]).width - 18);
  } else {
    // Verwendete Teile dieses Lieds als farbige Streifen am unteren Rand
    for (const t of E.teile) {
      if ((t.s || 0) !== aktiv) continue;
      g.fillStyle = farbe(t.nr);
      g.globalAlpha = 0.9;
      g.fillRect(xVon(t.q, w), h - 5, Math.max(2, xVon(t.z, w) - xVon(t.q, w)), 5);
      g.globalAlpha = 1;
    }
    const gt = wahl >= 0 ? E.teile[wahl] : null;
    if (gt && (gt.s || 0) === aktiv) {
      const a = xVon(gt.q, w), b = xVon(gt.z, w), c = farbe(gt.nr);
      g.fillStyle = c; g.globalAlpha = 0.16; g.fillRect(a, 0, b - a, h); g.globalAlpha = 1;
      for (const x of [a, b]) { g.fillRect(x - 1.5, 0, 3, h); g.beginPath(); g.roundRect(x - 8, h / 2 - 16, 16, 32, 5); g.fill(); g.fillStyle = '#14161b'; g.fillRect(x - 2.5, h / 2 - 7, 1, 14); g.fillRect(x + 1.5, h / 2 - 7, 1, 14); g.fillStyle = c; }
    }
  }
  // Markierungen
  for (const m of E.marken) {
    if ((m.s || 0) !== aktiv) continue;
    const a = xVon(Math.min(m.a, m.b), w), b = xVon(Math.max(m.a, m.b), w);
    const c = farbe(m.nr);
    g.fillStyle = c; g.globalAlpha = 0.22; g.fillRect(a, 0, b - a, h); g.globalAlpha = 1;
    g.fillRect(a, 0, b - a, 4);
    g.fillRect(a - 1, 0, 2, h); g.fillRect(b - 1, 0, 2, h);
    if (b - a > 24) {
      g.beginPath(); g.roundRect(a + 5, 9, 22, 20, 5); g.fill();
      g.fillStyle = '#14161b'; g.font = 'bold 12px Segoe UI'; g.textAlign = 'center';
      g.fillText(String(m.nr), a + 16, 23); g.textAlign = 'left';
    }
  }
  // Abspielkopf
  if (xk >= 0) { g.fillStyle = '#ffffff'; g.fillRect(xk - 1, 0, 2, h); }
  // Griffe für Anfang und Ende (nur ganzes Hauptlied)
  if (haupt) {
    for (const [x, c] of [[x1, '#2fbf8a'], [x2, '#ff6b5a']]) {
      g.fillStyle = c;
      g.fillRect(x - 1.5, 0, 3, h);
      g.beginPath(); g.roundRect(x - 9, 0, 18, 26, 5); g.fill();
      g.beginPath(); g.roundRect(x - 9, h - 26, 18, 26, 5); g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(x - 3.5, 8, 1, 10);
      g.fillRect(x + 2.5, 8, 1, 10);
    }
  }
  streifenZeichnen();
}

// Abschnitte (Intro, Strophe, Refrain …) als farbiges Band unter den Taktzahlen
const ABSCHNITT_FARBE = { Intro: '#8a93a3', Schluss: '#8a93a3', Strophe: '#5bc0eb', Refrain: '#f0b44a', Bridge: '#c38bff', 'Überleitung': '#7ed957', Zwischenteil: '#ff9f43' };
function abschnitteZeichnen(w) {
  const ab = sicht().ablauf;
  if (!ab || !ab.abschnitte.length) return;
  g.font = 'bold 11px Segoe UI';
  g.textBaseline = 'middle';
  for (const s of ab.abschnitte) {
    const x1 = Math.max(0, xVon(s.a, w)), x2 = Math.min(w, xVon(s.b, w));
    if (x2 <= x1) continue;
    g.fillStyle = ABSCHNITT_FARBE[s.art] || '#ff9f43';
    g.globalAlpha = 0.92;
    g.beginPath(); g.roundRect(x1 + 1, 21, Math.max(1, x2 - x1 - 2), 16, 3); g.fill();
    g.globalAlpha = 1;
    const tw = g.measureText(s.name).width;
    if (x2 - x1 > tw + 10) { g.fillStyle = '#111317'; g.fillText(s.name, x1 + 6, 29.5); }
  }
  g.textBaseline = 'alphabetic';
}

// Takt-Raster: Schläge fein, Taktanfänge (Eins) deutlich mit Taktnummer
function rasterZeichnen(w, h) {
  const r = rasterAn() ? liedRaster(aktiv) : null;
  if (!r) return;
  const d = sicht().dauer;
  const [fa, fb] = fenster();
  const pxSchlag = (r.P / (fb - fa)) * w, pxTakt = 4 * pxSchlag;
  // Taktnummern gut lesbar (Rückmeldung 20.12.2026: «ich sehe gar keine Zahlen» – bei langen Liedern fehlten sie ganz):
  // nur jeden 1./2./4./8./… Takt beschriften, so dass mindestens 44 px Platz bleiben; weiss auf dunklem Schild.
  let jede = 1;
  while (jede * pxTakt < 44 && jede < 512) jede *= 2;
  g.font = 'bold 12px Segoe UI';
  g.textBaseline = 'middle';
  let nr = 1;
  const erste = r.takt0 - Math.floor(r.takt0 / (4 * r.P)) * 4 * r.P;
  for (let t = erste; t < d; t += r.P) {
    const x = xVon(t, w);
    if (x > w + 2) break;
    const eins = Math.abs(((t - r.takt0) / (4 * r.P)) - Math.round((t - r.takt0) / (4 * r.P))) < 0.01;
    if (x < -60) { if (eins) nr++; continue; }
    if (eins) {
      const mitZahl = (nr - 1) % jede === 0;
      if (mitZahl || pxTakt > 5) {
        g.fillStyle = mitZahl ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.16)';
        g.fillRect(x - 0.5, 0, 1, h);
      }
      if (mitZahl) {
        const txt = String(nr), tb = g.measureText(txt).width + 8;
        g.fillStyle = 'rgba(14,16,20,0.85)'; g.beginPath(); g.roundRect(x + 2, 2, tb, 16, 4); g.fill();
        g.fillStyle = '#ffffff'; g.fillText(txt, x + 6, 10.5);
      }
      nr++;
    } else if (pxSchlag > 6) {
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(x - 0.5, 0, 1, h);
    }
  }
  g.textBaseline = 'alphabetic';
}

// Was liegt unter der Maus? Griff, Markierungskante oder nichts
function treffer(x, w) {
  if (hauptAnsicht()) {
    const d1 = Math.abs(x - xVon(E.start, w)), d2 = Math.abs(x - xVon(E.ende, w));
    if (Math.min(d1, d2) < 12) return { art: d1 <= d2 ? 'start' : 'ende' };
  }
  const gt = hatTeile() && wahl >= 0 ? E.teile[wahl] : null;
  if (gt && (gt.s || 0) === aktiv) {
    if (Math.abs(x - xVon(gt.q, w)) < 9) return { art: 'teilrand', rand: 'q' };
    if (Math.abs(x - xVon(gt.z, w)) < 9) return { art: 'teilrand', rand: 'z' };
  }
  for (const m of E.marken) {
    if ((m.s || 0) !== aktiv) continue;
    if (Math.abs(x - xVon(m.a, w)) < 7) return { art: 'mark', m, kante: 'a' };
    if (Math.abs(x - xVon(m.b, w)) < 7) return { art: 'mark', m, kante: 'b' };
  }
  return null;
}

cv.addEventListener('pointerdown', (ev) => {
  if (!orig) return;
  const w = cv.clientWidth;
  const x = ev.offsetX;
  cv.setPointerCapture(ev.pointerId);
  const t = treffer(x, w);
  if (t && (t.art === 'start' || t.art === 'ende')) { merken(); ziehen = { art: t.art }; pause(); return; }
  if (t && t.art === 'mark') { merken(); ziehen = { art: 'kante', m: t.m, kante: t.kante }; return; }
  if (t && t.art === 'teilrand') { merken(); pause(); ziehen = { art: 'teilrand', rand: t.rand }; return; }
  ziehen = { art: 'neu', x0: x, t0: tVon(x, w), strg: ev.ctrlKey, bewegt: false };
});
cv.addEventListener('pointermove', (ev) => {
  if (!orig) return;
  const w = cv.clientWidth;
  // Beim Ziehen am Takt-Raster einrasten (Alt = frei)
  const t = rasterZeit(tVon(ev.offsetX, w), ev);
  if (!ziehen) {
    const tr = treffer(ev.offsetX, w);
    cv.style.cursor = tr ? 'ew-resize' : 'crosshair';
    return;
  }
  if (ziehen.art === 'start') { E.start = Math.min(t, E.ende - 0.5); kopf = E.start; }
  else if (ziehen.art === 'ende') { E.ende = Math.max(t, E.start + 0.5); kopf = Math.max(E.start, E.ende - 3); }
  else if (ziehen.art === 'kante') ziehen.m[ziehen.kante] = t;
  else if (ziehen.art === 'teilrand') randSetzen(wahl, ziehen.rand, t);
  else if (ziehen.art === 'neu') {
    if (!ziehen.bewegt && Math.abs(ev.offsetX - ziehen.x0) > 4) {
      merken();
      ziehen.bewegt = true;
      ziehen.m = { s: aktiv, a: rasterZeit(ziehen.t0, ev), b: t, nr: ++E.zaehler };
      // Ohne Strg ersetzt eine neue Markierung die alten in diesem Lied
      if (!ziehen.strg) E.marken = E.marken.filter((m) => (m.s || 0) !== aktiv);
      E.marken.push(ziehen.m);
    }
    if (ziehen.m) ziehen.m.b = t;
  }
  alles();
});
cv.addEventListener('pointerup', (ev) => {
  if (!ziehen) return;
  const z = ziehen;
  ziehen = null;
  if (z.art === 'teilrand') { teileGeaendert(); return; }
  if (z.m) {
    const a = Math.min(z.m.a, z.m.b), b = Math.max(z.m.a, z.m.b);
    z.m.a = a; z.m.b = b;
    if (b - a < 0.2) E.marken = E.marken.filter((m) => m !== z.m);
  }
  if (z.art === 'neu' && !z.bewegt) {
    // Einfacher Klick: dorthin springen
    const t = z.t0;
    if (!hatTeile()) {
      if (aktiv === 0) { kopf = Math.max(E.start, Math.min(E.ende, t)); if (ton.laeuft) spielen(); }
      else kopf = t;
    } else {
      const an = teilAnfaenge();
      const i = E.teile.findIndex((p) => (p.s || 0) === aktiv && t >= p.q && t <= p.z);
      if (i >= 0) { kopfA = an[i] + (t - E.teile[i].q) / (E.teile[i].f || 1); if (ton.laeuft) spielen(); }
      kopf = t;
    }
  }
  alles();
});

cv.addEventListener('wheel', (ev) => {
  if (!orig) return;
  ev.preventDefault();
  const w = cv.clientWidth, d = sicht().dauer;
  const [za, zb] = fenster(), sp = zb - za;
  // Umschalt + Rad oder seitlich wischen: verschieben; sonst zoomen um die Mausposition
  if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
    const v = ((ev.shiftKey ? ev.deltaY : ev.deltaX) / w) * sp * 1.5;
    if (sp < d) zoomSetzen(za + v, zb + v);
    return;
  }
  const t = tVon(ev.offsetX, w);
  const neu = Math.max(2, Math.min(d, sp * (ev.deltaY < 0 ? 0.8 : 1.25)));
  const na = t - (t - za) * (neu / sp);
  zoomSetzen(na, na + neu);
}, { passive: false });
{
  // Leiste unten: zeigt den Ausschnitt; ziehen verschiebt ihn
  let zug = null;
  const leiste = $('zoomBahn');
  const setze = (ev) => {
    const z = sicht().zoom; if (!z) return;
    const b = leiste.getBoundingClientRect(), d = sicht().dauer, sp = z[1] - z[0];
    const t = ((ev.clientX - b.left) / b.width) * d - zug;
    zoomSetzen(t, t + sp);
  };
  leiste.addEventListener('pointerdown', (ev) => {
    const z = sicht().zoom; if (!z) return;
    const b = leiste.getBoundingClientRect(), d = sicht().dauer;
    const t = ((ev.clientX - b.left) / b.width) * d;
    zug = t >= z[0] && t <= z[1] ? t - z[0] : (z[1] - z[0]) / 2;
    leiste.setPointerCapture(ev.pointerId);
    setze(ev);
  });
  leiste.addEventListener('pointermove', (ev) => { if (zug != null) setze(ev); });
  leiste.addEventListener('pointerup', () => { zug = null; });
  $('zoomGanz').addEventListener('click', () => { sicht().zoom = null; welle = null; zoomLeiste(); zeitachse(); zeichnen(); });
}

// Gelber Tipp beim ersten Mal (je Thema nur einmal, nie im Testmodus) – Wunsch 20.12.2026
function tipp(id, text, el, wo = 'unten', erzwingen = false) {
  if (!erzwingen && (ks.testModus || localStorage.getItem('tipp-' + id))) return;
  if (document.querySelector('.tipp')) return;
  localStorage.setItem('tipp-' + id, '1');
  const t = document.createElement('div');
  t.className = 'tipp';
  const p = document.createElement('span'); p.textContent = text;
  const ok = document.createElement('button'); ok.textContent = 'Verstanden';
  t.append(p, ok);
  document.body.append(t);
  const b = el.getBoundingClientRect(), z = parseFloat(getComputedStyle(document.body).zoom) || 1;
  const L = Math.max(8, Math.min(window.innerWidth / z - 340, b.left + 24));
  t.style.left = L + 'px';
  t.style.top = (wo === 'unten' ? b.top + 30 : b.top) + 'px';
  const weg = () => { t.remove(); document.removeEventListener('keydown', weg); };
  ok.addEventListener('click', weg);
  document.addEventListener('keydown', weg);
}

function zeitachse() {
  const box = $('zeitachse');
  box.innerHTML = '';
  if (!orig) return;
  const [fa, fb] = fenster(), d = fb - fa;
  const schritte = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const s = schritte.find((x) => x >= d / 8) || 600;
  const anf = document.createElement('span');
  anf.style.left = '0%';
  anf.textContent = zeit(fa, false);
  box.append(anf);
  for (let t = Math.ceil((fa + s * 0.4) / s) * s; t < fb - s * 0.4; t += s) {
    const sp = document.createElement('span');
    sp.style.left = `${((t - fa) / d) * 100}%`;
    sp.textContent = zeit(t, false);
    box.append(sp);
  }
  const ende = document.createElement('span');
  ende.style.left = '100%';
  ende.textContent = zeit(fb, false);
  box.append(ende);
}

// ---------- Montage (Spuren mit Clips, wie eine Audio-Montage) ----------
const sv = $('streifen');
const sg = sv.getContext('2d');
let streifenZug = null;
const miniCache = new Map();
const ABLAGE = 120, SPURKOPF = 104, LINEAL = 22;

// Lage aller Clips: Zeit im Ergebnis (vor dem Gesamttempo) → Bildpunkte, Spur = Lied
function streifenLayout(w, h = sv.clientHeight) {
  const mit = hatTeile();
  const teile = mit ? E.teile : (orig ? [{ s: 0, q: E.start, z: E.ende, nr: 0, ganz: true }] : []);
  const plan = mit ? Ton.teilPlan(E.teile, E.uebergang) : null;
  const gesamt = mit ? plan.laenge : Math.max(0.1, E.ende - E.start);
  const x0 = SPURKOPF + 6, breite = Math.max(50, w - x0 - ABLAGE - 12);
  const pps = breite / Math.max(gesamt, 0.1);
  const spuren = Math.max(1, quellen.length);
  const spurH = Math.max(46, Math.min(120, (h - LINEAL - 4) / spuren));
  const r = teile.map((t, i) => {
    let a = 0, l = gesamt;
    if (mit) { const p = plan.teile[i]; a = plan.an[i] - (p.q - p.qa) / p.f; l = p.l; }
    const s = t.s || 0;
    return { t, i, x: x0 + a * pps, b: Math.max(6, l * pps), y: LINEAL + 2 + s * spurH, hh: spurH - 4, a, l };
  });
  return { r, x0, pps, gesamt, spurH, spuren, d: mit ? plan.d : 0, ablage: { x: w - ABLAGE - 4, b: ABLAGE } };
}

function streifenZeichnen() {
  const dpr = window.devicePixelRatio || 1;
  const w = sv.clientWidth, h = sv.clientHeight;
  if (sv.width !== Math.round(w * dpr) || sv.height !== Math.round(h * dpr)) { sv.width = Math.round(w * dpr); sv.height = Math.round(h * dpr); }
  sg.setTransform(dpr, 0, 0, dpr, 0, 0);
  sg.clearRect(0, 0, w, h);
  const L = streifenLayout(w, h);
  const { r, x0, pps, spurH, spuren } = L;
  const xT = (t) => x0 + t * pps;
  // Spuren und Spurköpfe
  for (let k = 0; k < spuren; k++) {
    const y = LINEAL + 2 + k * spurH;
    sg.fillStyle = k % 2 ? '#1b1d21' : '#191b1f'; sg.fillRect(SPURKOPF, y, w - SPURKOPF, spurH);
    sg.fillStyle = '#2a2d33'; sg.fillRect(0, y, SPURKOPF, spurH - 1);
    if (quellen.length > 1) { sg.fillStyle = liedFarbe(k); sg.fillRect(0, y, 4, spurH - 1); }
    sg.fillStyle = '#111'; sg.fillRect(0, y + spurH - 1, w, 1);
    sg.fillStyle = '#e4e6ea'; sg.font = 'bold 12px Segoe UI';
    sg.fillText(`Spur ${k + 1}`, 10, y + 18);
    sg.fillStyle = '#959aa5'; sg.font = '11px Segoe UI';
    const n = quellen[k] ? quellen[k].name.replace(/\.[^.]+$/, '') : '';
    sg.fillText(`${BUCHST[k]} · ${n.length > 12 ? n.slice(0, 11) + '…' : n}`, 10, y + 34);
    // Knöpfe M (stumm) und S (solo) wie in WaveLab
    for (const [i, buchst, an, farbeAn] of [[0, 'M', (E.stumm || []).includes(k), '#e0a030'], [1, 'S', (E.solo || []).includes(k), '#3fb950']]) {
      const bx = 10 + i * 26, by = y + 44;
      if (by + 16 > y + spurH - 2) break;
      sg.fillStyle = an ? farbeAn : '#3a3e46'; sg.fillRect(bx, by, 22, 16);
      sg.strokeStyle = '#555b66'; sg.lineWidth = 1; sg.strokeRect(bx + 0.5, by + 0.5, 21, 15);
      sg.fillStyle = an ? '#111' : '#d0d4da'; sg.font = 'bold 11px Segoe UI'; sg.textAlign = 'center';
      sg.fillText(buchst, bx + 11, by + 12); sg.textAlign = 'left';
    }
  }
  sg.fillStyle = '#111'; sg.fillRect(SPURKOPF - 1, 0, 1, h);
  // Lineal mit Takten (Tempo von Lied A) oder Sekunden
  sg.fillStyle = '#24272c'; sg.fillRect(0, 0, w, LINEAL);
  sg.fillStyle = '#111'; sg.fillRect(0, LINEAL, w, 1);
  if (orig) {
    const ra = rasterAn() ? liedRaster(0) : null;
    sg.font = '10px Segoe UI';
    if (ra) {
      const takt = 4 * ra.P;
      // Taktzahlen gut lesbar wie oben in der Welle: weiss auf dunklem Schild, jeder 1./2./4./… Takt (20.12.2026)
      let jede = 1;
      while (jede * takt * pps < 40 && jede < 512) jede *= 2;
      sg.font = 'bold 11px Segoe UI'; sg.textBaseline = 'middle';
      for (let n = 0, t = 0; t <= L.gesamt + 0.001; n++, t += takt) {
        const x = xT(t);
        const mit = n % jede === 0;
        sg.fillStyle = mit ? '#5a606b' : '#2c3036'; sg.fillRect(x, mit ? 3 : 14, 1, LINEAL - (mit ? 3 : 14));
        sg.fillStyle = mit ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)'; sg.fillRect(x, LINEAL, 1, h - LINEAL);
        if (mit) {
          const txt = String(n + 1), tb = sg.measureText(txt).width + 8;
          sg.fillStyle = 'rgba(14,16,20,0.9)'; sg.beginPath(); sg.roundRect(x + 2, 3, tb, 16, 4); sg.fill();
          sg.fillStyle = '#ffffff'; sg.fillText(txt, x + 6, 11.5);
        }
      }
      sg.textBaseline = 'alphabetic'; sg.font = '10px Segoe UI';
    } else {
      const schritte = [1, 2, 5, 10, 15, 30, 60, 120];
      const st = schritte.find((v) => v * pps > 60) || 120;
      for (let t = 0; t <= L.gesamt; t += st) {
        const x = xT(t);
        sg.fillStyle = '#3a3f47'; sg.fillRect(x, 8, 1, LINEAL - 8);
        sg.fillStyle = '#aab0ba'; sg.fillText(zeit(t, false), x + 3, 13);
      }
    }
  }
  sg.fillStyle = '#959aa5'; sg.font = '11px Segoe UI'; sg.fillText(rasterAn() ? 'Takte' : 'Zeit', 10, 15);
  const mehrere = quellen.length > 1;
  r.forEach((o) => {
    if (streifenZug && streifenZug.bewegt && streifenZug.i === o.i) return;
    clipZeichnen(o, o.x, o.i === wahl && hatTeile(), mehrere);
  });
  // Überblendungen: Kreuz über der Überlappung
  if (hatTeile() && L.d > 0.02) {
    sg.strokeStyle = '#ffffff'; sg.lineWidth = 1.3; sg.globalAlpha = 0.85;
    for (let k = 1; k < r.length; k++) {
      const a = r[k].x, b = Math.min(r[k].x + L.d * pps, r[k - 1].x + r[k - 1].b);
      if (b - a < 3) continue;
      for (const o of [r[k - 1], r[k]]) {
        sg.beginPath(); sg.moveTo(a, o.y + 6); sg.lineTo(b, o.y + o.hh - 16); sg.moveTo(a, o.y + o.hh - 16); sg.lineTo(b, o.y + 6); sg.stroke();
      }
    }
    sg.globalAlpha = 1;
  }
  // Ein- und Ausblenden mit Griffen
  if (orig && r.length) {
    const f = r[0], l = r[r.length - 1];
    const ein = E.einblenden * E.tempo * pps, aus = E.ausblenden * E.tempo * pps;
    sg.strokeStyle = '#ffffff'; sg.lineWidth = 1.6;
    // Kurvenform wie gewählt (Lautstärke 0 unten, 1 oben)
    const linie = (x1, breite, o, k, rein) => {
      const kf = Ton.kurve(k), oben = o.y + 6, unten = o.y + o.hh - 16;
      sg.beginPath();
      for (let s = 0; s <= 40; s++) {
        const u = s / 40, g = kf(rein ? u : 1 - u);
        const px = x1 + u * breite, py = unten - g * (unten - oben);
        s ? sg.lineTo(px, py) : sg.moveTo(px, py);
      }
      sg.stroke();
    };
    if (ein > 1) linie(f.x, ein, f, E.kurveEin, true);
    const xe = l.x + l.b;
    if (aus > 1) linie(xe - aus, aus, l, E.kurveAus, false);
    for (const [x, y] of [[f.x + ein, f.y + 6], [xe - aus, l.y + 6]]) {
      sg.fillStyle = '#ffffff'; sg.beginPath(); sg.rect(x - 5, y - 5, 10, 10); sg.fill();
      sg.fillStyle = '#111'; sg.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  // Ablage für neue Clips
  const ab = L.ablage;
  sg.setLineDash([5, 4]); sg.strokeStyle = '#4a505a'; sg.lineWidth = 1;
  sg.beginPath(); sg.rect(ab.x + 0.5, LINEAL + 6.5, ab.b - 1, Math.min(h - LINEAL - 13, spurH * spuren - 8)); sg.stroke(); sg.setLineDash([]);
  sg.fillStyle = '#959aa5'; sg.font = '11.5px Segoe UI'; sg.textAlign = 'center';
  const ym = LINEAL + Math.min(h - LINEAL, spurH * spuren) / 2;
  sg.fillText(E.marken.length ? 'Markierung mit' : 'Markieren und', ab.x + ab.b / 2, ym - 3);
  sg.fillText('«＋ In Montage»', ab.x + ab.b / 2, ym + 13);
  sg.textAlign = 'left';
  // Gezogener Clip und Einfügestelle
  if (streifenZug && streifenZug.bewegt) {
    const zi = einfuegeStelle(streifenZug.x, r);
    const xs = zi < r.length ? r[zi].x : (r.length ? r[r.length - 1].x + r[r.length - 1].b : x0);
    sg.fillStyle = '#f0c040'; sg.fillRect(xs - 1.5, LINEAL, 3, h - LINEAL);
    const o = r[streifenZug.i];
    sg.globalAlpha = 0.8; clipZeichnen(o, streifenZug.x - streifenZug.dx, true, mehrere); sg.globalAlpha = 1;
  }
  // Abspielkopf
  if (orig && r.length) {
    const t = hatTeile() ? kopfA : kopf - E.start;
    const x = xT(Math.max(0, Math.min(L.gesamt, t)));
    sg.fillStyle = '#e5383b'; sg.fillRect(x - 0.5, 0, 1.5, h);
    sg.beginPath(); sg.moveTo(x - 6, 0); sg.lineTo(x + 7, 0); sg.lineTo(x + 0.5, 8); sg.fill();
  }
}

function clipZeichnen(o, x, gewaehlt, mehrere) {
  // Aussehen wie ein Clip in WaveLab: dunkelgrau, Welle je Kanal in der Farbe des Stücks (oben links, unten rechts),
  // Name unten in der Mitte (gewählt: blau hinterlegt). Das kleine Farbfeld verbindet mit der Markierung oben.
  const { t, b, y, hh } = o;
  const marke = t.ganz ? '#3d8bff' : farbe(t.nr);
  const alpha0 = sg.globalAlpha;
  if (spurStumm(t.s || 0)) sg.globalAlpha = alpha0 * 0.4;
  sg.fillStyle = gewaehlt ? '#34373d' : '#2a2c30'; sg.fillRect(x, y, b, hh);
  // Jedes Stück in seiner eigenen Farbe (Wunsch 20.12.2026: Stücke beim Ausschneiden/Einfügen sofort erkennen)
  sg.fillStyle = marke; sg.globalAlpha = alpha0 * (gewaehlt ? 0.2 : 0.13); sg.fillRect(x, y, b, hh); sg.globalAlpha = alpha0 * (spurStumm(t.s || 0) ? 0.4 : 1);
  sg.fillRect(x, y, b, 3);
  sg.strokeStyle = gewaehlt ? '#ffffff' : '#4a4e56'; sg.lineWidth = gewaehlt ? 2 : 1;
  sg.strokeRect(x + 0.5, y + 0.5, b - 1, hh - 1);
  const unten = 16; // Platz für den Namen
  const hw = (hh - unten - 4) / 2; // Höhe je Kanal
  const q = quellen[t.s || 0];
  if (q && b > 8) {
    const n = Math.max(1, Math.floor(b - 2));
    for (let kanal = 0; kanal < 2; kanal++) {
      const key = `${t.s || 0}|${t.q}|${t.z}|${n}|${kanal}`;
      let sp = miniCache.get(key);
      if (!sp) { sp = Ton.spitzen(q.buf, t.q, t.z, n, kanal); miniCache.set(key, sp); if (miniCache.size > 400) miniCache.delete(miniCache.keys().next().value); }
      const mitte = y + 2 + hw * kanal + hw / 2, hoch = hw / 2 - 1;
      sg.fillStyle = '#3a3d43'; sg.fillRect(x + 1, mitte, b - 2, 1);
      sg.fillStyle = marke;
      sg.beginPath();
      sg.moveTo(x + 1, mitte);
      for (let k = 0; k < n; k++) sg.lineTo(x + 1 + k, mitte - Math.max(0.5, sp[k] * hoch));
      for (let k = n - 1; k >= 0; k--) sg.lineTo(x + 1 + k, mitte + Math.max(0.5, sp[k] * hoch));
      sg.closePath(); sg.fill();
    }
  }
  // Name unten in der Mitte
  const text = t.ganz ? 'Ganzes Lied' : t.titel ? `${t.nr}  ${t.titel}` : `${mehrere ? BUCHST[t.s || 0] + ' · ' : ''}${t.nr}  ${zeit(t.q)}`;
  const tempo = Math.abs((t.f || 1) - 1) > 0.0005 ? `  ♩ ${Math.round(t.f * 100)} %` : '';
  const laut = t.g ? `  ${t.g > 0 ? '+' : ''}${t.g.toFixed(1).replace('.', ',')} dB` : '';
  const voll = text + tempo + laut;
  sg.save(); sg.beginPath(); sg.rect(x + 1, y, b - 2, hh); sg.clip();
  sg.font = '11px Segoe UI';
  const tb = sg.measureText(voll).width + 20;
  const tx = x + Math.max(2, (b - tb) / 2), ty = y + hh - unten + 1;
  if (gewaehlt) { sg.fillStyle = '#1f4f9e'; sg.fillRect(tx, ty, tb, 14); }
  sg.fillStyle = marke; sg.fillRect(tx + 4, ty + 3, 8, 8);
  sg.fillStyle = gewaehlt ? '#ffffff' : '#d6d9de';
  sg.fillText(voll, tx + 16, ty + 11);
  sg.restore();
  sg.globalAlpha = alpha0;
}

function einfuegeStelle(x, r) {
  for (let k = 0; k < r.length; k++) if (x < r[k].x + r[k].b / 2) return k;
  return r.length;
}
function streifenTreffer(x, y) {
  const { r } = streifenLayout(sv.clientWidth);
  // Markierter Clip hat Vorrang, auch knapp neben seinen Rändern (9 px): erst anklicken, dann Länge ziehen
  const g = r.find((o) => o.i === wahl);
  if (g && (Math.abs(x - g.x) < 9 || Math.abs(x - g.x - g.b) < 9) && (y === undefined || (y >= g.y && y <= g.y + g.hh) || !r.some((o) => y >= o.y && y <= o.y + o.hh))) return g;
  const im = r.filter((o) => x >= o.x && x <= o.x + o.b);
  if (im.length < 2) return im[0];
  // Überlappende Clips (Überblendung): der zuletzt gezeichnete (rechte, obenauf).
  // Vorher gewann immer der linke: Ziehen am rechten Clip veränderte den linken (Rückmeldung 20.12.2026).
  const inSpur = y === undefined ? im : im.filter((o) => y >= o.y && y <= o.y + o.hh);
  const k = inSpur.length ? inSpur : im;
  return k[k.length - 1];
}
// Griffe der Blenden in der Montage
function blendGriff(x, y) {
  if (!orig) return null;
  const { r, pps } = streifenLayout(sv.clientWidth);
  if (!r.length) return null;
  const f = r[0], l = r[r.length - 1];
  const xe = f.x + E.einblenden * E.tempo * pps, xa = l.x + l.b - E.ausblenden * E.tempo * pps;
  if (Math.abs(x - xe) < 8 && Math.abs(y - (f.y + 6)) < 9) return { art: 'ein', o: f, pps };
  if (Math.abs(x - xa) < 8 && Math.abs(y - (l.y + 6)) < 9) return { art: 'aus', o: l, pps };
  return null;
}
sv.addEventListener('pointerdown', (ev) => {
  if (!orig || ev.button !== 0) return;
  // Knöpfe M/S im Spurkopf
  if (ev.offsetX < SPURKOPF) {
    const { spurH, spuren } = streifenLayout(sv.clientWidth);
    const k = Math.floor((ev.offsetY - LINEAL - 2) / spurH);
    const by = LINEAL + 2 + k * spurH + 44;
    if (k >= 0 && k < spuren && ev.offsetY >= by && ev.offsetY <= by + 16) {
      const feld = ev.offsetX >= 10 && ev.offsetX < 32 ? 'stumm' : ev.offsetX >= 36 && ev.offsetX < 58 ? 'solo' : null;
      if (feld) {
        merken();
        const liste = E[feld] = [...(E[feld] || [])];
        const i = liste.indexOf(k);
        if (i >= 0) liste.splice(i, 1); else liste.push(k);
        teileGeaendert();
      }
    }
    return;
  }
  const bg = blendGriff(ev.offsetX, ev.offsetY);
  if (bg) { merken(); sv.setPointerCapture(ev.pointerId); streifenZug = { blende: bg.art, o: bg.o, pps: bg.pps }; return; }
  if (!hatTeile()) return;
  const o = streifenTreffer(ev.offsetX, ev.offsetY);
  if (!o) { wahl = -1; alles(); return; }
  waehlen(o.i);
  sv.setPointerCapture(ev.pointerId);
  const rand = randVon(o, ev.offsetX);
  if (rand) { merken(); pause(); const t = E.teile[o.i]; streifenZug = { rand, i: o.i, x0: ev.offsetX, w0: t[rand], proSek: (t.z - t.q) / o.b }; return; }
  streifenZug = { i: o.i, x: ev.offsetX, x0: ev.offsetX, dx: ev.offsetX - o.x, bewegt: false };
  alles();
});
sv.addEventListener('pointermove', (ev) => {
  if (!streifenZug) {
    if (blendGriff(ev.offsetX, ev.offsetY)) { sv.style.cursor = 'ew-resize'; return; }
    const o = hatTeile() && streifenTreffer(ev.offsetX, ev.offsetY);
    sv.style.cursor = o ? (randVon(o, ev.offsetX) ? 'ew-resize' : 'grab') : 'default';
    return;
  }
  if (streifenZug.blende) {
    const { o, pps } = streifenZug;
    const s = streifenZug.blende === 'ein' ? (ev.offsetX - o.x) / pps : (o.x + o.b - ev.offsetX) / pps;
    const max = streifenZug.blende === 'ein' ? 15 : 20;
    const v = Math.max(0, Math.min(max, Math.round((s / E.tempo) * 2) / 2));
    E[streifenZug.blende === 'ein' ? 'einblenden' : 'ausblenden'] = v;
    alles();
    return;
  }
  if (streifenZug.rand) { randSetzen(streifenZug.i, streifenZug.rand, rasterZeit(streifenZug.w0 + (ev.offsetX - streifenZug.x0) * streifenZug.proSek, ev)); alles(); return; }
  streifenZug.x = ev.offsetX;
  if (Math.abs(ev.offsetX - streifenZug.x0) > 5) streifenZug.bewegt = true;
  sv.style.cursor = 'grabbing';
  streifenZeichnen();
});
sv.addEventListener('pointerup', () => {
  const z = streifenZug;
  streifenZug = null;
  if (!z) return;
  if (z.blende) { const f = z.blende === 'ein' ? 'einblenden' : 'ausblenden'; setzen(f, E[f]); return; }
  if (z.rand) { teileGeaendert(); return; }
  if (z.bewegt) {
    const { r } = streifenLayout(sv.clientWidth);
    let ziel = einfuegeStelle(z.x, r);
    if (ziel !== z.i && ziel !== z.i + 1) {
      merken();
      const [t] = E.teile.splice(z.i, 1);
      if (ziel > z.i) ziel--;
      E.teile.splice(ziel, 0, t);
      wahl = ziel;
      teileGeaendert();
      return;
    }
  }
  alles();
});
sv.addEventListener('dblclick', (ev) => {
  if (!hatTeile()) { spielen(0); return; }
  const o = streifenTreffer(ev.offsetX, ev.offsetY);
  if (!o) return;
  kopfA = teilAnfaenge()[o.i];
  spielen(kopfA / E.tempo);
});

// ---------- Rechtsklickmenü ----------
// Einträge: { t: Text, k: Taste, f: Aktion, aus: gesperrt, an: Häkchen, unter: [...] }, '-' = Trennlinie, { titel }
let kmenuOffen = [];
function kmenuZu() { kmenuOffen.forEach((m) => m.remove()); kmenuOffen = []; }
function kmenu(x, y, eintraege, tiefe = 0) {
  kmenuOffen.slice(tiefe).forEach((m) => m.remove());
  kmenuOffen = kmenuOffen.slice(0, tiefe);
  const m = document.createElement('div');
  m.className = 'kmenu';
  for (const e of eintraege) {
    if (e === '-') { m.append(Object.assign(document.createElement('div'), { className: 'tr' })); continue; }
    if (e.titel) { m.append(Object.assign(document.createElement('div'), { className: 'titel', textContent: e.titel })); continue; }
    const d = document.createElement('div');
    d.className = 'e' + (e.aus ? ' aus' : '') + (e.unter ? ' unter' : '');
    d.innerHTML = `<span class="h">${e.an ? '✓' : ''}</span><span></span>${e.k ? `<span class="k">${e.k}</span>` : ''}`;
    d.children[1].textContent = e.t;
    d.addEventListener('mouseenter', () => {
      if (e.unter && !e.aus) { const r = d.getBoundingClientRect(); kmenu(r.right - 2, r.top - 5, e.unter, tiefe + 1); }
      else kmenuOffen.slice(tiefe + 1).forEach((u) => u.remove()), (kmenuOffen = kmenuOffen.slice(0, tiefe + 1));
    });
    d.addEventListener('click', (ev) => { ev.stopPropagation(); if (e.aus || e.unter) return; kmenuZu(); e.f && e.f(); });
    m.append(d);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(2, Math.min(x, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(2, Math.min(y, innerHeight - r.height - 4))}px`;
  kmenuOffen.push(m);
}
document.addEventListener('pointerdown', (ev) => { if (!ev.target.closest('.kmenu')) kmenuZu(); }, true);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && kmenuOffen.length) { kmenuZu(); ev.stopImmediatePropagation(); } }, true);
window.addEventListener('blur', kmenuZu);
const klickeId = (id) => () => $(id).click();
$('speichernOben').addEventListener('click', () => $('speichern').click());
for (const k of ['kurveEin', 'kurveAus', 'kurveUeber']) $(k).addEventListener('change', () => { merken(); setzen(k, $(k).value); });

// ---------- Rechtsklickmenüs der Montage (Aufbau wie im WaveLab-Handbuch) ----------
const KURVEN_NAMEN = [['linear', 'Linear'], ['sinus', 'Sinus (*)'], ['wurzel', 'Quadratwurzel (*)'], ['sinusoid', 'Sinusoid'], ['log', 'Logarithmisch'], ['exp', 'Exponentiell'], ['expplus', 'Exponentiell+']];
const FX_NAMEN = { kein: 'Ohne Effekt', echo: 'Echo', hall: 'Hall', radio: 'Radio', dumpf: 'Dumpf', filter: 'Filter-Fahrt', anlaufen: 'Anlaufen (Platte startet)', bremse: 'Bremse (Platte stoppt)' };
let clipAblage = null;   // kopierter Clip
let fadeAblage = null;   // kopierte Blende { kurve, laenge }
const kurvenMenue = (feld) => KURVEN_NAMEN.map(([k, t]) => ({ t, an: (E[feld] || 'sinus') === k, f: () => { merken(); setzen(feld, k); } }));
function clipSpielen(i, vorlauf = 0) { kopfA = Math.max(0, teilAnfaenge()[i] - vorlauf); spielen(kopfA / E.tempo); }
function clipEinfuegen(nach) {
  if (!clipAblage) return;
  merken();
  if (!hatTeile()) ganzAlsTeil();
  const t = { ...clipAblage, nr: ++E.zaehler };
  E.teile.splice(Math.min(E.teile.length, nach + 1), 0, t);
  wahl = Math.min(E.teile.length - 1, nach + 1);
  teileGeaendert();
}
// Einträge, Wörter und Reihenfolge genau wie im WaveLab-Handbuch (Audiomontage).
// Was dieses Programm nicht kann, steht grau da (aus: true), damit alles am gewohnten Ort ist.
// Eigene Zusatzfunktionen stehen immer ganz unten unter «Zusätzlich».
const NEIN = true;
function fadeMenue(art) {
  const ein = art === 'ein';
  const feld = ein ? 'einblenden' : 'ausblenden', kf = ein ? 'kurveEin' : 'kurveAus', fx = ein ? 'effektAnfang' : 'effektEnde';
  return [
    { titel: ein ? 'Fade-In' : 'Fade-Out' },
    { t: ein ? 'Fade-In-Bereich anzeigen' : 'Fade-Out-Bereich anzeigen', f: () => reiterWahl('blenden') },
    '-',
    { t: 'Kopieren', f: () => { fadeAblage = { kurve: E[kf], laenge: E[feld] }; meldung('Blende kopiert'); } },
    { t: 'Einfügen', aus: !fadeAblage, f: () => { merken(); E[kf] = fadeAblage.kurve; setzen(feld, Math.min(ein ? 15 : 20, fadeAblage.laenge)); } },
    { t: 'Nur Form einfügen', aus: !fadeAblage, f: () => { merken(); setzen(kf, fadeAblage.kurve); } },
    { t: 'In ausgewählte Clips einfügen', aus: NEIN },
    '-',
    ...kurvenMenue(kf),
    '-',
    { titel: 'Zusätzlich' },
    { t: 'Fade-Zeit', unter: [0, 0.5, 1, 2, 3, 5, 8, 10].map((s) => ({ t: s ? `${String(s).replace('.', ',')} s` : 'Keine Blende', an: E[feld] === s, f: () => { merken(); setzen(feld, s); } })) },
    { t: 'Effekt', unter: Object.entries(FX_NAMEN).filter(([k]) => k !== (ein ? 'bremse' : 'anlaufen')).map(([k, t]) => ({ t, an: E[fx] === k, f: () => { merken(); setzen(fx, k); } })) },
  ];
}
function aktiverClipMenue(o) {
  const i = o.i, mit = hatTeile();
  return [
    { titel: 'Aktiver Clip' },
    { t: 'PlugIns bearbeiten', f: () => reiterWahl('blenden') },
    { t: 'Quelle bearbeiten', aus: !mit, f: () => waehlen(i) },
    { t: 'Cubase/Nuendo-Projekt bearbeiten', aus: NEIN },
    '-',
    { t: 'Ganzen Clip anzeigen', aus: !mit, f: () => waehlen(i) },
    '-',
    { t: 'Clip wiedergeben', f: () => (mit ? clipSpielen(i) : spielen(0)) },
    { t: 'Clip mit Preroll wiedergeben', aus: !mit, f: () => clipSpielen(i, 2) },
    { t: 'Clip innerhalb des Auswahlbereichs wiedergeben', aus: NEIN },
    '-',
    { t: 'Am Positionszeiger teilen', k: 'S', f: klickeId('teilen') },
    '-',
    { t: 'Ausschneiden', k: 'Strg+X', aus: !mit, f: () => { clipAblage = { ...E.teile[i] }; waehlen(i); $('entfernen').click(); } },
    { t: 'Kopieren', k: 'Strg+C', aus: !mit, f: () => { clipAblage = { ...E.teile[i] }; meldung('Clip kopiert'); } },
    { t: 'Löschen', k: 'Entf', aus: !mit, f: () => { waehlen(i); $('entfernen').click(); } },
    '-',
    { t: 'Klonen und ersetzen', aus: NEIN },
    { t: 'Audiodatei ersetzen', aus: NEIN },
    '-',
    { t: 'Zeitkorrektur bis zum Positionszeiger', f: () => reiterWahl('klang') },
    { t: 'Tonhöhenkorrektur', aus: NEIN },
    '-',
    { t: 'Clip speichern', aus: NEIN },
    '-',
    { titel: 'Zusätzlich' },
    { t: 'Einfügen', k: 'Strg+V', aus: !clipAblage, f: () => clipEinfuegen(mit ? i : 0) },
    { t: 'Duplizieren', k: 'Strg+D', aus: !mit, f: () => { waehlen(i); $('doppeln').click(); } },
    { t: 'Übergang zum vorherigen Clip anhören', aus: !mit || i === 0, f: () => { waehlen(i); $('uebergangHoeren').click(); } },
  ];
}
function clipsMenue(o) {
  const mit = hatTeile(), mk = E.marken.length > 0, i = o ? o.i : -1;
  return [
    { titel: 'Clips' },
    { t: 'Ausschneiden', aus: !mit || i < 0, f: () => { clipAblage = { ...E.teile[i] }; waehlen(i); $('entfernen').click(); } },
    { t: 'Kopieren', aus: !mit || i < 0, f: () => { clipAblage = { ...E.teile[i] }; meldung('Clip kopiert'); } },
    { t: 'Unbearbeitete Clips in die aktive Spur kopieren', aus: NEIN },
    '-',
    { t: 'Clip aus Auswahl erzeugen', aus: !mk, f: klickeId('alsTeil') },
    { t: 'Auswahlbereich auf stummgeschaltete Unterspur verschieben', aus: NEIN },
    { t: 'Auswahlbereich löschen', aus: !mk, f: klickeId('ausschneiden') },
    '-',
    { t: 'Ausgewählte Clips rendern', aus: !orig, f: klickeId('speichern') },
    { t: 'Super-Clips aus ausgewähltem Clip erzeugen', aus: NEIN },
    '-',
    { t: 'Ausgewählte Clips vergrößern', aus: !mit || i < 0, f: () => waehlen(i) },
    '-',
    { t: 'Mitten-/Seitenkanäle anzeigen/ausblenden', aus: NEIN },
    { t: 'Mitte-/Seitenspuren aus ausgewählten Clips erzeugen', aus: NEIN },
    '-',
    { t: 'Ausgewählte Clips stummschalten/Stummschaltung aufheben', aus: NEIN },
    { t: 'Ausgewählte Clips sperren/Sperre aufheben', aus: NEIN },
    { t: 'Verschieben und Größe verändern sperren/erlauben', aus: NEIN },
    '-',
    { t: 'Alle Clips auswählen', aus: NEIN },
    { t: 'Clips auf aktiver Spur auswählen', aus: NEIN },
    { t: 'Clips in Auswahlbereich auswählen', aus: NEIN },
    { t: 'Clips vor dem Positionszeiger auswählen (aktive Spur)', aus: NEIN },
    { t: 'Clips links vom Positionszeiger auswählen (alle Spuren)', aus: NEIN },
    { t: 'Clips hinter dem Positionszeiger auswählen (aktive Spur)', aus: NEIN },
    { t: 'Clips rechts vom Positionszeiger auswählen (alle Spuren)', aus: NEIN },
    { t: 'Auswahl umkehren', aus: NEIN },
    { t: 'Auswahl aller Clips aufheben', aus: !mit, f: () => { wahl = -1; alles(); } },
    '-',
    { titel: 'Zusätzlich' },
    { t: 'Passend machen', aus: !mit || E.teile.length < 2, f: klickeId('passend') },
    { t: 'Crossfade-Länge', aus: !mit, unter: [['0.01', 'Hart'], ['0.1', 'Kurz 0,1 s'], ['0.5', 'Weich 0,5 s'], ['1', 'Weich 1 s'], ['2', 'Lang 2 s']].map(([v, t]) => ({ t, an: String(E.uebergang) === v, f: () => { merken(); setzen('uebergang', Number(v)); teileGeaendert(); } })) },
    { t: 'Crossfade-Kurve', aus: !mit, unter: kurvenMenue('kurveUeber') },
    { t: 'Clip-Lautstärke', aus: !mit || i < 0, unter: [-6, -3, -1, 0, 1, 3, 6].map((db) => ({ t: `${db > 0 ? '+' : ''}${db} dB`, an: i >= 0 && Math.round((E.teile[i] || {}).g || 0) === db, f: () => { merken(); E.teile[i].g = db; teileGeaendert(); } })) },
    { t: 'Clip-Tempo', aus: !mit || i < 0, unter: [80, 90, 95, 100, 105, 110, 120].map((p) => ({ t: `${p} %`, an: i >= 0 && Math.round(((E.teile[i] || {}).f || 1) * 100) === p, f: () => { merken(); E.teile[i].f = p / 100; teileGeaendert(); } })) },
  ];
}
function effekteMenue() {
  const liste = (feld, weg) => Object.entries(FX_NAMEN).filter(([k]) => k !== weg).map(([k, t]) => ({ t, an: E[feld] === k, f: () => { merken(); setzen(feld, k); } }));
  return [
    { titel: 'Effekte' },
    { t: 'Effekt hinzufügen', unter: [
      { t: 'Am Anfang (Fade-In)', unter: liste('effektAnfang', 'bremse') },
      { t: 'Am Ende (Fade-Out)', unter: liste('effektEnde', 'anlaufen') },
    ] },
    '-',
    { t: 'Alles umgehen', f: () => { merken(); E.effektAnfang = 'kein'; setzen('effektEnde', 'kein'); } },
  ];
}
function spurMenue() {
  return [
    { titel: 'Spur' },
    { t: 'Spur hinzufügen', f: async () => { const f = await ks.oeffnenDialog(false); if (f[0]) weiteresLied(f[0]); } },
    { t: 'Spur duplizieren', aus: NEIN },
    { t: 'Kanäle teilen', aus: NEIN, unter: [{ t: 'In linke/rechte Monospuren teilen', aus: NEIN }, { t: 'In Mitte-/Seiten-Monospuren teilen', aus: NEIN }] },
    '-',
    { t: 'Clips zur Spur kopieren', aus: NEIN },
    { t: 'Spur entfernen', aus: NEIN },
    { t: 'Spur beiseite legen', aus: NEIN },
    '-',
    { t: 'Unterspur hinzufügen', aus: NEIN },
    { t: 'Clips abwechselnd auf zwei Unterspuren staffeln', aus: NEIN },
    { t: 'Unterspuren in Spuren umwandeln', aus: NEIN, unter: [{ t: 'Effekte zur ersten Spur hinzufügen', aus: NEIN }, { t: 'Effekte zu allen Spuren hinzufügen', aus: NEIN }, { t: 'Effekte zur Spurgruppe hinzufügen', aus: NEIN }] },
    { t: 'Ausgewählte Spuren in Unterspuren dieser Spur umwandeln', aus: NEIN },
    '-',
    { t: 'Ausgewählte Spuren zu Gruppe hinzufügen', aus: NEIN },
    { t: 'Spurgruppen bearbeiten', aus: NEIN },
    { t: 'Gruppierung für ausgewählte Spuren aufheben', aus: NEIN },
    '-',
    { t: 'Ducking-Bedienelemente anzeigen', aus: NEIN },
  ];
}
function linealMenue() {
  const r = rasterAn();
  const raster = (an) => { $('rasterAn').checked = an; $('rasterAn').dispatchEvent(new Event('change')); };
  return [
    { titel: 'Zeitlineal' },
    { t: 'Timecode', aus: NEIN },
    { t: 'Zeit', an: !r, f: () => raster(false) },
    { t: 'Samples', aus: NEIN },
    { t: 'Sample-Blöcke', aus: NEIN },
    { t: 'Takte und Zählzeiten', an: r, f: () => raster(true) },
    '-',
    { t: 'Raster anzeigen', unter: [{ t: 'Ausblenden', an: !r, f: () => raster(false) }, { t: 'Im Hintergrund anzeigen', an: r, f: () => raster(true) }, { t: 'Über den Clips anzeigen', aus: NEIN }] },
    '-',
    { t: 'Zeitformat …', aus: NEIN },
    { t: 'Einstellungen als Standard speichern', aus: NEIN },
    '-',
    { t: 'Anfangspunkt des Lineals an Dateibeginn setzen', aus: NEIN },
    { t: 'Lineal-Nullpunkt am Positionszeiger setzen', aus: NEIN },
    '-',
    { t: 'Wiedergabebereich anzeigen', aus: NEIN },
    { t: 'Wiedergabe-Ankerpunkt anzeigen', aus: NEIN },
    { t: 'Pre-/Postroll anzeigen', aus: NEIN },
  ];
}sv.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (!orig) return;
  const x = ev.offsetX, y = ev.offsetY;
  if (y < LINEAL) { kmenu(ev.clientX, ev.clientY, linealMenue()); return; }
  if (x < SPURKOPF) { kmenu(ev.clientX, ev.clientY, spurMenue()); return; }
  const o = streifenTreffer(x, y);
  if (!o || y < o.y || y > o.y + o.hh) {
    kmenu(ev.clientX, ev.clientY, clipsMenue(null).concat([{ t: 'Einfügen', k: 'Strg+V', aus: !clipAblage, f: () => clipEinfuegen(hatTeile() ? E.teile.length - 1 : 0) }]));
    return;
  }
  if (hatTeile()) waehlen(o.i);
  const { r, pps } = streifenLayout(sv.clientWidth);
  const erster = o.i === 0, letzter = o.i === r.length - 1;
  const einB = Math.max(14, E.einblenden * E.tempo * pps), ausB = Math.max(14, E.ausblenden * E.tempo * pps);
  if (erster && x < o.x + einB) kmenu(ev.clientX, ev.clientY, fadeMenue('ein'));
  else if (letzter && x > o.x + o.b - ausB) kmenu(ev.clientX, ev.clientY, fadeMenue('aus'));
  else if (y > o.y + o.hh - 16) kmenu(ev.clientX, ev.clientY, effekteMenue());
  else if (y < o.y + o.hh / 2) kmenu(ev.clientX, ev.clientY, clipsMenue(o));
  else kmenu(ev.clientX, ev.clientY, aktiverClipMenue(o));
});
// Rechtsklick in der Audio-Datei
cv.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (!orig) return;
  const mk = E.marken.length > 0;
  kmenu(ev.clientX, ev.clientY, [
    { titel: 'Audio-Datei' },
    { t: 'Clip aus Auswahl erzeugen', k: 'Einfg', aus: !mk, f: klickeId('alsTeil') },
    { t: 'Auswahlbereich löschen', aus: !mk, f: klickeId('ausschneiden') },
    { t: 'Nur Auswahlbereich behalten', aus: !mk, f: klickeId('behalten') },
    { t: 'Auswahl aufheben', k: 'Esc', aus: !mk, f: klickeId('markWeg') },
    '-',
    { t: 'Am Positionszeiger teilen', k: 'S', f: klickeId('teilen') },
    { t: 'Anfang hier', k: 'A', aus: !hauptAnsicht(), f: klickeId('anfangHier') },
    { t: 'Ende hier', k: 'E', aus: !hauptAnsicht(), f: klickeId('endeHier') },
    '-',
    { t: 'Stille wegschneiden', f: klickeId('stille') },
    { t: 'Refrain finden', f: klickeId('refrain') },
  ]);
});
// Tastenkürzel für die Zwischenablage (Clips)
document.addEventListener('keydown', (ev) => {
  if (!ev.ctrlKey || ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT' || !hatTeile()) return;
  const k = ev.key.toLowerCase();
  if (k === 'c' && wahl >= 0) { clipAblage = { ...E.teile[wahl] }; meldung('Clip kopiert'); ev.preventDefault(); }
  else if (k === 'x' && wahl >= 0) { clipAblage = { ...E.teile[wahl] }; $('entfernen').click(); ev.preventDefault(); }
  else if (k === 'v' && clipAblage) { clipEinfuegen(wahl >= 0 ? wahl : E.teile.length - 1); ev.preventDefault(); }
});

// ---------- Reiter (Inspektor) ----------
function reiterWahl(name) {
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b.dataset.tab === name);
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.panel !== name;
}
for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => reiterWahl(b.dataset.tab));
// ---------- Teile bearbeiten ----------
const randVon = (o, x) => (Math.abs(x - o.x) < 9 ? 'q' : Math.abs(o.x + o.b - x) < 9 ? 'z' : null);
// Anfang (q) oder Ende (z) eines Teils setzen, innerhalb des Lieds und mindestens 0,2 s lang
function randSetzen(i, rand, wert) {
  const t = E.teile[i];
  const max = quellen[t.s || 0].dauer;
  if (rand === 'q') t.q = Math.max(0, Math.min(t.z - 0.2, wert));
  else t.z = Math.min(max, Math.max(t.q + 0.2, wert));
}
// Teil wählen und sein Lied in der Wellenform zeigen
function waehlen(i) {
  wahl = i;
  const s = E.teile[i]?.s || 0;
  if (s !== aktiv) { aktiv = s; welle = null; }
}
function teileGeaendert() {
  vorlageAufEigene();
  if (hatTeile()) kopfA = Math.min(kopfA, Math.max(0, rohLaenge() - 0.05));
  if (mussStrecken()) { pause(); tempoVorbereiten(); }
  alles();
  neuStarten();
}
// Ganzes Hauptlied als erster Teil (wenn noch keine Teile bestehen)
function ganzAlsTeil() {
  return { s: 0, q: E.start, z: E.ende, nr: ++E.zaehler };
}
const markenSortiert = () => [...E.marken].sort((x, y) => (x.s || 0) - (y.s || 0) || x.a - y.a);
const alsTeilVon = (m) => ({ s: m.s || 0, q: m.a, z: m.b, nr: m.nr });

$('alsTeil').addEventListener('click', () => {
  if (!E.marken.length) return;
  merken();
  const neu = E.marken.map(alsTeilVon);
  // Teile aus einem anderen Lied werden ins ganze Hauptlied eingefügt
  const dazu = [...neu];
  if (!hatTeile() && neu.some((t) => t.s !== 0)) { E.teile = [ganzAlsTeil()]; dazu.push(E.teile[0]); }
  const nach = wahl >= 0 && wahl < E.teile.length ? wahl + 1 : E.teile.length;
  E.teile.splice(nach, 0, ...neu);
  wahl = nach + neu.length - 1;
  E.marken = [];
  const text = neu.length === 1 ? 'Teil angefügt' : `${neu.length} Teile angefügt`;
  if (autoPassend() && E.teile.length > 1) meldung(`${text} · ${passendText(passendMachen(dazu))}`, 4500);
  else meldung(neu.length === 1 ? 'Teil angefügt – ziehe ihn in der Leiste an die richtige Stelle' : text);
  teileGeaendert();
  if (E.teile.length > 1) setTimeout(() => tipp('montage', 'Ein Stück in der Mitte packen und ziehen verschiebt es. Am Rand ziehen ändert die Länge. Rechtsklick: Übergang anhören. Pfeil zurück oder Strg+Z macht alles rückgängig.', sv), 900);
});
$('behalten').addEventListener('click', () => {
  if (!E.marken.length) return;
  merken();
  E.teile = markenSortiert().map(alsTeilVon);
  E.marken = [];
  wahl = -1; kopfA = 0;
  if (autoPassend() && E.teile.length > 1) meldung(passendText(passendMachen()), 4500);
  teileGeaendert();
});
$('ausschneiden').addEventListener('click', () => {
  if (!E.marken.length) return;
  merken();
  const basis = hatTeile() ? E.teile : [ganzAlsTeil()];
  const neu = [];
  for (const t of basis) {
    let stuecke = [{ ...t }];
    for (const m of E.marken) {
      if ((m.s || 0) !== (t.s || 0)) continue;
      stuecke = stuecke.flatMap((p) => {
        if (m.b <= p.q || m.a >= p.z) return [p];
        const r = [];
        if (m.a > p.q) r.push({ ...p, z: m.a });
        if (m.b < p.z) r.push({ ...p, q: m.b });
        return r;
      });
    }
    stuecke.filter((p) => p.z - p.q > 0.05).forEach((p, k) => neu.push(k === 0 ? p : { ...p, nr: ++E.zaehler }));
  }
  if (!neu.length) { verlauf.pop(); meldung('Dann bliebe nichts mehr übrig'); return; }
  E.teile = neu;
  E.marken = [];
  wahl = -1;
  meldung('Ausgeschnitten');
  teileGeaendert();
});
$('teilen').addEventListener('click', () => {
  if (!orig) return;
  const kq = kopfQuelle();
  merken();
  if (!hatTeile()) {
    if (aktiv !== 0 || kopf <= E.start + 0.1 || kopf >= E.ende - 0.1) { verlauf.pop(); meldung('Stelle den Abspielkopf zuerst ins Hauptlied'); return; }
    E.teile = [{ s: 0, q: E.start, z: kopf, nr: ++E.zaehler }, { s: 0, q: kopf, z: E.ende, nr: ++E.zaehler }];
    kopfA = kopf - E.start;
    wahl = 0;
  } else {
    const t = E.teile[kq.i];
    if (!t || kq.t <= t.q + 0.1 || kq.t >= t.z - 0.1) { verlauf.pop(); meldung('An dieser Stelle lässt sich nicht teilen'); return; }
    E.teile.splice(kq.i, 1, { ...t, z: kq.t }, { ...t, q: kq.t, nr: ++E.zaehler });
    wahl = kq.i;
  }
  teileGeaendert();
});
$('markWeg').addEventListener('click', () => { if (E.marken.length) { merken(); E.marken = []; alles(); } });
document.querySelectorAll('[data-rand]').forEach((b) => b.addEventListener('click', () => {
  if (!hatTeile() || wahl < 0) return;
  const [rand, d] = b.dataset.rand.split(':');
  merken();
  randSetzen(wahl, rand, E.teile[wahl][rand] + +d);
  teileGeaendert();
}));
$('uebergangHoeren').addEventListener('click', () => {
  if (!hatTeile() || wahl < 0) return;
  // 3 s vor dem Anfang des gewählten Teils (beim ersten Teil: ab Anfang)
  const x = Math.max(0, teilAnfaenge()[wahl] - (wahl > 0 ? 3 : 0));
  kopfA = x;
  spielen(x / E.tempo);
});
// ---------- Passend machen: aus den Teilen soll ein durchgehendes Lied werden ----------
// Keine Stille an den Schnitten, Schnitte auf dem Takt, Tempo wie Lied A (Tonhöhe bleibt),
// alle Teile gleich laut. Übergänge liegen mittig auf dem Schnitt (Ton.teilPlan).
const bpmCache = new Map();
// Takt-Raster je Lied (einmal berechnet)
function liedRaster(s) {
  const q = quellen[s];
  if (!q) return null;
  if (!bpmCache.has(q.pfad)) bpmCache.set(q.pfad, Ton.raster(q.buf));
  return bpmCache.get(q.pfad);
}
const liedBpm = (s) => (liedRaster(s) ? liedRaster(s).bpm : 0);
const rasterAn = () => $('rasterAn').checked;
// Zeit beim Ziehen: auf den nächsten Schlag einrasten, wenn das Raster an ist (Alt-Taste = frei)
function rasterZeit(t, ev) {
  const r = rasterAn() && !(ev && ev.altKey) ? liedRaster(aktiv) : null;
  return r ? Math.min(sicht().dauer, Ton.aufRaster(r, t, 'schlag')) : t;
}
// Schnitt wie bei Steinberg: auf die nächste Eins (Taktanfang), fein auf den Anschlag, dann Nulldurchgang.
// Ohne erkennbaren Takt: nächster Anschlag.
function einrasten(s, t, art = 'takt') {
  const buf = quellen[s].buf;
  const rg = liedRaster(s);
  // Raster aus der Umgebung des Schnitts (Tempo kann sich im Lied ändern); sonst das ganze Lied
  const ro = rg ? Ton.rasterOrt(buf, t, rg.P) : null;
  const r = ro || rg;
  let g0 = r ? Ton.aufRaster(r, t, art) : t;
  // Rasterlinie hinter dem Liedende: die vorherige nehmen
  if (r && g0 > buf.duration - 0.05) g0 -= (art === 'takt' ? 4 : 1) * r.P;
  // Örtliches Raster liegt genau auf dem Schlag: nicht nachkorrigieren (verschob richtige Schnitte um 20–45 ms)
  const x = ro ? g0 : r ? Ton.einsatz(buf, g0, 0.06) : Ton.einsatz(buf, t);
  return Ton.nullstelle(buf, Math.min(buf.duration, x));
}
const autoPassend = () => $('autoPassend').checked;
function passendMachen(neu) {
  const teile = E.teile;
  const ziel = new Set(neu || teile);
  const grund = liedBpm(0);
  const naht = (a, b) => a && b && (a.s || 0) === (b.s || 0) && Math.abs(a.z - b.q) < 0.02 && (a.f || 1) === (b.f || 1);
  const r = { takt: 0, tempo: [], laut: 0 };
  teile.forEach((t, i) => {
    const vor = teile[i - 1], nach = teile[i + 1];
    const buf = quellen[t.s || 0].buf;
    // Tempo an Lied A angleichen (nur deutliche Takte, höchstens ±20 %)
    if (ziel.has(t)) {
      t.f = 1;
      const b = (t.s || 0) !== 0 && grund ? liedBpm(t.s) : 0;
      if (b) {
        let f = grund / b;
        while (f > 1.41) f /= 2;
        while (f < 0.71) f *= 2;
        if (f > 0.8 && f < 1.25 && Math.abs(f - 1) > 0.01) { t.f = Math.round(f * 1000) / 1000; r.tempo.push(Math.round(f * 100)); }
      }
    }
    let q = t.q, z = t.z;
    const vorne = i > 0 && !naht(vor, t) && (ziel.has(t) || ziel.has(vor));
    const hinten = i < teile.length - 1 && !naht(t, nach) && (ziel.has(t) || ziel.has(nach));
    if (ziel.has(t)) {
      const [q2, z2] = Ton.stilleRand(buf, q, z);
      if (vorne) q = q2;
      if (hinten) z = z2;
    }
    const q0 = q, z0 = z;
    if (vorne) q = einrasten(t.s || 0, q0);
    if (hinten) z = einrasten(t.s || 0, z0);
    // Teil kürzer als ein Takt: dann auf Schläge statt auf Takte
    if (z - q < 0.3) { q = vorne ? einrasten(t.s || 0, q0, 'schlag') : q0; z = hinten ? einrasten(t.s || 0, z0, 'schlag') : z0; }
    if (z - q > 0.3 && (Math.abs(q - t.q) > 0.005 || Math.abs(z - t.z) > 0.005)) { r.takt++; t.q = q; t.z = z; }
  });
  // Lautstärke: alle so laut wie Teil 1
  if (teile.length > 1) {
    const laut = (t) => Ton.angleichDb(quellen[t.s || 0].buf, t.q, t.z, '-14');
    const z0 = laut(teile[0]);
    // Teile aus demselben Lied behalten ihre Dynamik (Refrain darf lauter sein als die Einleitung)
    for (const t of teile) if ((t.s || 0) === (teile[0].s || 0)) t.g = 0; else { t.g = Math.round(Math.max(-12, Math.min(12, laut(t) - z0)) * 10) / 10; r.laut = Math.max(r.laut, Math.abs(t.g)); }
  }
  return r;
}
function passendText(r) {
  const teile = [liedRaster(0) ? 'Schnitte auf der Eins' : 'Übergänge auf dem Takt'];
  if (r.tempo.length) teile.push(`Tempo angeglichen (${r.tempo.map((x) => x + ' %').join(', ')})`);
  if (r.laut >= 0.5) teile.push('gleich laut');
  return teile.join(' · ');
}
$('passend').addEventListener('click', () => {
  if (!hatTeile()) return;
  merken();
  const r = passendMachen();
  meldung(passendText(r) + ' – mit «▶ Anhören» prüfen', 4500);
  teileGeaendert();
});
// ---------- Anleitung (Erklärvideo) ----------
// Das Video liegt auf dem eigenen Server (fester Link); ohne Internet spielt das mitgelieferte.
$('video').addEventListener('error', () => {
  const v = $('video');
  if (v.dataset.ersatz && !v.src.endsWith(v.dataset.ersatz)) { v.src = v.dataset.ersatz; if (!$('videoModal').hidden) v.play().catch(() => {}); }
});
function anleitungZeigen() {
  pause();
  $('videoModal').hidden = false;
  $('video').currentTime = 0;
  $('video').play().catch(() => {});
}
function anleitungZu() {
  $('video').pause();
  $('videoModal').hidden = true;
}
$('anleitung').addEventListener('click', anleitungZeigen);
$('videoZu').addEventListener('click', anleitungZu);
$('videoModal').addEventListener('click', (ev) => { if (ev.target === $('videoModal')) anleitungZu(); });
// Solange das Video offen ist: Esc schliesst, andere Tasten steuern nicht das Lied
document.addEventListener('keydown', (ev) => {
  if ($('videoModal').hidden) return;
  if (ev.key === 'Escape') anleitungZu();
  ev.stopImmediatePropagation();
}, true);
// Einmal nach dem Update auf das Video hinweisen (nicht im Prüfmodus)
if (localStorage.getItem('anleitungGesehen') !== '3' && !ks.testModus) {
  localStorage.setItem('anleitungGesehen', '3');
  setTimeout(() => meldung('Neues Erklärvideo – oben rechts auf «Hilfe» klicken', 9000), 1200);
}

$('autoPassend').checked = localStorage.getItem('autoPassend') !== 'nein';
$('rasterAn').checked = localStorage.getItem('rasterAn') !== 'nein';
$('rasterAn').addEventListener('change', () => { localStorage.setItem('rasterAn', rasterAn() ? 'ja' : 'nein'); alles(); });
$('autoPassend').addEventListener('change', () => localStorage.setItem('autoPassend', autoPassend() ? 'ja' : 'nein'));$('doppeln').addEventListener('click', () => {
  if (!hatTeile() || wahl < 0) return;
  merken();
  E.teile.splice(wahl + 1, 0, { ...E.teile[wahl] });
  wahl++;
  teileGeaendert();
});
$('entfernen').addEventListener('click', () => {
  if (!hatTeile() || wahl < 0) return;
  if (E.teile.length === 1) { meldung('Der letzte Teil bleibt – nimm «Ganzes Lied», um neu anzufangen'); return; }
  merken();
  E.teile.splice(wahl, 1);
  wahl = Math.min(wahl, E.teile.length - 1);
  teileGeaendert();
});
// ---------- Lied kürzen: Ablauf vorschlagen (Wunsch 20.12.2026) ----------
// Lied A wird in Abschnitte zerlegt (Ton.ablauf); Ton.ablaufVorschlaege wählt, was wegfällt, so dass die
// Sprünge musikalisch passen (gleiche Akkorde vor und nach dem Sprung). Danach «Passend machen» (Eins, Überblendung).
let vorschlagListe = null, vorschlagNr = 0;
async function ablaufHolen() {
  const q = quellen[0];
  if (!q.ablauf) {
    $('laedt').hidden = false;
    $('laedtText').textContent = 'Lied wird in Strophen und Refrains zerlegt …';
    await new Promise((r) => setTimeout(r, 50));
    try { q.ablauf = Ton.ablauf(q.buf, liedRaster(0)) || { abschnitte: [] }; } finally { $('laedt').hidden = true; }
  }
  return q.ablauf;
}
async function ablaufVorschlag(anders = false) {
  if (!orig) return;
  const ab = await ablaufHolen();
  if (ab.abschnitte.length < 3) { meldung('In diesem Lied lassen sich keine Strophen und Refrains erkennen (kein deutlicher Takt).', 5000); return; }
  const ziel = Number($('zielLaenge').value);
  if (!anders || !vorschlagListe || vorschlagListe.ziel !== ziel) { vorschlagListe = { ziel, liste: Ton.ablaufVorschlaege(ab, ziel) }; vorschlagNr = 0; }
  else vorschlagNr = (vorschlagNr + 1) % vorschlagListe.liste.length;
  const v = vorschlagListe.liste[vorschlagNr];
  if (!v) return;
  merken();
  const S = ab.abschnitte, laeufe = [];
  for (const i of v.behalt) { const L = laeufe[laeufe.length - 1]; if (L && L[L.length - 1] === i - 1) L.push(i); else laeufe.push([i]); }
  aktiv = 0; welle = null;
  E.marken = [];
  E.teile = laeufe.map((L) => ({ s: 0, q: S[L[0]].a, z: S[L[L.length - 1]].b, nr: ++E.zaehler, titel: L.length > 1 ? `${S[L[0]].name} … ${S[L[L.length - 1]].name}` : S[L[0]].name }));
  wahl = -1; kopfA = 0;
  const weg = S.filter((_, i) => !v.behalt.includes(i)).map((s) => s.name);
  const pt = E.teile.length > 1 ? passendText(passendMachen()) : '';
  teileGeaendert();
  meldung(`Vorschlag ${vorschlagNr + 1}: ${zeit(dauerNeu(), false)} · weggelassen: ${weg.join(', ') || 'nichts'}${pt ? ' · ' + pt : ''}`, 8000);
}
$('ablaufVorschlag').addEventListener('click', () => ablaufVorschlag(false));
$('ablaufAnders').addEventListener('click', () => ablaufVorschlag(true));

$('aufloesen').addEventListener('click', () => {
  if (!hatTeile()) return;
  merken();
  E.teile = [];
  wahl = -1;
  aktiv = 0; welle = null;
  kopf = E.start;
  teileGeaendert();
});
$('uebergang').addEventListener('change', () => {
  merken();
  E.uebergang = +$('uebergang').value;
  teileGeaendert();
});

// ---------- Anzeige ----------
function regler(id, wert, text) {
  const r = $(id);
  r.value = wert;
  r.style.setProperty('--p', `${((wert - r.min) / (r.max - r.min)) * 100}%`);
  if (text !== undefined) $(id + 'Wert').textContent = text;
}
function alles() {
  const hat = !!orig;
  const haupt = hauptAnsicht();
  arrAktuell();
  $('anfangZeit').textContent = zeit(E.start);
  $('endeZeit').textContent = zeit(E.ende);
  document.querySelectorAll('.chip').forEach((c) => (c.style.visibility = haupt || !hat ? 'visible' : 'hidden'));
  const ra = hat && rasterAn() ? liedRaster(aktiv) : null;
  $('rasterInfo').textContent = ra ? `♩ ${Math.round(ra.bpm)}` : hat && rasterAn() ? 'kein Takt' : '';
  $('neueLaenge').textContent = hat ? zeit(dauerNeu(), false) : '0:00';
  $('gesamt').textContent = hat ? zeit(dauerNeu(), false) : '0:00';
  regler('laut', E.lautDb, `${E.lautDb > 0 ? '+' : ''}${String(E.lautDb).replace('.', ',')} dB`);
  regler('tempo', Math.round(E.tempo * 100), `${Math.round(E.tempo * 100)} %`);
  regler('ein', E.einblenden, `${E.einblenden.toFixed(1).replace('.', ',')} s`);
  regler('aus', E.ausblenden, `${E.ausblenden.toFixed(1).replace('.', ',')} s`);
  $('normalisieren').value = E.normalisieren;
  $('lautheitAnzeige').textContent = E.normalisieren === 'aus' ? 'nicht angeglichen' : E.normalisieren === 'spitze' ? 'Spitze −1 dB' : `Ziel ${String(E.normalisieren).replace('-', '−')} LUFS`;
  $('uebergang').value = String(E.uebergang);
  for (const k of ['kurveEin', 'kurveAus', 'kurveUeber']) $(k).value = E[k] || 'sinus';
  for (const [box, wert] of [['fxAnfang', E.effektAnfang], ['fxEnde', E.effektEnde]])
    for (const b of $(box).children) b.classList.toggle('on', b.dataset.fx === wert);
  for (const id of ['speichern', 'speichernOben', 'play', 'zumAnfang', 'zumEnde', 'anfangHoeren', 'endeHoeren', 'stille', 'refrain', 'teilen'])
    $(id).disabled = !hat;
  for (const id of ['anfangHier', 'endeHier']) $(id).disabled = !hat || !haupt;
  const mk = E.marken.length > 0;
  for (const id of ['alsTeil', 'ausschneiden', 'behalten', 'markWeg']) $(id).disabled = !mk;
  for (const id of ['doppeln', 'entfernen']) $(id).disabled = !hatTeile() || wahl < 0;
  $('aufloesen').disabled = !hatTeile();
  $('passend').disabled = !hatTeile() || E.teile.length < 2;
  const gt = hatTeile() && wahl >= 0 ? E.teile[wahl] : null;
  $('randzeile').style.visibility = gt ? 'visible' : 'hidden';
  const fein = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0').replace('.', ',')}`;
  if (gt) { $('teilQ').textContent = fein(gt.q); $('teilZ').textContent = fein(gt.z); }
  $('uebergang').disabled = !hatTeile();
  $('markInfo').textContent = mk
    ? `${E.marken.length === 1 ? 'Markierung' : E.marken.length + ' Markierungen'}: ${E.marken.map((m) => `${quellen.length > 1 ? BUCHST[m.s || 0] + ' ' : ''}${zeit(m.a)}–${zeit(m.b)}`).join(' · ')}`
    : 'Ziehe in der Wellenform, um Teile zu markieren · Strg+Ziehen = weitere · Alt = ohne Raster';
  $('teilInfo').textContent = hatTeile()
    ? `${E.teile.length} Teile – mit der Maus verschieben · Doppelklick = vorhören · Entf = entfernen`
    : 'Neue Reihenfolge: markiere Teile und drücke «＋ Als Teil übernehmen» · «Hier teilen» teilt an der Abspielstelle';
  if (hat && E.normalisieren !== 'aus') normDb = hatTeile() && arr ? Ton.angleichDb(arr, 0, arr.duration, E.normalisieren) : Ton.angleichDb(orig, E.start, E.ende, E.normalisieren);
  reiter();
  zeitachse();
  zeichnen();
  zeitAnzeige();
}
function zeitAnzeige() {
  $('zeit').textContent = zeit(orig ? ausgabeZeit() : 0);
}

function schleife() {
  const x = ton.position();
  if (x !== null && !ziehen && !streifenZug) {
    if (hatTeile()) kopfA = x * E.tempo;
    else kopf = E.start + x * E.tempo;
    zeitAnzeige();
    zeichnen();
  }
  requestAnimationFrame(schleife);
}

// ---------- Bedienung ----------
function setzen(feld, wert, sofort = true) {
  E[feld] = wert;
  alles();
  if (sofort) neuStarten();
  if (feld !== 'start' && feld !== 'ende') vorlageAufEigene();
}
function vorlageAufEigene() {
  if ($('vorlage').value !== EIGENE) $('vorlage').value = EIGENE;
}

for (const [id, feld, f] of [['laut', 'lautDb', (v) => v], ['ein', 'einblenden', (v) => v], ['aus', 'ausblenden', (v) => v], ['tempo', 'tempo', (v) => v / 100]]) {
  const r = $(id);
  r.addEventListener('pointerdown', merken);
  r.addEventListener('keydown', merken);
  r.addEventListener('input', () => {
    if (feld === 'tempo') {
      E.tempo = f(+r.value);
      pause();
      alles();
      vorlageAufEigene();
      return;
    }
    setzen(feld, f(+r.value), false);
  });
  r.addEventListener('change', () => {
    if (feld === 'tempo') tempoVorbereiten();
    else neuStarten();
  });
  r.addEventListener('dblclick', () => {
    merken();
    E[feld] = f(+r.dataset.standard);
    if (feld === 'tempo') { pause(); tempoVorbereiten(); }
    alles();
    neuStarten();
  });
}
$('normalisieren').addEventListener('change', () => { merken(); setzen('normalisieren', $('normalisieren').value); });
for (const [box, feld] of [['fxAnfang', 'effektAnfang'], ['fxEnde', 'effektEnde']]) {
  $(box).addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    merken();
    setzen(feld, b.dataset.fx);
    if (orig && b.dataset.fx !== 'kein') vorhoeren(feld === 'effektAnfang' ? 'anfang' : 'ende');
  });
}
document.querySelectorAll('[data-schub]').forEach((b) => b.addEventListener('click', () => {
  if (!orig || !hauptAnsicht()) return;
  const [feld, d] = b.dataset.schub.split(':');
  merken();
  if (feld === 'start') E.start = Math.max(0, Math.min(E.ende - 0.5, E.start + +d));
  else E.ende = Math.min(datei.dauer, Math.max(E.start + 0.5, E.ende + +d));
  kopf = feld === 'start' ? E.start : Math.max(E.start, E.ende - 3);
  alles();
  neuStarten();
}));

function vorhoeren(seite) {
  const D = dauerNeu();
  const x = seite === 'anfang' ? 0 : Math.max(0, D - Math.max(6, Ton.effektLaenge(E.ausblenden) + 3));
  if (hatTeile()) kopfA = x * E.tempo; else kopf = E.start + x * E.tempo;
  spielen(x);
}
function schneiden(art, still) {
  if (!orig) return;
  if (!still) merken();
  if (art === 'stille') {
    const r = Ton.stilleGrenzen(orig);
    const weg = r.start + (datei.dauer - r.ende);
    E.start = r.start; E.ende = r.ende;
    if (!still) meldung(weg > 0.3 ? `${weg.toFixed(1).replace('.', ',')} s Stille weggeschnitten` : 'Keine Stille gefunden');
  } else if (art === 'refrain') {
    const r = Ton.refrain(orig, 30);
    E.start = r.start; E.ende = r.ende;
    if (!still) meldung(`Lautester Teil gewählt: ${zeit(r.start)} bis ${zeit(r.ende)}`);
  }
  // Anfang und Ende gelten fürs ganze Hauptlied: zusammengesetzte Teile werden dabei aufgelöst
  if (hatTeile()) { E.teile = []; wahl = -1; }
  aktiv = 0; welle = null;
  kopf = E.start;
  if (mussStrecken()) tempoVorbereiten();
  if (!still) { alles(); neuStarten(); }
}

$('play').addEventListener('click', () => (ton.laeuft ? pause() : spielen()));
$('zumAnfang').addEventListener('click', () => { if (hatTeile()) kopfA = 0; else kopf = E.start; alles(); neuStarten(); });
$('zumEnde').addEventListener('click', () => vorhoeren('ende'));
$('anfangHoeren').addEventListener('click', () => vorhoeren('anfang'));
$('endeHoeren').addEventListener('click', () => vorhoeren('ende'));
$('anfangHier').addEventListener('click', () => { if (hauptAnsicht() && kopf < E.ende - 0.5) { merken(); E.start = kopf; alles(); } });
$('endeHier').addEventListener('click', () => { if (hauptAnsicht() && kopf > E.start + 0.5) { merken(); E.ende = kopf; pause(); alles(); } });
$('stille').addEventListener('click', () => schneiden('stille'));
$('refrain').addEventListener('click', () => schneiden('refrain'));
$('rueck').addEventListener('click', rueckgaengig);
$('oeffnen').addEventListener('click', async () => { const f = await ks.oeffnenDialog(false); if (f[0]) laden(f[0]); });
$('oeffnen2').addEventListener('click', () => $('oeffnen').click());

document.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT' && ev.target.type === 'text') return;
  if (!$('nameModal').hidden || !$('mehrereModal').hidden) return;
  if (ev.ctrlKey && ev.key.toLowerCase() === 'z') { ev.preventDefault(); rueckgaengig(); return; }
  if (ev.ctrlKey && ev.key.toLowerCase() === 's') { ev.preventDefault(); speichern(); return; }
  if (ev.ctrlKey && ev.key.toLowerCase() === 'o') { ev.preventDefault(); $('oeffnen').click(); return; }
  if (ev.ctrlKey && ev.key.toLowerCase() === 'd') { ev.preventDefault(); if (!$('doppeln').disabled) $('doppeln').click(); return; }
  if (ev.key === 'Insert' && !$('alsTeil').disabled) { ev.preventDefault(); $('alsTeil').click(); return; }
  if (ev.key === 'Home') { ev.preventDefault(); $('zumAnfang').click(); return; }
  // Wie in WaveLab: Eingabetaste = Start, 0 auf dem Ziffernblock = Stopp
  if (ev.key === 'Enter' && ev.target.tagName !== 'BUTTON' && orig) { ev.preventDefault(); spielen(); return; }
  if (ev.code === 'Numpad0') { ev.preventDefault(); pause(); return; }
  if (ev.key === 'End') { ev.preventDefault(); $('zumEnde').click(); return; }
  if (ev.key === 'Backspace' && !$('entfernen').disabled) { ev.preventDefault(); $('entfernen').click(); return; }
  if (!orig) return;
  if (ev.target.tagName === 'SELECT') return;
  if (ev.code === 'Space') { ev.preventDefault(); ton.laeuft ? pause() : spielen(); }
  else if (ev.key === 'a' || ev.key === 'A') $('anfangHier').click();
  else if (ev.key === 'e' || ev.key === 'E') $('endeHier').click();
  else if (ev.key === 's' || ev.key === 'S') $('teilen').click();
  else if (ev.key === 'Escape') $('markWeg').click();
  else if (ev.key === 'Delete') $('entfernen').click();
  else if (ev.target.type !== 'range' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
    const d = ev.key === 'ArrowLeft' ? -5 : 5;
    if (hatTeile()) kopfA = Math.max(0, Math.min(rohLaenge(), kopfA + d));
    else kopf = Math.max(E.start, Math.min(E.ende, kopf + d));
    alles();
    neuStarten();
  }
});

// Ziehen und Ablegen: ins leere Programm = öffnen, sonst als weiteres Lied dazunehmen
let dropZaehler = 0;
window.addEventListener('dragenter', (ev) => { ev.preventDefault(); dropZaehler++; $('drop').textContent = orig ? 'Loslassen = als weiteres Lied dazunehmen' : 'Loslassen zum Öffnen'; $('drop').hidden = false; });
window.addEventListener('dragleave', () => { if (--dropZaehler <= 0) { dropZaehler = 0; $('drop').hidden = true; } });
window.addEventListener('dragover', (ev) => ev.preventDefault());
window.addEventListener('drop', (ev) => {
  ev.preventDefault();
  dropZaehler = 0;
  $('drop').hidden = true;
  const pfade = [...ev.dataTransfer.files].map((f) => ks.pfadVon(f)).filter(Boolean);
  if (pfade.length === 1) (orig ? weiteresLied : laden)(pfade[0]);
  else if (pfade.length > 1) mehrereOeffnen(pfade);
});

// ---------- Vorlagen ----------
const alleVorlagen = () => [...VORLAGEN, ...vorlagen];
function vorlagenListe(wahl) {
  const s = $('vorlage');
  s.innerHTML = '';
  const add = (wert, text) => { const o = document.createElement('option'); o.value = wert; o.textContent = text; s.append(o); };
  add(EIGENE, 'Eigene Einstellung');
  for (const v of VORLAGEN) add(v.id, v.name);
  for (const v of vorlagen) add(v.id, '★ ' + v.name);
  s.value = wahl || EIGENE;
}
$('vorlage').addEventListener('change', () => {
  const v = alleVorlagen().find((x) => x.id === $('vorlage').value);
  if (!v) return;
  merken();
  Object.assign(E, { lautDb: 0, tempo: 1, normalisieren: 'aus', einblenden: 0, ausblenden: 0, effektAnfang: 'kein', effektEnde: 'kein' }, v.e);
  if (E.angleichen) { E.normalisieren = '-14'; delete E.angleichen; }
  if (v.schnitt) schneiden(v.schnitt, true);
  tempoVorbereiten();
  alles();
  neuStarten();
  einst.vorlage = v.id;
  ks.einstSchreiben(einst);
  meldung(`Vorlage «${v.name}» angewendet`);
});
$('vorlageSpeichern').addEventListener('click', () => {
  $('vorlageName').value = '';
  $('nameFehler').textContent = '';
  $('nameModal').hidden = false;
  $('vorlageName').focus();
});
$('nameAbbrechen').addEventListener('click', () => ($('nameModal').hidden = true));
$('vorlageName').addEventListener('input', () => ($('nameFehler').textContent = ''));
$('vorlageName').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('nameOk').click(); if (ev.key === 'Escape') $('nameAbbrechen').click(); });
$('nameOk').addEventListener('click', async () => {
  const name = $('vorlageName').value.trim();
  if (!name) { $('nameFehler').textContent = 'Gib der Vorlage einen Namen.'; return; }
  const { lautDb, tempo, einblenden, ausblenden, effektAnfang, effektEnde, normalisieren } = E;
  const alt = vorlagen.find((v) => v.name.toLowerCase() === name.toLowerCase());
  const v = { id: alt ? alt.id : 'v' + Date.now(), name, e: { lautDb, tempo, einblenden, ausblenden, effektAnfang, effektEnde, normalisieren } };
  vorlagen = vorlagen.filter((x) => x !== alt).concat(v);
  await ks.vorlagenSchreiben(vorlagen);
  vorlagenListe(v.id);
  $('nameModal').hidden = true;
  meldung(`Vorlage «${name}» gespeichert`);
});

// ---------- Speichern ----------
$('format').addEventListener('change', () => { einst.format = $('format').value; ks.einstSchreiben(einst); });
let zuletzt = null;
ks.bei('fortschritt', (p) => {
  $('balken').style.width = `${Math.round(p * 100)}%`;
});
async function speichern() {
  if (!orig) return;
  const format = $('format').value;
  const vorschlag = await ks.zielname(datei.pfad, null, format);
  const ziel = await ks.speichernDialog(vorschlag, format);
  if (!ziel) return;
  pause();
  $('speichernTitel').textContent = 'Wird gespeichert …';
  $('speichernText').textContent = ziel;
  $('balken').style.width = '0%';
  $('speichernKnoepfe').hidden = true;
  $('speichernModal').hidden = false;
  try {
    zuletzt = await ks.speichern(datei.pfad, ziel, { ...E, teile: teileWirk(), quellen: quellen.map((q) => q.pfad) }, format);
    $('balken').style.width = '100%';
    $('speichernTitel').textContent = 'Gespeichert';
    $('imOrdner').hidden = false;
  } catch (e) {
    $('speichernTitel').textContent = 'Speichern hat nicht geklappt';
    $('speichernText').textContent = kurz(e);
    $('imOrdner').hidden = true;
  }
  $('speichernKnoepfe').hidden = false;
}
$('speichern').addEventListener('click', speichern);
$('speichernOk').addEventListener('click', () => ($('speichernModal').hidden = true));
$('imOrdner').addEventListener('click', () => { if (zuletzt) ks.zeigen(zuletzt); $('speichernModal').hidden = true; });

// ---------- Mehrere Dateien ----------
let stapel = [];
let stapelOrdner = null;
let stapelLaeuft = false;
function mehrereOeffnen(pfade) {
  stapel = pfade.map((p) => ({ pfad: p, status: 'wartet' }));
  stapelZeigen();
  $('mehrereLos').disabled = false;
  $('mehrereModal').hidden = false;
}
function stapelZeigen() {
  const l = $('mehrereListe');
  l.innerHTML = '';
  for (const s of stapel) {
    const z = document.createElement('div');
    z.className = 'eintrag';
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = s.pfad.split(/[\\/]/).pop();
    const st = document.createElement('span');
    st.className = 's' + (s.status === 'fertig' ? ' ok' : s.status.startsWith('Fehler') ? ' feh' : '');
    st.textContent = s.status === 'fertig' ? '✓ fertig' : s.status;
    z.append(n, st);
    l.append(z);
  }
}
$('mehrere').addEventListener('click', async () => {
  const f = await ks.oeffnenDialog(true);
  if (f.length) mehrereOeffnen(f);
});
$('mehrereZu').addEventListener('click', () => { if (!stapelLaeuft) $('mehrereModal').hidden = true; });
$('mehrereOrdnerWahl').addEventListener('click', async () => {
  const o = await ks.ordnerDialog();
  if (o) { stapelOrdner = o; $('mehrereOrdner').textContent = o; }
});
$('mehrereLos').addEventListener('click', async () => {
  if (stapelLaeuft) return;
  stapelLaeuft = true;
  $('mehrereLos').disabled = true;
  $('mehrereZu').disabled = true;
  const art = document.querySelector('input[name=schnitt]:checked').value;
  const format = $('format').value;
  let ok = 0;
  for (const s of stapel) {
    try {
      s.status = 'wird geladen …'; stapelZeigen();
      const r = await ks.laden(s.pfad);
      const buf = Ton.zuPuffer(ton.ctx, r.daten);
      let start = 0, ende = buf.duration;
      if (art === 'stille') ({ start, ende } = Ton.stilleGrenzen(buf));
      else if (art === 'refrain') ({ start, ende } = Ton.refrain(buf, 30));
      s.status = 'wird gespeichert …'; stapelZeigen();
      const ziel = await ks.zielname(s.pfad, stapelOrdner, format);
      await ks.speichern(s.pfad, ziel, { ...E, start, ende, teile: [], marken: [], quellen: [s.pfad] }, format);
      s.status = 'fertig';
      ok++;
    } catch (e) {
      s.status = 'Fehler: ' + kurz(e).slice(0, 60);
    }
    stapelZeigen();
  }
  stapelLaeuft = false;
  $('mehrereZu').disabled = false;
  meldung(`${ok} von ${stapel.length} Dateien gespeichert`);
});

// ---------- Updates ----------
ks.bei('update-bereit', (v) => {
  $('updateVersion').textContent = v;
  $('update').hidden = false;
  // Gross in der Mitte zeigen (Wunsch 20.12.2026: oben war es zu klein)
  $('updateModalVersion').textContent = v;
  $('updateModal').hidden = false;
});
$('updateJetzt').addEventListener('click', () => ks.updateJetzt());
$('updateModalJetzt').addEventListener('click', () => ks.updateJetzt());
$('updateModalSpaeter').addEventListener('click', () => { $('updateModal').hidden = true; });
ks.bei('datei-oeffnen', (p) => laden(p));

// ---------- Start ----------
window.addEventListener('resize', () => { welle = null; zeichnen(); });
(async () => {
  einst = await ks.einstLesen();
  vorlagen = await ks.vorlagenLesen();
  vorlagenListe(einst.vorlage && alleVorlagen().some((v) => v.id === einst.vorlage) ? einst.vorlage : EIGENE);
  const v = alleVorlagen().find((x) => x.id === $('vorlage').value);
  if (v) Object.assign(E, v.e);
  if (E.angleichen) { E.normalisieren = '-14'; delete E.angleichen; }
  if (einst.format) $('format').value = einst.format;
  $('version').textContent = 'Version ' + (await ks.version());
  alles();
  requestAnimationFrame(schleife);
})();

// Für automatische Prüfungen
window.__ks = { get E() { return E; }, alles, streifenLayout, streifenTreffer, waehlen, liedBpm, liedRaster, rohLaenge, weiteresLied, get quellen() { return quellen; }, get kopfA() { return kopfA; }, laden, spielen, pause, schneiden, speichernNach: (ziel, format) => ks.speichern(datei.pfad, ziel, { ...E, teile: teileWirk(), quellen: quellen.map((q) => q.pfad) }, format), ton, get datei() { return datei; }, gestreckt, tempoVorbereiten, tipp, zoomSetzen, ablaufVorschlag, ablaufHolen };
