'use strict';
// Tonteil: Analyse (Stille, Refrain, Lautheit) und Vorschau-Spieler.
// Der Spieler bildet die ffmpeg-Kette aus filter.js nach, damit man vorher hört, was gespeichert wird.

const SR = 44100;
const NACHKLANG = { echo: 2.5, hall: 3 };
const effektLaenge = (blende) => Math.max(blende || 0, 3);

// 16-Bit-Stereo (verschachtelt) → AudioBuffer
function zuPuffer(ctx, u8) {
  const bytes = u8.byteOffset % 2 ? u8.slice() : u8;
  const s = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4) * 2);
  const n = s.length / 2;
  const buf = ctx.createBuffer(2, Math.max(1, n), SR);
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  for (let i = 0, j = 0; i < n; i++, j += 2) {
    l[i] = s[j] / 32768;
    r[i] = s[j + 1] / 32768;
  }
  return buf;
}

// Spitzenwerte je Block (für Wellenform und Analyse)
function bloecke(buf, blockSek) {
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  const b = Math.max(1, Math.round(blockSek * SR));
  const n = Math.ceil(l.length / b);
  const spitze = new Float32Array(n);
  const energie = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let m = 0, e = 0;
    const end = Math.min(l.length, (k + 1) * b);
    for (let i = k * b; i < end; i++) {
      const v = (l[i] + r[i]) * 0.5;
      const a = Math.abs(l[i]) > Math.abs(r[i]) ? Math.abs(l[i]) : Math.abs(r[i]);
      if (a > m) m = a;
      e += v * v;
    }
    spitze[k] = m;
    energie[k] = e / Math.max(1, end - k * b);
  }
  return { spitze, energie, blockSek: b / SR };
}

function wellenform(buf, breite, von = 0, bis = null) {
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  const out = new Float32Array(breite);
  // Ausschnitt in Sekunden (für das Zoomen); ohne Angabe das ganze Lied
  const s0 = Math.max(0, Math.floor(von * buf.sampleRate));
  const s1 = bis == null ? l.length : Math.min(l.length, Math.ceil(bis * buf.sampleRate));
  const proPunkt = (s1 - s0) / breite;
  for (let x = 0; x < breite; x++) {
    const a = s0 + Math.floor(x * proPunkt);
    const b = Math.min(s1, s0 + Math.floor((x + 1) * proPunkt));
    const schritt = Math.max(1, Math.floor((b - a) / 400));
    let m = 0;
    for (let i = a; i < b; i += schritt) {
      const v = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      if (v > m) m = v;
    }
    out[x] = m;
  }
  return out;
}

// Stille am Anfang und Ende finden (unter −50 dBFS)
function stilleGrenzen(buf) {
  const { spitze, blockSek } = bloecke(buf, 0.02);
  const schwelle = Math.pow(10, -50 / 20);
  let a = 0, e = spitze.length - 1;
  while (a < spitze.length && spitze[a] < schwelle) a++;
  while (e > a && spitze[e] < schwelle) e--;
  const dauer = buf.duration;
  if (a >= spitze.length) return { start: 0, ende: dauer };
  return { start: Math.max(0, a * blockSek - 0.05), ende: Math.min(dauer, (e + 1) * blockSek + 0.25) };
}

// Lautester Abschnitt der gewünschten Länge (meist der Refrain)
function refrain(buf, laenge = 30) {
  const dauer = buf.duration;
  if (dauer <= laenge + 1) return { start: 0, ende: dauer };
  const { energie, blockSek } = bloecke(buf, 0.5);
  const w = Math.round(laenge / blockSek);
  let summe = 0;
  for (let i = 0; i < w; i++) summe += energie[i];
  let best = summe, bestI = 0;
  for (let i = w; i < energie.length; i++) {
    summe += energie[i] - energie[i - w];
    if (summe > best) { best = summe; bestI = i - w + 1; }
  }
  // Etwas früher beginnen, damit der Einsatz des Refrains nicht abgeschnitten wird
  const start = Math.max(0, bestI * blockSek - 1);
  return { start, ende: Math.min(dauer, start + laenge) };
}

// Ungefähre Lautheit (LUFS-ähnlich, mit Ausblenden leiser Stellen) → Ausgleich auf −14
function angleichDb(buf, start, ende, ziel = '-14') {
  if (ziel === 'spitze') {
    let m = 1e-6;
    const a0 = Math.floor(start * SR), a1 = Math.min(buf.length, Math.ceil(ende * SR));
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = a0; i < a1; i++) { const v = Math.abs(d[i]); if (v > m) m = v; } }
    return Math.max(-12, Math.min(24, -1 - 20 * Math.log10(m)));
  }
  const { energie, blockSek } = bloecke(buf, 0.4);
  const a = Math.floor(start / blockSek);
  const e = Math.min(energie.length, Math.ceil(ende / blockSek));
  const werte = [];
  for (let i = a; i < e; i++) if (energie[i] > 1e-7) werte.push(energie[i]);
  if (!werte.length) return 0;
  let mittel = werte.reduce((s, v) => s + v, 0) / werte.length;
  const relativ = mittel * 0.1;
  const gut = werte.filter((v) => v > relativ);
  if (gut.length) mittel = gut.reduce((s, v) => s + v, 0) / gut.length;
  const lufs = 10 * Math.log10(mittel) + 3 - 0.691;
  return Math.max(-24, Math.min(12, Number(ziel) - lufs));
}

const qsin = (x) => Math.sin((Math.PI / 2) * Math.max(0, Math.min(1, x)));
// Blendkurven wie in WaveLab; gleiche Formeln wie ffmpeg afade (filter.js KURVE_FF)
const KURVEN = {
  linear: (x) => x,
  sinus: qsin,
  wurzel: (x) => Math.sqrt(x),
  sinusoid: (x) => (1 - Math.cos(Math.PI * x)) / 2,
  // wie ffmpeg «ipar» (die ffmpeg-Kurve «log» blendete kaum und endete hart, Prüfung 20.12.2026)
  log: (x) => { const v = Math.max(0, Math.min(1, x)); return 1 - (1 - v) * (1 - v); },
  exp: (x) => x * x,
  expplus: (x) => Math.exp(-11.512925464970227 * (1 - x)),
};
const kurve = (name) => { const f = KURVEN[name] || qsin; return (x) => f(Math.max(0, Math.min(1, x))); };

