// Fügt die Filmaufnahme zusammen: Bilder (mit Zeitstempeln) → 30 Bilder/s, Programmton, Katjas Stimme.
// node test/video-werkzeug/film-schneiden.cjs <filmordner> <ziel.mp4>
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const FF = require('ffmpeg-static');

const [ordner, ziel] = process.argv.slice(2);
const bilder = JSON.parse(fs.readFileSync(path.join(ordner, 'bilder', 'bilder.json'), 'utf8'));
const zeiten = JSON.parse(fs.readFileSync(path.join(ordner, 'zeiten.json'), 'utf8'));
const t0 = bilder[0][0];
const ende = zeiten.ende || bilder[bilder.length - 1][0] + 2000;

// Bilderliste mit Dauer je Bild
const zeilen = ['ffconcat version 1.0'];
for (let i = 0; i < bilder.length; i++) {
  const d = i + 1 < bilder.length ? (bilder[i + 1][0] - bilder[i][0]) / 1000 : (ende - bilder[i][0]) / 1000;
  zeilen.push(`file '${bilder[i][1]}'`, `duration ${Math.max(0.001, d).toFixed(3)}`);
}
zeilen.push(`file '${bilder[bilder.length - 1][1]}'`);
fs.writeFileSync(path.join(ordner, 'bilder', 'liste.txt'), zeilen.join('\n'));

// Ton: Programmton ab seinem Start, Stimme an ihren Stellen; Musik leiser, während Katja spricht
const ms = (t) => Math.max(0, Math.round(t - t0));
const ein = ['-f', 'concat', '-safe', '0', '-i', path.join(ordner, 'bilder', 'liste.txt'), '-i', path.join(ordner, 'programmton.webm')];
const filter = [`[1:a]aresample=48000,adelay=${ms(zeiten.tonStart)}:all=1,volume=0.9[prog]`];
const stimmen = [];
zeiten.marken.forEach(([id, t], i) => {
  ein.push('-i', path.join(ordner, 'stimme', id + '.mp3'));
  filter.push(`[${i + 2}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms(t)}:all=1,volume=1.6[v${i}]`);
  stimmen.push(`[v${i}]`);
});
filter.push(`${stimmen.join('')}amix=inputs=${stimmen.length}:normalize=0,asplit=2[stimme][steuer]`);
// Musik am Schluss langsam ausblenden (Wunsch 20.12.2026: «endet abrupt»): ab dem Schlusstext bis zum Ende
const schluss = zeiten.marken.find(([id]) => id === 's15');
const gesamt = (ende - t0) / 1000;
const fadeAb = schluss ? Math.max(0, (schluss[1] - t0) / 1000 - 1) : gesamt - 6;
filter.push(`[prog][steuer]sidechaincompress=threshold=0.02:ratio=8:attack=40:release=600:makeup=1,afade=t=out:st=${fadeAb.toFixed(2)}:d=${(gesamt - fadeAb).toFixed(2)}:curve=qsin[musik]`);
filter.push('[musik][stimme]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[ton]');
filter.push(`[0:v]fps=30,scale=1920:1080:flags=lanczos,fade=t=out:st=${(gesamt - 1.2).toFixed(2)}:d=1.2,format=yuv420p[bild]`);
const args = ['-hide_banner', '-y', ...ein, '-filter_complex', filter.join(';'), '-map', '[bild]', '-map', '[ton]',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', ziel];
const r = spawnSync(FF, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
if (r.status !== 0) { console.error(r.stderr.slice(-3000)); process.exit(1); }
console.log('fertig', ziel, 'Bilder', bilder.length, 'Dauer', ((bilder[bilder.length - 1][0] - t0) / 1000).toFixed(1), 's');
