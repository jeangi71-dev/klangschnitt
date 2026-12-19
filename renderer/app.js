'use strict';
const $ = (id) => document.getElementById(id);
const ton = new Ton.Spieler();

const STANDARD = { start: 0, ende: 0, lautDb: 0, tempo: 1, einblenden: 0, ausblenden: 0, effektAnfang: 'kein', effektEnde: 'kein', angleichen: false };
let E = { ...STANDARD };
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
  { id: 'klingelton', name: 'Klingelton 30 s', e: { einblenden: 1, ausblenden: 3, effektAnfang: 'kein', effektEnde: 'kein', angleichen: true }, schnitt: 'refrain' },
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
const dauerNeu = () => (E.ende - E.start) / E.tempo;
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
  if (alt.tempo !== E.tempo) tempoVorbereiten();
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
    verlauf.length = 0;
    $('rueck').disabled = true;
    const tempoAlt = E.tempo;
    E = { ...E, start: 0, ende: buf.duration };
    E.tempo = tempoAlt;
    kopf = 0;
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
function tempoVorbereiten() {
  if (!datei || E.tempo === 1 || gestreckt.has(E.tempo)) return Promise.resolve();
  const t = E.tempo;
  const pfad = datei.pfad;
  if (rechnet && rechnet.t === t) return rechnet.p;
  const p = ks.gestreckt(pfad, t).then((u8) => {
    if (!datei || datei.pfad !== pfad) return;
    if (gestreckt.size > 3) gestreckt.delete(gestreckt.keys().next().value);
    gestreckt.set(t, Ton.zuPuffer(ton.ctx, u8));
  }).finally(() => { if (rechnet && rechnet.t === t) rechnet = null; zeigeRechnen(); });
  rechnet = { t, p };
  zeigeRechnen();
  return p;
}
function zeigeRechnen() {
  const an = !!rechnet && rechnet.t === E.tempo;
  $('laedt').hidden = !an;
  if (an) $('laedtText').textContent = `Tempo ${Math.round(E.tempo * 100)} % wird in Studioqualität berechnet …`;
}