// Gleiche Regel wie filter.js: höchstens die Hälfte des kürzesten Teils
// Gleiche Rechnung wie filter.js (teilLaenge, uebergangDauer, teilPlan)
const teilLaenge = (t) => (t.z - t.q) / (t.f || 1);
function uebergangDauer(teile, x) {
  if (!teile || teile.length < 2) return 0;
  const kuerzest = Math.min(...teile.map(teilLaenge));
  return Math.max(0.01, Math.min(x || 0.01, kuerzest / 2));
}
// Übergang mittig auf dem Schnitt: jeder Teil um d/2 vorne und hinten verlängert
function teilPlan(teile, x) {
  const d = uebergangDauer(teile, x);
  const n = teile.length;
  const plan = teile.map((t, i) => {
    const f = t.f || 1;
    const qa = Math.max(0, t.q - (i > 0 ? (d / 2) * f : 0));
    const za = t.z + (i < n - 1 ? (d / 2) * f : 0);
    return { ...t, f, qa, za, l: (za - qa) / f };
  });
  // Anfang jedes Teils im Ergebnis = Stelle seines Schnitts q
  const an = [];
  let pos = 0;
  plan.forEach((t, i) => { an.push(pos + (t.q - t.qa) / t.f); pos += t.l - d; });
  return { d, teile: plan, an, laenge: plan.reduce((s, t) => s + t.l, 0) - (n - 1) * d };
}

// Teile in ihrer Reihenfolge aneinanderhängen, mit weichem Übergang (wie acrossfade in ffmpeg).
// Nur für Teile ohne eigenes Tempo; mit Tempo rechnet ffmpeg (Rubber Band) im Hauptprozess.
function zusammensetzen(ctx, buf, teile, x, kname) {
  const p = teilPlan(teile, x);
  const kf = kurve(kname);
  const dS = Math.round(p.d * SR);
  const laengen = p.teile.map((t) => Math.max(1, Math.round((t.za - t.qa) * SR)));
  const total = laengen.reduce((s, n) => s + n, 0) - (teile.length - 1) * dS;
  const out = ctx.createBuffer(2, Math.max(1, total), SR);
  // buf: ein Lied oder eine Liste von Liedern (Teil.s = Nummer des Lieds)
  const liste = Array.isArray(buf) ? buf : [buf];
  for (let ch = 0; ch < 2; ch++) {
    const o = out.getChannelData(ch);
    let pos = 0;
    p.teile.forEach((t, i) => {
      const q = liste[t.s || 0].getChannelData(Math.min(ch, liste[t.s || 0].numberOfChannels - 1));
      const a = Math.round(t.qa * SR);
      const n = laengen[i];
      const f = Math.pow(10, (t.g || 0) / 20);
      const ein = i > 0 ? dS : 0;
      const aus = i < teile.length - 1 ? dS : 0;
      for (let k = 0; k < n; k++) {
        let v = (q[a + k] || 0) * f;
        if (k < ein) v *= kf(k / ein);
        if (k >= n - aus) v *= kf((n - k) / aus);
        const j = pos + k;
        if (j < o.length) o[j] += v;
      }
      pos += n - dS;
    });
  }
  return out;
}

// Tempo eines Lieds in Schlägen pro Minute (60–180), aus der Mitte des Lieds (bis 60 s).
// 0 = kein deutlicher Takt erkennbar.
// Lautstärke je Stück aus den Quadratsummen, über ±k Nachbarstücke gemittelt. Das Fenster muss länger sein
// als eine Bassschwingung (~25 ms), sonst flackert der Wert und täuscht einen falschen Takt vor (19.12.2026).
function glatt(summen, k, B) {
  const e = new Float32Array(summen.length);
  for (let i = 0; i < summen.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(summen.length - 1, i + k); j++) { s += summen[j]; n++; }
    e[i] = Math.sqrt(s / (n * B));
  }
  return e;
}

function bpm(buf) {
  const B = Math.round(SR * 0.005);
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const alle = Math.floor(buf.length / B);
  const a0 = Math.max(0, Math.floor(alle / 2 - 6000)), a1 = Math.min(alle, a0 + 12000);
  const summen = new Float32Array(a1 - a0);
  for (let b = a0; b < a1; b++) { let s = 0; for (let k = b * B; k < (b + 1) * B; k++) { const v = l[k] + r[k]; s += v * v; } summen[b - a0] = s; }
  const e = glatt(summen, 2, B);
  // Lautstärke logarithmisch (wie das Ohr): langsames Wabern zählt wenig, scharfe Anschläge viel
  let lautest = 1e-9;
  for (let i = 0; i < e.length; i++) lautest = Math.max(lautest, e[i]);
  for (let i = 0; i < e.length; i++) e[i] = Math.log(1 + 1000 * e[i] / lautest);
  // Anstiege der Lautstärke (Einsätze), über 10 ms
  const o = new Float32Array(e.length);
  let mittel = 0;
  for (let i = 2; i < e.length; i++) { o[i] = Math.max(0, e[i] - e[i - 2]); mittel += o[i]; }
  mittel /= o.length;
  if (mittel < 1e-5) return 0;
  for (let i = 0; i < o.length; i++) o[i] -= mittel;
  const lagMin = Math.round(60 / 180 / 0.005), lagMax = Math.round(60 / 60 / 0.005);
  const ac = new Float32Array(4 * lagMax + 2);
  for (let lag = lagMin - 1; lag <= Math.min(4 * lagMax + 1, o.length - 1); lag++) { let s = 0; for (let i = 0; i + lag < o.length; i++) s += o[i] * o[i + lag]; ac[lag] = s / (o.length - lag); }
  // Leicht bevorzugt um 120 Schläge pro Minute (übliche Musik)
  let best = -Infinity, bl = 0;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const bpmHier = 60 / (lag * 0.005);
    // Ein echter Takt wiederholt sich: auch nach 2 und 4 Schlägen muss es passen
    const mehr = (m) => (lag * m < ac.length ? ac[lag * m] : 0);
    const w = (ac[lag] + 0.5 * mehr(2) + 0.25 * mehr(4)) * (1 - 0.15 * Math.abs(Math.log2(bpmHier / 120)));
    if (w > best) { best = w; bl = lag; }
  }
  if (best <= 0) return 0;
  // Genauer zwischen den Stufen (Parabel)
  const y0 = ac[bl - 1], y1 = ac[bl], y2 = ac[bl + 1];
  const k = y0 - 2 * y1 + y2 !== 0 ? 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) : 0;
  return 60 / ((bl + Math.max(-0.5, Math.min(0.5, k))) * 0.005);
}

