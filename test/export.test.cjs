// Prüft jede Effekt- und Formatkombination mit echtem ffmpeg: läuft durch, Länge stimmt, kein Übersteuern.
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ffmpegArgs, baueFilter } = require('../filter');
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
for (const fa of ['kein', 'echo', 'hall', 'radio', 'dumpf', 'anlaufen'])
  faelle.push({ name: `Anfang ${fa}`, e: { ...basis, effektAnfang: fa } });
for (const fe of ['echo', 'hall', 'radio', 'dumpf', 'bremse'])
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
  const ok = Math.abs(m.dauer - dauer) < 0.6 && m.spitze <= 0.1;
  if (!ok) fehler++;
  console.log(ok ? '✓' : '✗', f.name.padEnd(32), `Länge ${m.dauer.toFixed(2)} s (erwartet ${dauer.toFixed(2)}), Spitze ${m.spitze} dB`);
}
for (const fmt of ['m4a', 'flac', 'wav', 'ogg']) {
  const ziel = path.join(out, 'format.' + fmt);
  const { args } = ffmpegArgs(quelle, ziel, basis, fmt);
  const r = spawnSync(FF, ['-loglevel', 'error', ...args], { encoding: 'utf8' });
  const ok = r.status === 0 && fs.statSync(ziel).size > 10000;
  if (!ok) fehler++;
  console.log(ok ? '✓' : '✗', ('Format ' + fmt).padEnd(32), ok ? '' : r.stderr.slice(-300));
}
// Stille vorne/hinten wird erkannt? (über baueFilter nicht prüfbar – nur Graph-Gültigkeit)
if (!baueFilter(basis).graph.includes('[aus]')) fehler++;
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
process.exit(fehler ? 1 : 0);
