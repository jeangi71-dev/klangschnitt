// Prüft jede Effekt- und Formatkombination mit echtem ffmpeg: läuft durch, Länge stimmt, kein Übersteuern.
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ffmpegArgs, baueFilter, FORMATE } = require('../filter');
const FF = require('ffmpeg-static');

const out = path.join(__dirname, '..', 'test-out');
fs.mkdirSync(out, { recursive: true });
const quelle = path.join(out, 'testlied.mp3');
// 2 s Stille, 40 s Akkord mit Rhythmus, 3 s Stille
execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
  'aevalsrc=(0.3*sin(2*PI*220*t)+0.2*sin(2*PI*277*t)+0.2*sin(2*PI*330*t))*(0.6+0.4*sin(2*PI*2*t))*between(t\\,2\\,42):s=44100:d=45',
  '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', quelle]);

function messen(datei) {
  const r = spawnSync(FF, ['-hide_banner', '-i', datei, '-af', 'astats=measure_overall=Peak_level:measure_perchannel=none', '-f', 'null', '-'], { encoding: 'utf8' });
  const d = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(r.stderr);
  const t = [...r.stderr.matchAll(/time=(\d+):(\d+):(\d+\.\d+)/g)].pop();
  const p = /Peak level dB: (-?[\d.]+|-inf)/.exec(r.stderr);
  const sek = t ? +t[1] * 3600 + +t[2] * 60 + +t[3] : d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  return { dauer: sek, spitze: p ? parseFloat(p[1]) : NaN };
}

const basis = { start: 2, ende: 42, lautDb: 0, tempo: 1, einblenden: 2, ausblenden: 4, effektAnfang: 'kein', effektEnde: 'kein', angleichen: false };
const faelle = [];
for (const fa of ['kein', 'echo', 'hall', 'radio', 'dumpf', 'filter', 'anlaufen'])
  faelle.push({ name: `Anfang ${fa}`, e: { ...basis, effektAnfang: fa } });
for (const fe of ['echo', 'hall', 'radio', 'dumpf', 'filter', 'bremse'])
  faelle.push({ name: `Ende ${fe}`, e: { ...basis, effektEnde: fe } });
faelle.push({ name: 'Tempo 80 %', e: { ...basis, tempo: 0.8 } });
faelle.push({ name: 'Tempo 125 % + Lautheit + 6 dB', e: { ...basis, tempo: 1.25, angleichen: true, lautDb: 6 } });
faelle.push({ name: 'Alles zusammen', e: { ...basis, tempo: 1.1, effektAnfang: 'anlaufen', effektEnde: 'bremse', angleichen: true } });
faelle.push({ name: 'Sehr kurz mit Effekten', e: { ...basis, start: 10, ende: 13, effektAnfang: 'echo', effektEnde: 'hall' } });