// Takt-Raster eines Lieds: Tempo, Lage der Schläge und der «Eins» (Taktanfang, 4 Schläge pro Takt).
// Die Eins wird an den stärksten tiefen Anschlägen erkannt (Bassdrum). null = kein deutlicher Takt.
function raster(buf) {
  const b0 = bpm(buf);
  if (!b0) return null;
  const dt = 0.01, B = Math.round(SR * dt);
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const n = Math.floor(buf.length / B);
  const o = new Float32Array(n), oT = new Float32Array(n);
  const a = 1 - Math.exp(-2 * Math.PI * 150 / SR);
  const su = new Float32Array(n), suT = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) {
    let s = 0, sT = 0;
    for (let k = i * B; k < (i + 1) * B; k++) { const x = (l[k] + r[k]) / 2; y += a * (x - y); s += x * x; sT += y * y; }
    su[i] = s; suT[i] = sT;
  }
  const e = glatt(su, 1, B), eT = glatt(suT, 1, B);
  for (let i = 1; i < n; i++) { o[i] = Math.max(0, e[i] - e[i - 1]); oT[i] = Math.max(0, eT[i] - eT[i - 1]); }
  const wert = (arr, t) => { const i = Math.round(t / dt); return Math.max(arr[i - 1] || 0, arr[i] || 0, arr[i + 1] || 0); };
  // Tempo (±3 % um die Schätzung) und Lage der Schläge gemeinsam über das ganze Lied verfeinern:
  // das Raster, auf dem im Mittel die stärksten Anschläge liegen. Sonst driftet es bei langen Liedern weg.
  const verfeinern = (P0, spanne) => {
    let phase = 0, best = -1, P = P0;
    for (let f = 1 - spanne; f <= 1 + spanne + 1e-4; f += 0.0005) {
      const Pc = P0 * f;
      for (let p = 0; p < Pc; p += 0.005) {
        let s = 0, n = 0;
        for (let t = p; t < buf.duration; t += Pc) { s += wert(o, t); n++; }
        s /= n;
        if (s > best) { best = s; phase = p; P = Pc; }
      }
    }
    return { P, phase };
  };
  let { P, phase } = verfeinern(60 / b0, 0.03);
  // Halbes Tempo erkannt? Liegen mitten zwischen den Schlägen fast so starke tiefe Anschläge (Bassdrum)
  // wie auf den Schlägen, ist das echte Tempo doppelt so schnell (Prüfung 20.12.2026: 135 BPM als 67,6 erkannt).
  const mittel = (arr, ab) => { let s = 0, n = 0; for (let t = ab; t < buf.duration; t += P) { s += wert(arr, t); n++; } return n ? s / n : 0; };
  const mitte = mittel(oT, phase + P / 2) / Math.max(1e-12, mittel(oT, phase));
  if (120 / P <= 185 && mitte > 0.6) ({ P, phase } = verfeinern(P / 2, 0.01));
  const b = 60 / P;
  // Welcher der 4 Schläge ist die Eins? Zwei Hinweise: tiefe Anschläge (Bassdrum) und Akkordwechsel
  // (Harmonien wechseln fast immer auf der Eins; Prüfung 20.12.2026: Showman lag nur nach Bassdrum einen Schlag daneben).
  const anschlag = [0, 0, 0, 0];
  for (let j = 0; j < 4; j++) for (let t = phase + j * P; t < buf.duration; t += 4 * P) anschlag[j] += wert(oT, t) + 0.5 * wert(o, t);
  const akkord = akkordwechsel(buf, phase, P);
  const norm = (a) => { const m = a.reduce((x, y) => x + y, 0) / 4; return a.map((v) => (m > 0 ? v / m : 1)); };
  const nA = norm(anschlag), nK = norm(akkord);
  let eins = 0, bestT = -Infinity;
  for (let j = 0; j < 4; j++) { const s = nA[j] + nK[j]; if (s > bestT) { bestT = s; eins = j; } }
  return { bpm: b, P, schlag0: phase, takt0: phase + eins * P, mitte, anschlag: nA, akkord: nK };
}