// ---------- Abspielen ----------
async function spielen(abX) {
  if (!orig) return;
  if (E.tempo !== 1 && !gestreckt.has(E.tempo)) {
    await tempoVorbereiten();
    if (!gestreckt.has(E.tempo)) return;
  }
  const puffer = E.tempo === 1 ? orig : gestreckt.get(E.tempo);
  if (abX === undefined) abX = Math.max(0, (kopf - E.start) / E.tempo);
  if (abX >= dauerNeu() - 0.05) abX = 0;
  ton.spielen(puffer, { ...E }, abX, E.angleichen ? normDb : 0);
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

// ---------- Wellenform ----------
const cv = $('welle');
const g = cv.getContext('2d');
let ziehen = null;

function xVon(t, w) { return (t / datei.dauer) * w; }
function tVon(x, w) { return Math.max(0, Math.min(datei.dauer, (x / w) * datei.dauer)); }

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
  if (!orig) return;
  const balken = 4;
  const n = Math.floor(w / balken);
  if (!welle || welle.length !== n) welle = Ton.wellenform(orig, n);
  const x1 = xVon(E.start, w), x2 = xVon(E.ende, w), xk = xVon(kopf, w);
  const lA = E.effektAnfang !== 'kein' ? Math.min(Ton.effektLaenge(E.einblenden), dauerNeu()) * E.tempo : 0;
  const lE = E.effektEnde !== 'kein' ? Math.min(Ton.effektLaenge(E.ausblenden), dauerNeu()) * E.tempo : 0;
  const mitte = h / 2;
  for (let i = 0; i < n; i++) {
    const x = i * balken;
    const a = Math.max(1, welle[i] * (h / 2 - 10));
    let farbe;
    if (x + balken < x1 || x > x2) farbe = '#3a3f4c';
    else if ((lA && x < xVon(E.start + lA, w)) || (lE && x > xVon(E.ende - lE, w))) farbe = '#9b8cff';
    else farbe = x < xk ? '#7fb0ff' : '#4f8cff';
    g.fillStyle = farbe;
    g.fillRect(x + 0.5, mitte - a, balken - 1.2, a * 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, 0, x1, h);
  g.fillRect(x2, 0, w - x2, h);
  // Blenden als gestrichelte Linien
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
  // Effekt-Namen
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
  // Abspielkopf
  g.fillStyle = '#ffffff';
  g.fillRect(xk - 1, 0, 2, h);
  // Griffe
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

cv.addEventListener('pointerdown', (ev) => {
  if (!orig) return;
  const w = cv.clientWidth;
  const x = ev.offsetX;
  const d1 = Math.abs(x - xVon(E.start, w));
  const d2 = Math.abs(x - xVon(E.ende, w));
  cv.setPointerCapture(ev.pointerId);
  if (Math.min(d1, d2) < 12) {
    merken();
    ziehen = d1 <= d2 ? 'start' : 'ende';
    pause();
  } else {
    ziehen = 'kopf';
    kopf = Math.max(E.start, Math.min(E.ende, tVon(x, w)));
    if (ton.laeuft) spielen();
    alles();
  }
});
cv.addEventListener('pointermove', (ev) => {
  if (!orig) return;
  const w = cv.clientWidth;
  const t = tVon(ev.offsetX, w);
  if (!ziehen) {
    const nah = Math.min(Math.abs(ev.offsetX - xVon(E.start, w)), Math.abs(ev.offsetX - xVon(E.ende, w))) < 12;
    cv.style.cursor = nah ? 'ew-resize' : 'pointer';
    return;
  }
  if (ziehen === 'start') { E.start = Math.min(t, E.ende - 0.5); kopf = E.start; }
  else if (ziehen === 'ende') { E.ende = Math.max(t, E.start + 0.5); kopf = Math.max(E.start, E.ende - 3); }
  else kopf = Math.max(E.start, Math.min(E.ende, t));
  alles();
});
cv.addEventListener('pointerup', () => {
  if (ziehen === 'kopf' && ton.laeuft) spielen();
  ziehen = null;
});

function zeitachse() {
  const box = $('zeitachse');
  box.innerHTML = '';
  if (!datei) return;
  const d = datei.dauer;
  const schritte = [5, 10, 15, 30, 60, 120, 300, 600];
  const ziel = d / 8;
  const s = schritte.find((x) => x >= ziel) || 600;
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

// ---------- Anzeige ----------
function regler(id, wert, text) {
  const r = $(id);
  r.value = wert;
  r.style.setProperty('--p', `${((wert - r.min) / (r.max - r.min)) * 100}%`);
  if (text !== undefined) $(id + 'Wert').textContent = text;
}
function alles() {
  const hat = !!orig;
  $('anfangZeit').textContent = zeit(E.start);
  $('endeZeit').textContent = zeit(E.ende);
  $('neueLaenge').textContent = hat ? zeit(dauerNeu(), false) : '0:00';
  $('gesamt').textContent = hat ? zeit(dauerNeu(), false) : '0:00';
  regler('laut', E.lautDb, `${E.lautDb > 0 ? '+' : ''}${String(E.lautDb).replace('.', ',')} dB`);
  regler('tempo', Math.round(E.tempo * 100), `${Math.round(E.tempo * 100)} %`);
  regler('ein', E.einblenden, `${E.einblenden.toFixed(1).replace('.', ',')} s`);
  regler('aus', E.ausblenden, `${E.ausblenden.toFixed(1).replace('.', ',')} s`);
  $('angleichen').checked = E.angleichen;
  for (const [box, wert] of [['fxAnfang', E.effektAnfang], ['fxEnde', E.effektEnde]])
    for (const b of $(box).children) b.classList.toggle('on', b.dataset.fx === wert);
  for (const id of ['speichern', 'play', 'zumAnfang', 'zumEnde', 'anfangHoeren', 'endeHoeren', 'anfangHier', 'endeHier', 'stille', 'refrain'])
    $(id).disabled = !hat;
  if (hat) normDb = Ton.angleichDb(orig, E.start, E.ende);
  zeitachse();
  zeichnen();
  zeitAnzeige();
}
function zeitAnzeige() {
  $('zeit').textContent = zeit(orig ? (kopf - E.start) / E.tempo : 0);
}

function schleife() {
  const x = ton.position();
  if (x !== null && !ziehen) {
    kopf = E.start + x * E.tempo;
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
$('angleichen').addEventListener('change', () => { merken(); setzen('angleichen', $('angleichen').checked); });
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
  if (!orig) return;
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
  if (seite === 'anfang') { kopf = E.start; spielen(0); }
  else {
    const vor = Math.max(6, Ton.effektLaenge(E.ausblenden) + 3);
    const x = Math.max(0, D - vor);
    kopf = E.start + x * E.tempo;
    spielen(x);
  }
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
  kopf = E.start;
  if (!still) { alles(); neuStarten(); }
}

$('play').addEventListener('click', () => (ton.laeuft ? pause() : spielen()));
$('zumAnfang').addEventListener('click', () => { kopf = E.start; alles(); neuStarten(); });
$('zumEnde').addEventListener('click', () => vorhoeren('ende'));
$('anfangHoeren').addEventListener('click', () => vorhoeren('anfang'));
$('endeHoeren').addEventListener('click', () => vorhoeren('ende'));
$('anfangHier').addEventListener('click', () => { if (kopf < E.ende - 0.5) { merken(); E.start = kopf; alles(); } });
$('endeHier').addEventListener('click', () => { if (kopf > E.start + 0.5) { merken(); E.ende = kopf; pause(); alles(); } });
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
  if (ev.code === 'Space') { ev.preventDefault(); ton.laeuft ? pause() : spielen(); }
  else if (ev.key === 'a' || ev.key === 'A') $('anfangHier').click();
  else if (ev.key === 'e' || ev.key === 'E') $('endeHier').click();
  else if (ev.target.type !== 'range' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
    kopf = Math.max(E.start, Math.min(E.ende, kopf + (ev.key === 'ArrowLeft' ? -5 : 5)));
    alles();
    neuStarten();
  }
});

// Ziehen und Ablegen
let dropZaehler = 0;
window.addEventListener('dragenter', (ev) => { ev.preventDefault(); dropZaehler++; $('drop').hidden = false; });
window.addEventListener('dragleave', () => { if (--dropZaehler <= 0) { dropZaehler = 0; $('drop').hidden = true; } });
window.addEventListener('dragover', (ev) => ev.preventDefault());
window.addEventListener('drop', (ev) => {
  ev.preventDefault();
  dropZaehler = 0;
  $('drop').hidden = true;
  const pfade = [...ev.dataTransfer.files].map((f) => ks.pfadVon(f)).filter(Boolean);
  if (pfade.length === 1) laden(pfade[0]);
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
  Object.assign(E, { lautDb: 0, tempo: 1, angleichen: false, einblenden: 0, ausblenden: 0, effektAnfang: 'kein', effektEnde: 'kein' }, v.e);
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
  const { lautDb, tempo, einblenden, ausblenden, effektAnfang, effektEnde, angleichen } = E;
  const alt = vorlagen.find((v) => v.name.toLowerCase() === name.toLowerCase());
  const v = { id: alt ? alt.id : 'v' + Date.now(), name, e: { lautDb, tempo, einblenden, ausblenden, effektAnfang, effektEnde, angleichen } };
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
    zuletzt = await ks.speichern(datei.pfad, ziel, { ...E }, format);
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
      await ks.speichern(s.pfad, ziel, { ...E, start, ende }, format);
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
  if (einst.format) $('format').value = einst.format;
  $('version').textContent = 'Version ' + (await ks.version());
  alles();
  requestAnimationFrame(schleife);
})();

// Für automatische Prüfungen
window.__ks = { get E() { return E; }, laden, spielen, pause, schneiden, speichernNach: (ziel, format) => ks.speichern(datei.pfad, ziel, { ...E }, format), ton, get datei() { return datei; }, gestreckt, tempoVorbereiten };