let fehler = 0;
for (const f of faelle) {
  const ziel = path.join(out, f.name.replace(/[^\w]+/g, '_') + '.mp3');
  const { args, dauer } = ffmpegArgs(quelle, ziel, f.e, 'mp3');
  const r = spawnSync(FF, ['-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (r.status !== 0) { console.log('✗', f.name, r.stderr.slice(-400)); fehler++; continue; }
  const m = messen(ziel);
  const ok = Math.abs(m.dauer - dauer) < 0.6 && m.spitze <= -0.8; // Spitzenbegrenzung −1 dBTP
  if (!ok) fehler++;
  console.log(ok ? '✓' : '✗', f.name.padEnd(32), `Länge ${m.dauer.toFixed(2)} s (erwartet ${dauer.toFixed(2)}), Spitze ${m.spitze} dB`);
}
for (const fmt of ['m4a', 'flac', 'wav', 'wav24', 'ogg']) {
  const ziel = path.join(out, 'format-' + fmt + '.' + FORMATE[fmt].ext);
  const { args } = ffmpegArgs(quelle, ziel, basis, fmt);
  const r = spawnSync(FF, ['-loglevel', 'error', ...args], { encoding: 'utf8' });
  const ok = r.status === 0 && fs.statSync(ziel).size > 10000;
  if (!ok) fehler++;
  console.log(ok ? '✓' : '✗', ('Format ' + fmt).padEnd(32), ok ? '' : r.stderr.slice(-300));
}
if (!baueFilter(basis).graph.includes('[aus]')) fehler++;

// Teile aus zwei Liedern, neu zusammengesetzt (Lied B: anderer Ton, 30 s)
const liedB = path.join(out, 'testlied-b.mp3');
execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
  'aevalsrc=0.4*sin(2*PI*523*t)*(0.5+0.5*sin(2*PI*4*t)):s=44100:d=30', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', liedB]);
const { uebergangDauer, messwerte, teilPlan } = require('../filter');
const teilFaelle = [
  { name: 'Teile ein Lied, umgestellt', teile: [{ s: 0, q: 20, z: 30 }, { s: 0, q: 5, z: 12 }, { s: 0, q: 20, z: 30 }], quellen: [quelle], ueb: 0.5 },
  { name: 'Teile zwei Lieder', teile: [{ s: 0, q: 2, z: 15 }, { s: 1, q: 5, z: 12 }, { s: 0, q: 15, z: 42 }], quellen: [quelle, liedB], ueb: 1 },
  { name: 'Teile mit Lautstärke je Teil', teile: [{ s: 0, q: 5, z: 15, g: -4 }, { s: 1, q: 3, z: 10, g: 6.5 }], quellen: [quelle, liedB], ueb: 0.5 },
  { name: 'Teile mit eigenem Tempo je Teil', teile: [{ s: 0, q: 5, z: 15 }, { s: 1, q: 3, z: 15, f: 1.2 }, { s: 0, q: 20, z: 30 }], quellen: [quelle, liedB], ueb: 0.5 },
  { name: 'Teile zwei Lieder hart + Tempo', teile: [{ s: 1, q: 0, z: 4 }, { s: 0, q: 10, z: 20 }], quellen: [quelle, liedB], ueb: 0.01, tempo: 1.2 },
];
for (const f of teilFaelle) {
  const ziel = path.join(out, f.name.replace(/[^\w]+/g, '_') + '.mp3');
  const e = { ...basis, teile: f.teile, uebergang: f.ueb, tempo: f.tempo || 1 };
  const { args, dauer } = ffmpegArgs(f.quellen, ziel, e, 'mp3');
  const r = spawnSync(FF, ['-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (r.status !== 0) { console.log('✗', f.name, r.stderr.slice(-400)); fehler++; continue; }
  const roh = teilPlan(f.teile, f.ueb).laenge;
  const m = messen(ziel);
  const ok = Math.abs(m.dauer - dauer) < 0.6 && Math.abs(dauer - roh / (f.tempo || 1)) < 0.01;
  if (!ok) fehler++;
  console.log(ok ? '✓' : '✗', f.name.padEnd(32), `Länge ${m.dauer.toFixed(2)} s (erwartet ${dauer.toFixed(2)})`);
}

// Lieder mit deutlichem Takt für den Bedienungstest (120 und 100 Schläge pro Minute, B mit Stille am Ende)
for (const [name, takt, dauer, vers] of [['takt-120.mp3', 0.5, 40, 0], ['takt-100.mp3', 0.6, 30, 0.25]]) {
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
    `aevalsrc=0.7*sin(2*PI*55*t)*exp(-25*mod(t+${vers}\\,${takt}))*(0.45+0.55*eq(mod(floor((t+${vers})/${takt})\\,4)\\,0))+0.15*sin(2*PI*330*t)*lt(t\\,${dauer - 3}):s=44100:d=${dauer}`, '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', path.join(out, name)]);
}

// Normalisieren in zwei Durchgängen (wie beim Speichern im Programm)
function lufs(datei) {
  const r = spawnSync(FF, ['-hide_banner', '-i', datei, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
  return messwerte(r.stderr, '-14');
}
for (const norm of ['-14', '-23', 'spitze']) {
  const e = { ...basis, normalisieren: norm, lautDb: 0 };
  const mg = baueFilter({ ...e, nurMessen: true });
  const r1 = spawnSync(FF, ['-hide_banner', '-i', quelle, '-filter_complex', mg.graph, '-map', '[aus]', '-f', 'null', '-'], { encoding: 'utf8' });
  const ziel = path.join(out, `norm_${norm}.wav`);
  const { args } = ffmpegArgs(quelle, ziel, { ...e, messung: messwerte(r1.stderr, norm) }, 'wav');
  const r2 = spawnSync(FF, ['-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (r2.status !== 0) { console.log('✗ Normalisieren', norm, r2.stderr.slice(-300)); fehler++; continue; }
  let ok, text;
  if (norm === 'spitze') { const sp = messen(ziel).spitze; ok = Math.abs(sp - -1) < 0.3; text = `Spitze ${sp.toFixed(2)} dB (soll −1)`; }
  else { const I = lufs(ziel).I; ok = Math.abs(I - Number(norm)) < 1; text = `Lautheit ${I} LUFS (soll ${norm})`; }
  if (!ok) fehler++;
  console.log(ok ? '✓' : '✗', ('Normalisieren ' + norm).padEnd(32), text);
}
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
process.exit(fehler ? 1 : 0);