// Harmoniewechsel je Schlagposition im Takt (0–3 ab phase): Tonklassen (12 Halbtöne) je Schlag mit Goertzel
// auf viertel Abtastrate, dann Unterschied der 2 Schläge davor zu den 2 Schlägen danach.
function akkordwechsel(buf, phase, P) {
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const D = 4, sr = SR / D;
  const freqs = [];
  for (let m = 33; m <= 93; m++) freqs.push(440 * Math.pow(2, (m - 69) / 12));
  const ko = freqs.map((f) => 2 * Math.cos(2 * Math.PI * f / sr));
  const n = Math.min(2048, Math.floor(P * sr * 0.9));
  const fenster = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
  const x = new Float32Array(n);
  const chroma = [];
  for (let t = phase; t + P < buf.duration; t += P) {
    const a = Math.round(t * SR);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < D; k++) { const j = a + i * D + k; s += (l[j] || 0) + (r[j] || 0); } x[i] = s * fenster[i]; }
    const c = new Float64Array(12);
    for (let f = 0; f < freqs.length; f++) {
      let s1 = 0, s2 = 0; const co = ko[f];
      for (let i = 0; i < n; i++) { const s = x[i] + co * s1 - s2; s2 = s1; s1 = s; }
      c[(f + 33) % 12] += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - co * s1 * s2));
    }
    const nn = Math.hypot(...c) || 1;
    chroma.push(Array.from(c, (v) => v / nn));
  }
  const summe = [0, 0, 0, 0], zahl = [0, 0, 0, 0];
  const mittel = (i0, i1) => { const s = new Array(12).fill(0); for (let i = i0; i < i1; i++) for (let j = 0; j < 12; j++) s[j] += chroma[i][j]; const nn = Math.hypot(...s) || 1; return s.map((v) => v / nn); };
  for (let k = 2; k < chroma.length - 2; k++) {
    const v = mittel(k - 2, k), h = mittel(k, k + 2);
    summe[k % 4] += 1 - v.reduce((s, q, j) => s + q * h[j], 0);
    zahl[k % 4]++;
  }
  return summe.map((s, j) => (zahl[j] ? s / zahl[j] : 0));
}
// Örtliches Raster um die Stelle t (±w s): Tempo ±5 % um P0 und Lage der Schläge nur aus der Umgebung.
// Nötig bei Liedern, deren Tempo sich ändert (Prüfung 20.12.2026: Showman 154 → 158 BPM, globales Raster
// lag am Anfang bis 190 ms neben dem Schlag). null = in der Umgebung kein deutlicher Takt.
function rasterOrt(buf, t, P0, w = 6) {
  const dt = 0.01, B = Math.round(SR * dt);
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const t0 = Math.max(0, t - w), t1 = Math.min(buf.duration, t + w);
  const i0 = Math.floor(t0 / dt), n = Math.floor(t1 / dt) - i0;
  if (n < 200) return null;
  const a = 1 - Math.exp(-2 * Math.PI * 150 / SR);
  const su = new Float32Array(n), suT = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) {
    let s = 0, sT = 0;
    for (let k = (i0 + i) * B; k < (i0 + i + 1) * B && k < l.length; k++) { const x = (l[k] + r[k]) / 2; y += a * (x - y); s += x * x; sT += y * y; }
    su[i] = s; suT[i] = sT;
  }
  const e = glatt(su, 1, B), eT = glatt(suT, 1, B);
  const o = new Float32Array(n), oT = new Float32Array(n);
  for (let i = 2; i < n; i++) { o[i] = Math.max(0, e[i] - e[i - 1]); oT[i] = Math.max(0, eT[i] - eT[i - 1]); }
  const wert = (arr, x) => { const i = Math.round((x - i0 * dt) / dt); return Math.max(arr[i - 1] || 0, arr[i] || 0, arr[i + 1] || 0); };
  let best = -1, bP = P0, bph = t0, summe = 0, anzahl = 0;
  for (let f = 0.95; f <= 1.0501; f += 0.0025) {
    const P = P0 * f;
    for (let p = 0; p < P; p += 0.002) {
      let s = 0, k = 0;
      for (let x = t0 + 0.05 + p; x < t1 - 0.05; x += P) { s += wert(o, x); k++; }
      if (!k) continue;
      s /= k; summe += s; anzahl++;
      if (s > best) { best = s; bP = P; bph = t0 + 0.05 + p; }
    }
  }
  if (best <= 0 || best < 1.4 * (summe / anzahl)) return null;
  let eins = 0, bestT = -1;
  for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let x = bph + j * bP; x < t1 - 0.05; x += 4 * bP) s += wert(oT, x) + 0.5 * wert(o, x);
    if (s > bestT) { bestT = s; eins = j; }
  }
  return { bpm: 60 / bP, P: bP, schlag0: bph, takt0: bph + eins * bP, ort: true };
}
// Nächste Rasterlinie: art 'takt' (Eins) oder 'schlag'
function aufRaster(r, t, art = 'takt') {
  const schritt = art === 'takt' ? 4 * r.P : r.P;
  const basis = art === 'takt' ? r.takt0 : r.schlag0;
  return Math.max(0, basis + Math.round((t - basis) / schritt) * schritt);
}
// Nächster Nulldurchgang (höchstens 5 ms entfernt), damit ein harter Schnitt nicht knackt
function nullstelle(buf, t, max = 0.005) {
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const i0 = Math.round(t * SR), m = Math.round(max * SR);
  const v = (i) => (l[i] || 0) + (r[i] || 0);
  for (let d = 0; d <= m; d++) {
    for (const i of [i0 + d, i0 - d]) if (i > 0 && i < l.length && v(i - 1) <= 0 && v(i) > 0) return i / SR;
  }
  return t;
}

// Stille am Rand eines Teils (unter −45 dBFS), damit keine Lücke entsteht
function stilleRand(buf, q, z) {
  const B = Math.round(SR * 0.01), grenze = Math.pow(10, -45 / 20);
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const laut = (b) => { let m = 0; for (let k = b * B; k < (b + 1) * B && k < l.length; k++) m = Math.max(m, Math.abs(l[k]), Math.abs(r[k])); return m > grenze; };
  let a = Math.floor(q * SR / B), e = Math.ceil(z * SR / B) - 1;
  while (a < e && !laut(a)) a++;
  while (e > a && !laut(e)) e--;
  const q2 = Math.max(q, a * B / SR - 0.02), z2 = Math.min(z, (e + 1) * B / SR + 0.02);
  return z2 - q2 > 0.3 ? [q2, z2] : [q, z];
}
// Nächster Schlag (stärkster Einsatz) um die Zeit t, höchstens ±fenster s entfernt.
// Ergebnis liegt 10 ms vor dem Einsatz, damit der Anschlag ganz drin bleibt.
function einsatz(buf, t, fenster = 0.35) {
  const B = Math.round(SR * 0.01);
  const a0 = Math.max(0, Math.floor((t - fenster) * SR / B) - 4), a1 = Math.min(Math.floor(buf.length / B) - 1, Math.ceil((t + fenster) * SR / B));
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const summen = [];
  for (let b = a0; b <= a1; b++) { let s = 0; for (let k = b * B; k < (b + 1) * B; k++) { const v = (l[k] || 0) + (r[k] || 0); s += v * v; } summen.push(s); }
  const e = glatt(summen, 1, B);
  let best = -1, bt = t;
  for (let i = 4; i < e.length; i++) {
    const vor = (e[i - 1] + e[i - 2] + e[i - 3] + e[i - 4]) / 4;
    const anstieg = e[i] - vor;
    const zeitI = (a0 + i) * B / SR;
    // Näher liegende Schläge leicht bevorzugen
    const wert = anstieg * (1 - 0.5 * Math.abs(zeitI - t) / fenster);
    if (wert > best) { best = wert; bt = zeitI; }
  }
  if (best <= 0.002) return t;
  return Math.max(0, Math.min(buf.duration, bt - 0.01));
}

// Spitzenwerte eines Abschnitts (für die kleinen Wellenformen der Teile)
// kanal: 0 = links, 1 = rechts, sonst beide
function spitzen(buf, q, z, n, kanal) {
  const l = buf.getChannelData(kanal === 1 && buf.numberOfChannels > 1 ? 1 : 0);
  const r = buf.numberOfChannels > 1 && kanal !== 0 ? buf.getChannelData(1) : l;
  const a0 = Math.floor(q * SR), a1 = Math.min(l.length, Math.floor(z * SR));
  const out = new Float32Array(Math.max(1, n));
  const pro = (a1 - a0) / out.length;
  for (let x = 0; x < out.length; x++) {
    const a = a0 + Math.floor(x * pro), b = Math.min(a1, a0 + Math.floor((x + 1) * pro));
    const st = Math.max(1, Math.floor((b - a) / 200));
    let m = 0;
    for (let i = a; i < b; i += st) { const v = Math.max(Math.abs(l[i]), Math.abs(r[i])); if (v > m) m = v; }
    out[x] = m;
  }
  return out;
}

