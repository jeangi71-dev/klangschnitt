'use strict';
const $ = (id) => document.getElementById(id);
const ton = new Ton.Spieler();

const STANDARD = { start: 0, ende: 0, lautDb: 0, tempo: 1, einblenden: 0, ausblenden: 0, effektAnfang: 'kein', effektEnde: 'kein', normalisieren: 'aus',
  teile: [], uebergang: 0.5, marken: [], zaehler: 0 };
let E = { ...STANDARD };
// Teile: { q, z (Quelle in s), nr (Nummer/Farbe) }. Markierungen: { a, b, nr }.
const FARBEN = ['#2fbf8a', '#f0b44a', '#ff6b9a', '#5bc0eb', '#c38bff', '#ff9f43', '#7ed957', '#4f8cff'];
const farbe = (nr) => FARBEN[(nr - 1) % FARBEN.length];
let wahl = -1;        // gewählter Teil in der Leiste
let kopfA = 0;        // Abspielposition in den zusammengesetzten Teilen (s, vor dem Tempo)
let arr = null;       // zusammengesetzte Teile als AudioBuffer (Tempo 100 %)
let arrSchluessel = '';
const hatTeile = () => E.teile.length > 0;
const teilSchluessel = () => JSON.stringify([E.teile.map((t) => [t.s || 0, t.q, t.z, t.g || 0, t.f || 1]), E.uebergang]);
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
  if (k !== arrSchluessel) { arr = Ton.zusammensetzen(ton.ctx, quellen.map((q) => q.buf), E.teile, E.uebergang); arrSchluessel = k; }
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
  { id: 'bremse', name: 'Schluss mit Bremse', e: { einblenden: 0, ausblenden: 0, effektAnfang: 'kein', effektEnde: 'bremse' } },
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
  const p = ks.gestreckt(hatTeile() ? quellen.map((q) => q.pfad) : pfad, t, hatTeile() ? E.teile.map(({ s, q, z, g }) => ({ s: s || 0, q, z, g: g || 0 })) : null, E.uebergang).then((u8) => {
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

function xVon(t, w) { return (t / sicht().dauer) * w; }
function tVon(x, w) { return Math.max(0, Math.min(sicht().dauer, (x / w) * sicht().dauer)); }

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
  if (!welle || welle.length !== n) welle = Ton.wellenform(sicht().buf, n);
  const haupt = hauptAnsicht();
  const kq = kopfQuelle();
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
    else f = haupt && x < xk ? '#7fb0ff' : '#4f8cff';
    g.fillStyle = f;
    g.fillRect(x + 0.5, mitte - a, balken - 1.2, a * 2);
  }
  rasterZeichnen(w, h);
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
    const namen = { echo: 'Echo', hall: 'Hall', radio: 'Radio', dumpf: 'Dumpf', anlaufen: 'Anlaufen', bremse: 'Bremse' };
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

// Takt-Raster: Schläge fein, Taktanfänge (Eins) deutlich mit Taktnummer
function rasterZeichnen(w, h) {
  const r = rasterAn() ? liedRaster(aktiv) : null;
  if (!r) return;
  const d = sicht().dauer;
  const pxSchlag = (r.P / d) * w;
  g.font = '10px Segoe UI';
  let nr = 1;
  const erste = r.takt0 - Math.floor(r.takt0 / (4 * r.P)) * 4 * r.P;
  for (let t = erste, k = 0; t < d; t += r.P, k++) {
    const x = (t / d) * w;
    const eins = Math.abs(((t - r.takt0) / (4 * r.P)) - Math.round((t - r.takt0) / (4 * r.P))) < 0.01;
    if (eins) {
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(x - 0.5, 0, 1, h);
      if (pxSchlag * 4 > 26) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillText(String(nr), x + 3, 11); }
      nr++;
    } else if (pxSchlag > 6) {
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(x - 0.5, 0, 1, h);
    }
  }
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

function zeitachse() {
  const box = $('zeitachse');
  box.innerHTML = '';
  if (!orig) return;
  const d = sicht().dauer;
  const schritte = [5, 10, 15, 30, 60, 120, 300, 600];
  const s = schritte.find((x) => x >= d / 8) || 600;
  for (let t = 0; t < d - s * 0.4; t += s) {
    const sp = document.createElement('span');
    sp.style.left = `${(t / d) * 100}%`;
    sp.textContent = zeit(t, false);
    box.append(sp);
  }
  const ende = document.createElement('span');
  ende.style.left = '100%';
  ende.textContent = zeit(d, false);
  box.append(ende);
}

// ---------- Teile-Leiste ----------
const sv = $('streifen');
const sg = sv.getContext('2d');
let streifenZug = null;
const miniCache = new Map();
const ABLAGE = 150;

function streifenLayout(w) {
  const teile = hatTeile() ? E.teile : (orig ? [{ s: 0, q: E.start, z: E.ende, nr: 0, ganz: true }] : []);
  const frei = w - ABLAGE - 8;
  const luecke = 10;
  const summe = teile.reduce((s, t) => s + Ton.teilLaenge(t), 0) || 1;
  let breiten = teile.map((t) => Math.max(60, (Ton.teilLaenge(t) / summe) * (frei - luecke * teile.length)));
  const gesamt = breiten.reduce((s, b) => s + b, 0) + luecke * teile.length;
  if (gesamt > frei) { const f = (frei - luecke * teile.length) / breiten.reduce((s, b) => s + b, 0); breiten = breiten.map((b) => b * f); }
  let x = 4;
  const r = teile.map((t, i) => { const o = { t, i, x, b: breiten[i] }; x += breiten[i] + luecke; return o; });
  return { r, ablage: { x: Math.max(x, w - ABLAGE - 4), b: ABLAGE } };
}

function streifenZeichnen() {
  const dpr = window.devicePixelRatio || 1;
  const w = sv.clientWidth, h = sv.clientHeight;
  if (sv.width !== Math.round(w * dpr) || sv.height !== Math.round(h * dpr)) { sv.width = Math.round(w * dpr); sv.height = Math.round(h * dpr); }
  sg.setTransform(dpr, 0, 0, dpr, 0, 0);
  sg.clearRect(0, 0, w, h);
  const { r, ablage } = streifenLayout(w);
  const mehrere = quellen.length > 1;
  r.forEach(({ t, i, x, b }) => {
    if (streifenZug && streifenZug.bewegt && streifenZug.i === i) return;
    teilZeichnen(t, x, b, h, i === wahl && hatTeile(), mehrere);
  });
  // Übergangszeichen zwischen den Teilen
  if (hatTeile()) {
    sg.strokeStyle = '#9b8cff'; sg.lineWidth = 1.5;
    for (let k = 1; k < r.length; k++) {
      const x = r[k].x - 5;
      sg.beginPath(); sg.moveTo(x - 5, h - 10); sg.lineTo(x + 5, 10); sg.moveTo(x - 5, 10); sg.lineTo(x + 5, h - 10); sg.stroke();
    }
  }
  // Ablage
  sg.setLineDash([6, 4]); sg.strokeStyle = '#465066'; sg.lineWidth = 1;
  sg.beginPath(); sg.roundRect(ablage.x + 0.5, 6.5, ablage.b - 1, h - 13, 8); sg.stroke(); sg.setLineDash([]);
  sg.fillStyle = '#9aa1b2'; sg.font = '12px Segoe UI'; sg.textAlign = 'center';
  sg.fillText(E.marken.length ? 'Markierung mit ＋' : 'Markieren und', ablage.x + ablage.b / 2, h / 2 - 3);
  sg.fillText(E.marken.length ? 'hier anfügen' : '＋ drücken', ablage.x + ablage.b / 2, h / 2 + 13);
  sg.textAlign = 'left';
  // Gezogener Teil und Einfügestelle
  if (streifenZug && streifenZug.bewegt) {
    const zi = einfuegeStelle(streifenZug.x, r);
    const xs = zi < r.length ? r[zi].x - 5 : (r.length ? r[r.length - 1].x + r[r.length - 1].b + 5 : 4);
    sg.fillStyle = '#ffffff'; sg.fillRect(xs - 1.5, 2, 3, h - 4);
    const o = r[streifenZug.i];
    sg.globalAlpha = 0.85;
    teilZeichnen(o.t, streifenZug.x - streifenZug.dx, o.b, h, true, mehrere);
    sg.globalAlpha = 1;
  }
  // Abspielkopf im Ergebnis
  if (orig && r.length) {
    const gesamt = rohLaenge();
    const a = hatTeile() ? kopfA : kopf - E.start;
    const an = hatTeile() ? teilAnfaenge() : [0];
    let k = 0;
    for (let i = an.length - 1; i >= 0; i--) if (a >= an[i]) { k = i; break; }
    const t = r[k].t;
    const anteil = Math.max(0, Math.min(1, (a - an[k]) / Ton.teilLaenge(t)));
    if (gesamt > 0) { sg.fillStyle = '#ffffff'; sg.fillRect(r[k].x + 6 + anteil * (r[k].b - 6) - 1, 4, 2, h - 8); }
  }
}

function teilZeichnen(t, x, b, h, gewaehlt, mehrere) {
  const c = t.ganz ? '#4f8cff' : farbe(t.nr);
  sg.fillStyle = c; sg.globalAlpha *= 0.18;
  sg.beginPath(); sg.roundRect(x + 0.5, 6.5, b - 1, h - 13, 8); sg.fill();
  sg.globalAlpha = sg.globalAlpha / 0.18;
  sg.strokeStyle = gewaehlt ? '#ffffff' : c; sg.lineWidth = gewaehlt ? 2.5 : 1.5;
  sg.beginPath(); sg.roundRect(x + 0.5, 6.5, b - 1, h - 13, 8); sg.stroke();
  // kleine Wellenform
  const q = quellen[t.s || 0];
  if (q) {
    const n = Math.max(1, Math.floor((b - 16) / 3));
    const key = `${t.s || 0}|${t.q}|${t.z}|${n}`;
    let sp = miniCache.get(key);
    if (!sp) { sp = Ton.spitzen(q.buf, t.q, t.z, n); miniCache.set(key, sp); if (miniCache.size > 200) miniCache.delete(miniCache.keys().next().value); }
    sg.fillStyle = c;
    const mitte = h / 2 + 8, hoch = (h - 40) / 2;
    for (let k = 0; k < n; k++) { const a = Math.max(1, sp[k] * hoch); sg.fillRect(x + 8 + k * 3, mitte - a, 2, a * 2); }
  }
  // Beschriftung
  const text = t.ganz ? 'Ganzes Lied' : `${mehrere ? BUCHST[t.s || 0] + ' · ' : ''}${t.nr}`;
  sg.font = 'bold 12px Segoe UI';
  const tw = sg.measureText(text).width + 12;
  if (b > tw + 10) {
    sg.fillStyle = c; sg.beginPath(); sg.roundRect(x + 7, 11, tw, 18, 5); sg.fill();
    sg.fillStyle = '#14161b'; sg.fillText(text, x + 13, 24);
    sg.font = '11px Segoe UI'; sg.fillStyle = '#e8eaf0';
    const dauer = zeit(Ton.teilLaenge(t)) + (Math.abs((t.f || 1) - 1) > 0.0005 ? `  ♩ ${Math.round(t.f * 100)} %` : '');
    if (b > tw + sg.measureText(dauer).width + 24) sg.fillText(dauer, x + tw + 13, 24);
  }
}

function einfuegeStelle(x, r) {
  for (let k = 0; k < r.length; k++) if (x < r[k].x + r[k].b / 2) return k;
  return r.length;
}
function streifenTreffer(x) {
  const { r } = streifenLayout(sv.clientWidth);
  return r.find((o) => x >= o.x && x <= o.x + o.b);
}
sv.addEventListener('pointerdown', (ev) => {
  if (!orig || !hatTeile()) return;
  const o = streifenTreffer(ev.offsetX);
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
    const o = hatTeile() && streifenTreffer(ev.offsetX);
    sv.style.cursor = o ? (randVon(o, ev.offsetX) ? 'ew-resize' : 'grab') : 'default';
    return;
  }
  if (streifenZug.rand) { randSetzen(streifenZug.i, streifenZug.rand, streifenZug.w0 + (ev.offsetX - streifenZug.x0) * streifenZug.proSek); alles(); return; }
  streifenZug.x = ev.offsetX;
  if (Math.abs(ev.offsetX - streifenZug.x0) > 5) streifenZug.bewegt = true;
  sv.style.cursor = 'grabbing';
  streifenZeichnen();
});
sv.addEventListener('pointerup', () => {
  const z = streifenZug;
  streifenZug = null;
  if (!z) return;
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
  const o = streifenTreffer(ev.offsetX);
  if (!o) return;
  kopfA = teilAnfaenge()[o.i];
  spielen(kopfA / E.tempo);
});