class Spieler {
  constructor() {
    this.ctx = new AudioContext({ sampleRate: SR, latencyHint: 'playback' });
    const c = this.ctx;
    this.fade = c.createGain();
    this.norm = c.createGain();
    this.laut = c.createGain();
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -1;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.15;
    this.norm.connect(this.laut).connect(this.limiter).connect(c.destination);

    this.trocken = c.createGain();
    this.fade.connect(this.trocken).connect(this.norm);
    this.wege = {};
    const weg = (name, kette) => {
      const g = c.createGain();
      g.gain.value = 0;
      this.fade.connect(g);
      let n = g;
      for (const k of kette) n = n.connect(k);
      n.connect(this.norm);
      this.wege[name] = g;
    };
    // Echo: 380 ms Verzögerung mit Rückkopplung
    const d = c.createDelay(2); d.delayTime.value = 0.38;
    const fb = c.createGain(); fb.gain.value = 0.48;
    d.connect(fb).connect(d);
    const echoAus = c.createGain(); echoAus.gain.value = 0.8;
    weg('echo', [d, echoAus]);
    // Hall: künstlicher Raum
    const hall = c.createConvolver();
    hall.buffer = this.raum(2.6);
    const hallAus = c.createGain(); hallAus.gain.value = 0.9;
    weg('hall', [hall, hallAus]);
    // Radio und Dumpf: Klangfilter
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 350;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const rg = c.createGain(); rg.gain.value = 1.26;
    weg('radio', [hp, lp, rg]);
    const lp2 = c.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 450;
    this.dumpf = lp2; // gleitet beim Abspielen (wie filter.js)
    const dg = c.createGain(); dg.gain.value = 1.26;
    weg('dumpf', [lp2, dg]);
    // Filter-Fahrt: Tiefpass, dessen Frequenz beim Abspielen gleitet (wie filter.js)
    this.fahrt = c.createBiquadFilter(); this.fahrt.type = 'lowpass'; this.fahrt.Q.value = 1.2; this.fahrt.frequency.value = 18000;
    const fg = c.createGain(); fg.gain.value = 1.19;
    weg('filter', [this.fahrt, fg]);

    this.quelle = null;
    this.laeuft = false;
    this.beiEnde = null;
  }

  raum(sek) {
    const n = Math.round(SR * sek);
    const b = this.ctx.createBuffer(2, n, SR);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3) * 0.5;
    }
    return b;
  }

  // Ablauf in Echtzeit vorausberechnen: Position im Ergebnis, Blenden, Effekte, Abspieltempo
  plan(e, D, abX) {
    const dt = 0.01;
    const lA0 = e.effektAnfang !== 'kein' ? effektLaenge(e.einblenden) : 0;
    const lE0 = e.effektEnde !== 'kein' ? effektLaenge(e.ausblenden) : 0;
    let lA = lA0, lE = lE0;
    if (lA + lE > D) { const f = D / (lA + lE); lA *= f; lE *= f; }
    const ein = Math.min(e.einblenden || 0, D / 2);
    const aus = Math.min(e.ausblenden || 0, D / 2);
    const kE = kurve(e.kurveEin), kA = kurve(e.kurveAus);
    const fadeAt = (x) => {
      let g = 1;
      if (ein > 0 && x < ein) g *= kE(x / ein);
      if (aus > 0 && x > D - aus) g *= kA((D - x) / aus);
      return g;
    };
    const fxAt = (x) => (x < lA ? e.effektAnfang : x >= D - lE ? e.effektEnde : 'kein');
    const rateAt = (x) => {
      const f = fxAt(x);
      if (f === 'anlaufen' && x < lA) return 0.2 + 0.8 * (x / lA);
      if (f === 'bremse' && x >= D - lE) return Math.max(0.2, 1 - 0.8 * ((x - (D - lE)) / lE));
      return 1;
    };
    const xs = [], fade = [], rate = [], fx = [];
    let x = abX;
    while (x < D) {
      xs.push(x); fade.push(fadeAt(x)); rate.push(rateAt(x)); fx.push(fxAt(x));
      x += rateAt(x) * dt;
    }
    xs.push(D); fade.push(fadeAt(D)); rate.push(rateAt(D)); fx.push(fxAt(D));
    return { dt, xs, fade, rate, fx, lA, lE, D };
  }

  // puffer: Ton (bei Tempo ≠ 100 % bereits gestreckt), e: Einstellungen, abX: Startpunkt im Ergebnis (s)
  spielen(puffer, e, abX, normDb) {
    this.stopp(true);
    const c = this.ctx;
    if (c.state === 'suspended') c.resume();
    const tempo = e.tempo || 1;
    const D = (e.ende - e.start) / tempo;
    abX = Math.max(0, Math.min(D - 0.02, abX));
    const p = this.plan(e, D, abX);
    const T0 = c.currentTime + 0.06;
    const lauf = (p.xs.length - 1) * p.dt;

    const q = c.createBufferSource();
    q.buffer = puffer;
    q.connect(this.fade);
    const kurve = (param, werte) => {
      param.cancelScheduledValues(0);
      param.setValueAtTime(werte[0], c.currentTime);
      if (werte.length > 1) param.setValueCurveAtTime(Float32Array.from(werte), T0, Math.max(0.02, lauf));
    };
    kurve(this.fade.gain, p.fade);
    if (p.rate.some((r) => r !== 1)) kurve(q.playbackRate, p.rate);
    else q.playbackRate.value = 1;
    const trocken = p.fx.map((f) => (f === 'radio' || f === 'dumpf' || f === 'filter' ? 0 : 1));
    if (p.fx.includes('filter')) {
      const fq = p.xs.map((x, i) => {
        if (p.fx[i] !== 'filter') return 18000;
        const u = x < p.lA ? x / p.lA : (x - (p.D - p.lE)) / p.lE;
        const a = x < p.lA ? 180 : 18000, b = x < p.lA ? 18000 : 180;
        return a * Math.pow(b / a, Math.min(1, Math.max(0, u)));
      });
      kurve(this.fahrt.frequency, fq);
    }
    // Dumpf: über 60 % des Bereichs gleichmässig dumpfer (am Anfang: die letzten 60 % öffnen sich wieder)
    if (p.fx.includes('dumpf')) {
      const fq = p.xs.map((x, i) => {
        if (p.fx[i] !== 'dumpf') return 18000;
        if (x < p.lA) return 450 * Math.pow(18000 / 450, Math.min(1, Math.max(0, (x / p.lA - 0.4) / 0.6)));
        return 18000 * Math.pow(450 / 18000, Math.min(1, Math.max(0, (x - (p.D - p.lE)) / p.lE / 0.6)));
      });
      kurve(this.dumpf.frequency, fq);
    }
    kurve(this.trocken.gain, trocken);
    for (const name of Object.keys(this.wege)) kurve(this.wege[name].gain, p.fx.map((f) => (f === name ? 1 : 0)));
    this.norm.gain.value = Math.pow(10, (normDb || 0) / 20);
    this.laut.gain.value = Math.pow(10, (e.lautDb || 0) / 20);

    q.start(T0, e.start / tempo + abX);
    q.stop(T0 + lauf + 0.01);
    this.quelle = q;
    this.laeuft = true;
    this.p = p; this.T0 = T0; this.lauf = lauf; this.e = e;
    q.onended = () => {
      if (this.quelle !== q) return;
      this.laeuft = false;
      this.quelle = null;
      if (this.beiEnde) this.beiEnde();
    };
  }

  // Aktuelle Position im Ergebnis (s)
  position() {
    if (!this.laeuft || !this.p) return null;
    const i = Math.floor((this.ctx.currentTime - this.T0) / this.p.dt);
    if (i < 0) return this.p.xs[0];
    return this.p.xs[Math.min(this.p.xs.length - 1, i)];
  }

  stopp(still) {
    if (this.quelle) {
      const q = this.quelle;
      this.quelle = null;
      try { q.stop(); } catch {}
      q.disconnect();
    }
    this.laeuft = false;
    if (!still && this.beiEnde) this.beiEnde();
  }
}


// ---------- Ablauf eines Lieds: Intro, Strophe, Refrain, Bridge, Schluss (Wunsch 20.12.2026) ----------
// Merkmale je Takt: Akkordfarbe (Tonklassen) und Klangfarbe (Bass/Mitte/Höhen). Abschnittsgrenzen dort, wo sich
// beides deutlich ändert (Foote-Neuheit), bevorzugt nach 4/8/16 Takten. Gleiche Abschnitte = gleiche Akkordfolge.
function chromaJeSchlag(buf, phase, P) {
  const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const D = 4, sr = SR / D;
  const freqs = [];
  for (let m = 33; m <= 93; m++) freqs.push(440 * Math.pow(2, (m - 69) / 12));
  const ko = freqs.map((f) => 2 * Math.cos(2 * Math.PI * f / sr));
  const n = Math.min(2048, Math.floor(P * sr * 0.9));
  const fenster = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
  const x = new Float32Array(n);
  const out = [];
  for (let t = phase; t < buf.duration; t += P) {
    const a = Math.round(t * SR);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < D; k++) { const j = a + i * D + k; s += (l[j] || 0) + (r[j] || 0); } x[i] = s * fenster[i]; }
    const c = new Float64Array(24);
    for (let f = 0; f < freqs.length; f++) {
      let s1 = 0, s2 = 0; const co = ko[f];
      for (let i = 0; i < n; i++) { const s = x[i] + co * s1 - s2; s2 = s1; s1 = s; }
      c[(f + 33) % 12 + (f + 33 >= 60 ? 12 : 0)] += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - co * s1 * s2));
    }
    out.push(c);
  }
  return out;
}
const norm = (v) => { const n = Math.hypot(...v) || 1; return Array.from(v, (x) => x / n); };
const cosin = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