// ---------- Teile bearbeiten ----------
const randVon = (o, x) => (x - o.x < 9 ? 'q' : o.x + o.b - x < 9 ? 'z' : null);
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
  const r = liedRaster(s);
  let g0 = r ? Ton.aufRaster(r, t, art) : t;
  // Rasterlinie hinter dem Liedende: die vorherige nehmen
  if (r && g0 > buf.duration - 0.05) g0 -= (art === 'takt' ? 4 : 1) * r.P;
  const x = r ? Ton.einsatz(buf, g0, 0.06) : Ton.einsatz(buf, t);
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
    for (const t of teile) { t.g = Math.round(Math.max(-12, Math.min(12, laut(t) - z0)) * 10) / 10; r.laut = Math.max(r.laut, Math.abs(t.g)); }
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
if (!localStorage.getItem('anleitungGesehen') && !ks.testModus) {
  localStorage.setItem('anleitungGesehen', 'ja');
  setTimeout(() => meldung('Neu: Erklärvideo – oben auf «❓ Anleitung» klicken', 7000), 1200);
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
  $('uebergang').value = String(E.uebergang);
  for (const [box, wert] of [['fxAnfang', E.effektAnfang], ['fxEnde', E.effektEnde]])
    for (const b of $(box).children) b.classList.toggle('on', b.dataset.fx === wert);
  for (const id of ['speichern', 'play', 'zumAnfang', 'zumEnde', 'anfangHoeren', 'endeHoeren', 'stille', 'refrain', 'teilen'])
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
    zuletzt = await ks.speichern(datei.pfad, ziel, { ...E, quellen: quellen.map((q) => q.pfad) }, format);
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
});
$('updateJetzt').addEventListener('click', () => ks.updateJetzt());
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
window.__ks = { get E() { return E; }, alles, waehlen, liedBpm, liedRaster, rohLaenge, weiteresLied, get quellen() { return quellen; }, get kopfA() { return kopfA; }, laden, spielen, pause, schneiden, speichernNach: (ziel, format) => ks.speichern(datei.pfad, ziel, { ...E, quellen: quellen.map((q) => q.pfad) }, format), ton, get datei() { return datei; }, gestreckt, tempoVorbereiten };