function ablauf(buf, r) {
  if (!r || !r.P) return null;
  const P = r.P, T = 4 * P, d = buf.duration;
  const e0 = r.takt0 - Math.floor(r.takt0 / T) * T;
  const st = [];
  for (let t = e0; t + T * 0.5 < d; t += T) st.push(t);
  const nb = st.length;
  if (nb < 16) return null;
  // Akkordfarbe je Takt
  const cs = chromaJeSchlag(buf, e0, P);
  const C = st.map((_, k) => {
    const lo = new Float64Array(12), hi = new Float64Array(12);
    for (let b = 0; b < 4; b++) { const c = cs[4 * k + b]; if (c) for (let j = 0; j < 12; j++) { lo[j] += c[j]; hi[j] += c[12 + j]; } }
    // Melodie (hohe Töne) zählt mehr: Strophe und Refrain haben oft dieselben Akkorde, aber eine andere Melodie
    const a = norm(lo), h = norm(hi);
    return norm([...a.map((v) => v * 0.6), ...h]);
  });
  // Klangfarbe je Takt: Pegel in acht Bändern (dB), je Band über das Lied standardisiert.
  // Die Stimme (1–3 kHz) unterscheidet Strophe und Refrain oft deutlicher als die Akkorde.
  const l = buf.getChannelData(0), rr = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const kanten = [100, 200, 400, 800, 1600, 3200, 6400].map((f) => 1 - Math.exp(-2 * Math.PI * f / SR));
  const NB = 8, band = st.map(() => new Float64Array(NB + 1));
  const y = new Float64Array(7);
  let k = 0;
  const ende = st.map((t) => Math.min(l.length, Math.round((t + T) * SR)));
  for (let i = Math.round(st[0] * SR); i < ende[nb - 1]; i++) {
    while (k < nb - 1 && i >= ende[k]) k++;
    const x = (l[i] + rr[i]) / 2;
    for (let q = 0; q < 7; q++) y[q] += kanten[q] * (x - y[q]);
    const b = band[k];
    b[0] += y[0] * y[0];
    for (let q = 1; q < 7; q++) { const v = y[q] - y[q - 1]; b[q] += v * v; }
    const v = x - y[6]; b[7] += v * v; b[NB]++;
  }
  const db = band.map((b) => Array.from({ length: NB }, (_, j) => 10 * Math.log10(b[j] / Math.max(1, b[NB]) + 1e-12)));
  const laut = db.map((v) => 10 * Math.log10(v.reduce((s, x) => s + Math.pow(10, x / 10), 0)));
  const zb = Array.from({ length: NB }, (_, j) => { const v = db.map((x) => x[j]); const m = v.reduce((s, x) => s + x, 0) / nb; const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / nb) || 1; return v.map((x) => (x - m) / sd); });
  const E = db.map((_, i) => zb.map((b) => b[i]));
  // Ähnlichkeit: Akkorde über 2 Takte, Klang über Abstand
  const sc = (i, j) => (i + 1 < nb && j + 1 < nb ? (cosin(C[i], C[j]) + cosin(C[i + 1], C[j + 1])) / 2 : cosin(C[i], C[j]));
  const SC = Array.from({ length: nb }, (_, i) => Float32Array.from({ length: nb }, (_, j) => sc(i, j)));
  const se = (i, j) => { let s = 0; for (let q = 0; q < NB; q++) s += (E[i][q] - E[j][q]) ** 2; return Math.exp(-s / NB); };
  const alle = [];
  for (let i = 0; i < nb; i += 2) for (let j = i + 4; j < nb; j += 3) alle.push(SC[i][j]);
  alle.sort((x, y) => x - y);
  const med = alle[Math.floor(alle.length * 0.5)], hoch = alle[Math.floor(alle.length * 0.92)];
  const zc = (s) => (s - med) / Math.max(1e-3, hoch - med);
  // Neuheit an jeder Taktgrenze (Schachbrett-Kern ±4 Takte)
  const L = 4, nov = new Float32Array(nb + 1);
  for (let b = 2; b < nb - 1; b++) {
    let s = 0, w = 0;
    for (let i = Math.max(0, b - L); i < Math.min(nb, b + L); i++) for (let j = Math.max(0, b - L); j < Math.min(nb, b + L); j++) {
      if (i === j) continue;
      const g = (i < b) === (j < b) ? 1 : -1;
      const v = 0.5 * zc(SC[i][j]) + 0.5 * (se(i, j) * 2 - 1) * 1.5;
      s += g * v; w++;
    }
    // deutlicher Lautstärkesprung (z. B. leise Strophe → voller Refrain) zählt zusätzlich
    const lv = (laut[b - 2] + laut[b - 1]) / 2, ln = (laut[b] + laut[Math.min(nb - 1, b + 1)]) / 2;
    nov[b] = Math.max(0, s / w) + Math.min(0.6, Math.max(0, Math.abs(ln - lv) - 3) / 8);
  }
  const nm = Math.max(...nov) || 1;
  for (let b = 0; b <= nb; b++) nov[b] /= nm;
  // Einteilung: beste Grenzen (dynamische Programmierung), Abschnitte 4–24 Takte, 8/16 bevorzugt
  const bonus = (len) => (len % 8 === 0 ? 0.35 : len % 4 === 0 ? 0.2 : len % 2 === 0 ? 0.05 : 0);
  const best = new Float64Array(nb + 1).fill(-1e9), von = new Int32Array(nb + 1).fill(-1);
  best[0] = 0;
  for (let b = 1; b <= nb; b++) {
    for (let len = 2; len <= 16 && len <= b; len++) {
      const a = b - len;
      if (best[a] < -1e8) continue;
      if (len < 4 && a !== 0 && b !== nb) continue;
      const v = best[a] + (b < nb ? nov[b] * 2 : 0) + bonus(len) - 0.42;
      if (v > best[b]) { best[b] = v; von[b] = a; }
    }
  }
  const grenzen = [];
  for (let b = nb; b > 0; b = von[b]) grenzen.unshift(b);
  grenzen.unshift(0);
  const seg = [];
  for (let i = 0; i + 1 < grenzen.length; i++) seg.push({ i0: grenzen[i], i1: grenzen[i + 1] });
  // Ähnlichkeit zweier Abschnitte: Takt für Takt ab Anfang
  const segSim = (A, B) => {
    const la = A.i1 - A.i0, lb = B.i1 - B.i0;
    if (Math.min(la, lb) / Math.max(la, lb) < 0.45) return -9;
    let best = -9;
    for (const o of [0, -1, 1]) {
      let s = 0, n = 0;
      for (let q = 0; q < Math.min(la, lb); q++) { const i = A.i0 + q, j = B.i0 + q + o; if (j < B.i0 || j >= B.i1) continue; s += zc(SC[i][j]); n++; }
      if (n >= 2) best = Math.max(best, s / n);
    }
    // anderes Klangprofil (Stimme, Fülle, Lautstärke) = anderer Abschnitt
    let dk = 0;
    for (let q = 0; q < NB; q++) { let sa = 0, sb = 0; for (let i = A.i0; i < A.i1; i++) sa += E[i][q]; for (let i = B.i0; i < B.i1; i++) sb += E[i][q]; dk += Math.abs(sa / la - sb / lb); }
    return best - Math.max(0, dk / NB - 0.35) * 1.6;
  };
  // Gruppen bilden (gleiche Akkordfolge)
  const gr = seg.map((_, i) => i);
  const finde = (i) => (gr[i] === i ? i : (gr[i] = finde(gr[i])));
  const paare = [];
  for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) paare.push([segSim(seg[i], seg[j]), i, j]);
  paare.sort((x, y) => y[0] - x[0]);
  if (typeof globalThis.__PAARE === "object") globalThis.__PAARE.push(paare.map(([s, i, j]) => [Math.round(s * 100) / 100, i, j]));
  const simM = {}; for (const [s, i, j] of paare) simM[i + ',' + j] = s;
  const sm = (i, j) => simM[Math.min(i, j) + ',' + Math.max(i, j)];
  for (const [s, i, j] of paare) {
    if (s <= 0.6) break;
    const gi = finde(i), gj = finde(j);
    if (gi === gj) continue;
    const A = seg.map((_, q) => q).filter((q) => finde(q) === gi), B = seg.map((_, q) => q).filter((q) => finde(q) === gj);
    let m = 0; for (const p of A) for (const q of B) m += sm(p, q);
    if (m / (A.length * B.length) > 0.45) gr[gj] = gi;
  }
  // Nebeneinander liegende kurze Einzelstücke (z. B. ein Anstieg in 4-Takt-Schritten) zu einem Abschnitt zusammenfassen
  {
    const anz = {}; seg.forEach((_, i) => { anz[finde(i)] = (anz[finde(i)] || 0) + 1; });
    for (let i = seg.length - 2; i >= 0; i--) {
      const A = seg[i], B = seg[i + 1];
      if (anz[finde(i)] === 1 && anz[finde(i + 1)] === 1 && A.i1 - A.i0 < 8 && B.i1 - B.i0 < 8 && B.i1 - A.i0 <= 16) { A.i1 = B.i1; seg.splice(i + 1, 1); gr.splice(i + 1, 1); for (let q = 0; q < gr.length; q++) if (gr[q] > i) gr[q]--; }
    }
  }
  seg.forEach((s, i) => {
    s.g = finde(i);
    s.laut = 0; for (let k = s.i0; k < s.i1; k++) s.laut += laut[k]; s.laut /= s.i1 - s.i0;
    s.a = i === 0 ? 0 : st[s.i0];
    s.b = s.i1 >= nb ? d : st[s.i1];
  });
  const lmit = seg.reduce((s, x) => s + x.laut, 0) / seg.length;
  const gruppen = {};
  for (const s of seg) (gruppen[s.g] = gruppen[s.g] || []).push(s);
  const wdh = Object.values(gruppen).filter((g) => g.length >= 2);
  let refrain = null;
  for (const g of wdh) {
    const w = g.reduce((s, x) => s + x.laut, 0) / g.length - lmit + 1.2 * g.length + (g.some((x) => x === seg[seg.length - 1] || x === seg[seg.length - 2]) ? 1 : 0);
    if (!refrain || w > refrain.w) refrain = { g, w };
  }
  const name = {};
  if (refrain) for (const s of refrain.g) name[seg.indexOf(s)] = 'Refrain';
  const andere = wdh.filter((g) => !refrain || g !== refrain.g).sort((x, y) => seg.indexOf(x[0]) - seg.indexOf(y[0]));
  andere.forEach((g, n) => {
    // Gruppe direkt vor dem Refrain = Überleitung, sonst Strophe
    const vor = refrain && g.filter((s) => name[seg.indexOf(s) + 1] === 'Refrain').length >= g.length / 2 && n > 0;
    const art = vor ? 'Überleitung' : n === 0 ? 'Strophe' : 'Zwischenteil';
    for (const s of g) name[seg.indexOf(s)] = art;
  });
  const ersterRef = seg.findIndex((_, i) => name[i] === 'Refrain');
  seg.forEach((s, i) => {
    if (name[i]) return;
    if (i === 0) name[i] = 'Intro';
    else if (i === seg.length - 1) name[i] = 'Schluss';
    else if (ersterRef >= 0 && i > ersterRef) name[i] = 'Bridge';
    // vor dem ersten Refrain: kurz und direkt nach dem Intro = noch Intro, lang = Strophe, sonst Überleitung
    else if (s.i1 - s.i0 >= 8) name[i] = andere.length ? 'Zwischenteil' : 'Strophe';
    else name[i] = name[i - 1] === 'Intro' ? 'Intro' : 'Überleitung';
  });
  const zaehl = {};
  const mehrfach = {};
  seg.forEach((_, i) => { mehrfach[name[i]] = (mehrfach[name[i]] || 0) + 1; });
  return {
    takte: st, P,
    abschnitte: seg.map((s, i) => {
      zaehl[name[i]] = (zaehl[name[i]] || 0) + 1;
      return { a: s.a, b: s.b, art: name[i], name: mehrfach[name[i]] > 1 && !/^(Intro|Schluss)$/.test(name[i]) ? `${name[i]} ${zaehl[name[i]]}` : name[i], gruppe: s.g, takte: s.i1 - s.i0, laut: s.laut, kopf: [s.i0, Math.min(nb - 1, s.i0 + 1)], schwanz: [Math.max(s.i0, s.i1 - 2), s.i1 - 1] };
    }),
    // Ähnlichkeit zweier Takte (für saubere Sprünge)
    sim: (i, j) => zc(SC[i][j]),
  };
}

// Kürzungsvorschläge: Abschnitte in Originalreihenfolge weglassen, bis die Ziellänge passt.
// Ein Sprung ist gut, wenn das Ende vor dem Sprung so klingt wie das, was im Original vor dem Ziel stand,
// und der Anfang des Ziels so wie das, was im Original nach dem Absprung kam (z. B. Refrain 1 → Bridge statt Refrain 2 → Bridge).
function ablaufVorschlaege(ab, ziel) {
  const S = ab.abschnitte, n = S.length;
  if (n < 3) return [];
  const sprung = (i, j) => {
    if (j === i + 1) return 0;
    const t1 = ab.sim(S[i].schwanz[1], S[j - 1].schwanz[1]), t0 = ab.sim(S[i].schwanz[0], S[j - 1].schwanz[0]);
    const k0 = ab.sim(S[i + 1].kopf[0], S[j].kopf[0]), k1 = ab.sim(S[i + 1].kopf[1], S[j].kopf[1]);
    const s = (t0 + t1 + k0 + k1) / 4;
    const gleich = S[i].gruppe === S[j - 1].gruppe || S[i + 1].gruppe === S[j].gruppe;
    return 0.35 + Math.max(0, 1 - Math.max(0, s)) * 1.6 - (gleich ? 0.5 : 0);
  };
  const letzterRef = S.map((s) => s.art).lastIndexOf('Refrain');
  const mitte = n - 2, alle = [];
  const grenze = Math.min(mitte, 16);
  for (let m = 0; m < 1 << grenze; m++) {
    const behalt = [0];
    for (let k = 0; k < grenze; k++) if (m & (1 << k)) behalt.push(k + 1);
    for (let k = grenze + 1; k <= mitte; k++) behalt.push(k);
    behalt.push(n - 1);
    let dauer = 0, kosten = 0;
    for (let q = 0; q < behalt.length; q++) {
      const s = S[behalt[q]];
      dauer += s.b - s.a;
      if (q) kosten += sprung(behalt[q - 1], behalt[q]);
    }
    const abw = (dauer - ziel) / ziel;
    kosten += Math.abs(abw) * 12 + (abw > 0.08 ? (abw - 0.08) * 20 : 0);
    const refs = behalt.filter((i) => S[i].art === 'Refrain').length;
    if (letzterRef >= 0 && !refs) kosten += 4;
    if (letzterRef >= 0 && !behalt.includes(letzterRef)) kosten += 1.2;
    // Abwechslung: verschiedene Abschnittsarten behalten; ein Refrain schon vor dem letzten, wenn das Lied mehrere hat
    kosten -= 0.35 * new Set(behalt.map((i) => S[i].art)).size;
    if (S.filter((s) => s.art === 'Refrain').length >= 2 && refs < 2) kosten += 0.8;
    // die erste Strophe gehört dazu (wie bei Radio-Fassungen: Intro, Strophe, Refrain … Schluss)
    if (S.some((s) => s.art === 'Strophe') && !behalt.some((i) => S[i].art === 'Strophe')) kosten += 0.9;
    alle.push({ behalt, dauer, kosten });
  }
  alle.sort((x, y) => x.kosten - y.kosten);
  return alle.slice(0, 12);
}

window.Ton = { KURVEN, kurve, zuPuffer, wellenform, stilleGrenzen, refrain, angleichDb, Spieler, effektLaenge, NACHKLANG, uebergangDauer, zusammensetzen, einsatz, teilPlan, teilLaenge, bpm, stilleRand, raster, rasterOrt, aufRaster, nullstelle, spitzen, ablauf, ablaufVorschlaege };
