// Baut aus den Einstellungen die ffmpeg-Filterkette.
// Reine Rechenfunktion ohne Seiteneffekte, damit sie getestet werden kann.
'use strict';

const SR = 44100;
// Abtastraten-Umrechnung in Studioqualität (SoX ist in ffmpeg-static nicht eingebaut; swr mit langem Kaiser-Filter)
const RS = 'filter_size=256:phase_shift=12:cutoff=0.98:filter_type=kaiser:kaiser_beta=12';

// Hochwertige Tempoänderung ohne Tonhöhenänderung (auch für die Vorschau verwendet)
const TEMPO = (t) => `rubberband=tempo=${zahl(t)}:pitchq=quality:transients=mixed:detector=compound:channels=together`;

// Effekte, die hinten Nachhall erzeugen und darum Stille anhängen
const FX_X = 0.03; // Überlappung Effektbereich ↔ Lied (s)
const NACHKLANG = { echo: 2.5, hall: 3.5 };

function zahl(x, stellen = 4) {
  return Number(x).toFixed(stellen).replace(/\.?0+$/, '') || '0';
}

// Bereichslänge eines Effekts: so lang wie die Blende, mindestens 3 s
function effektLaenge(blende) {
  return Math.max(blende || 0, 3);
}

// Tonband-Effekt: Stück in Teile zerlegen, jedes Teil langsamer/schneller abspielen
const BAND_STUFEN = 64;
const BAND_X = 0.006; // Überblendung zwischen den Stufen (s)
function band(label, aus, laenge, anlaufen, tag) {
  const N = BAND_STUFEN;
  const teile = [];
  const out = [];
  out.push(`[${label}]asplit=${N}${Array.from({ length: N }, (_, i) => `[${tag}s${i}]`).join('')}`);
  for (let i = 0; i < N; i++) {
    const a = (laenge * i) / N;
    const b = (laenge * (i + 1)) / N;
    // Bremse: Faktor von 1 hinunter auf 0.2; Anlaufen umgekehrt
    const k = (i + 0.5) / N;
    const f = anlaufen ? 0.2 + 0.8 * k : 1 - 0.8 * k;
    // jede Stufe (ausser der letzten) um die Überblendung länger, damit die Gesamtlänge gleich bleibt
    const b2 = i < N - 1 ? Math.min(laenge, b + BAND_X * f) : b;
    out.push(`[${tag}s${i}]atrim=start=${zahl(a, 6)}:end=${zahl(b2, 6)},asetpts=PTS-STARTPTS,asetrate=${Math.round(SR * f)},aresample=${SR}:${RS}[${tag}t${i}]`);
    teile.push(`${tag}t${i}`);
  }
  let vorher = teile[0];
  for (let i = 1; i < N; i++) {
    const z = i === N - 1 ? aus : `${tag}x${i}`;
    out.push(`[${vorher}][${teile[i]}]acrossfade=d=${BAND_X}:c1=tri:c2=tri[${z}]`);
    vorher = z;
  }
  return out;
}

function effekt(name, label, aus, laenge, seite, tag) {
  switch (name) {
    case 'echo':
      return [`[${label}]${seite === 'ende' ? `apad=pad_dur=${NACHKLANG.echo},` : ''}aecho=1:1:380|760|1140|1520:0.45|0.24|0.13|0.07,atrim=end=${zahl(laenge + (seite === 'ende' ? NACHKLANG.echo : 0))}[${aus}]`];
    case 'hall': {
      // Raum: unabhängiges Rauschen links/rechts, abklingend (Nachhallzeit ca. 2,6 s), dunkel, ohne Bass
      const ende = seite === 'ende';
      const L = laenge + (ende ? NACHKLANG.hall : 0);
      return [
        `anoisesrc=d=3.5:c=white:r=${SR}:seed=11:a=1[${tag}nl]`,
        `anoisesrc=d=3.5:c=white:r=${SR}:seed=23:a=1[${tag}nr]`,
        `[${tag}nl][${tag}nr]join=inputs=2:channel_layout=stereo,aeval=exprs='val(0)*exp(-2.65*t)*(1-exp(-t*300))|val(1)*exp(-2.65*t)*(1-exp(-t*300))',lowpass=f=7000,highpass=f=120,aformat=sample_fmts=fltp:sample_rates=${SR}:channel_layouts=stereo[${tag}ir]`,
        `[${label}]${ende ? `apad=pad_dur=${NACHKLANG.hall},` : ''}asplit[${tag}tr][${tag}hs]`,
        // Hall wächst über den Bereich hinein (am Ende) bzw. klingt aus (am Anfang)
        `[${tag}hs]highpass=f=200,volume='${ende ? `min(1,0.35+0.65*t/${zahl(Math.max(0.1, laenge))})` : `max(0.35,1-0.65*t/${zahl(Math.max(0.1, laenge))})`}':eval=frame[${tag}hs2]`,
        `[${tag}hs2][${tag}ir]afir=dry=1:wet=1:gtype=none:irgain=0.022,aformat=sample_fmts=fltp:sample_rates=${SR}:channel_layouts=stereo[${tag}hw]`,
        `[${tag}tr][${tag}hw]amix=inputs=2:normalize=0:duration=longest,atrim=end=${zahl(L)}${ende ? `,afade=t=out:st=${zahl(L - 1.2)}:d=1.2` : ''}[${aus}]`,
      ];
    }
    case 'filter': {
      // Filter-Fahrt (wie DJs aussteigen): Tiefpass schliesst sich gleichmässig von 18 kHz auf 180 Hz
      const L = zahl(Math.max(0.1, laenge));
      const f0 = seite === 'ende' ? 18000 : 180, f1 = seite === 'ende' ? 180 : 18000;
      return [`[${label}]asetnsamples=n=128:p=0,asendcmd=c='0-${L} [expr] lowpass@${tag}fl f ${f0}*exp(log(${f1}/${f0})*TI)',lowpass@${tag}fl=f=${f0}:width_type=q:w=1.2,volume=1.5dB[${aus}]`];
    }
    case 'radio':
      return [`[${label}]highpass=f=350,lowpass=f=3200,volume=2dB[${aus}]`];
    case 'dumpf':
      {
        // Dumpf gleitend: über 60 % des Bereichs von 18 kHz auf 450 Hz (am Anfang umgekehrt), dann bleibt es dumpf.
        // Sofortiges Umschalten klang «eingeknallt» (Rückmeldung 20.12.2026).
        const L = Math.max(0.1, laenge);
        const cmd = seite === 'ende'
          ? `0-${zahl(0.6 * L)} [expr] lowpass@${tag}dl f 18000*exp(log(450/18000)*TI)`
          : `${zahl(0.4 * L)}-${zahl(L)} [expr] lowpass@${tag}dl f 450*exp(log(18000/450)*TI)`;
        return [`[${label}]asetnsamples=n=128:p=0,asendcmd=c='${cmd}',lowpass@${tag}dl=f=${seite === 'ende' ? 18000 : 450},volume=2dB[${aus}]`];
      }
    case 'bremse':
      return band(label, aus, laenge, false, tag);
    case 'anlaufen':
      return band(label, aus, laenge, true, tag);
    default:
      return [`[${label}]anull[${aus}]`];
  }
}

/**
 * e: { start, ende, lautDb, tempo (1 = normal), tonhoehe (true = Tonhöhe halten),
 *      einblenden, ausblenden, effektAnfang, effektEnde, angleichen }
 * Gibt { graph, dauer } zurück; Ausgang heisst [aus].
 */
// Länge eines Teils im Ergebnis (f = eigenes Tempo des Teils, zum Angleichen an Lied A)
const teilLaenge = (t) => (t.z - t.q) / (t.f || 1);

// Übergangslänge zwischen Teilen: höchstens die Hälfte des kürzesten Teils
function uebergangDauer(teile, x) {
  if (!teile || teile.length < 2) return 0;
  const kuerzest = Math.min(...teile.map(teilLaenge));
  return Math.max(0.01, Math.min(x || 0.01, kuerzest / 2));
}

/**
 * Plan der Teile: Der Übergang liegt mittig auf dem Schnitt. Jeder Teil wird dafür um d/2
 * vorne und hinten verlängert (qa…za), so bleibt der Takt am Schnitt erhalten und das
 * Ergebnis ist genau so lang wie die Summe der Teile (keine Lücke, nichts verschluckt).
 */
function teilPlan(teile, x) {
  const d = uebergangDauer(teile, x);
  const n = teile.length;
  const plan = teile.map((t, i) => {
    const f = t.f || 1;
    const qa = Math.max(0, t.q - (i > 0 ? (d / 2) * f : 0));
    const za = t.z + (i < n - 1 ? (d / 2) * f : 0);
    return { ...t, f, qa, za, l: (za - qa) / f };
  });
  return { d, teile: plan, laenge: plan.reduce((s, t) => s + t.l, 0) - (n - 1) * d };
}

/**
 * Rohton vor Tempo und Blenden: entweder start…ende oder die Teile e.teile ([{s, q, z, f, g}])
 * in ihrer Reihenfolge, mit weichem Übergang e.uebergang (s). s = Nummer der Eingangsdatei
 * (mehrere Lieder möglich), f = Tempo des Teils, g = Lautstärke des Teils in dB. Ausgang [roh].
 */
// Blendkurven wie in WaveLab → ffmpeg-Kurven (gleiche Formeln wie audio.js KURVEN)
const KURVE_FF = { linear: 'tri', sinus: 'qsin', wurzel: 'squ', sinusoid: 'hsin', log: 'ipar', exp: 'qua', expplus: 'exp' };
const ff = (k) => KURVE_FF[k] || 'qsin';

function basis(e) {
  const vor = (k) => `[${k}:a:0]aformat=sample_fmts=fltp:channel_layouts=stereo,aresample=${SR}:${RS}`;
  const teile = (e.teile || []).filter((t) => t.z - t.q > 0.05);
  if (!teile.length) {
    const start = Math.max(0, e.start || 0);
    const ende = Math.max(start + 0.05, e.ende);
    return { zeilen: [`${vor(0)},atrim=start=${zahl(start)}:end=${zahl(ende)},asetpts=PTS-STARTPTS[roh]`], laenge: ende - start };
  }
  const n = teile.length;
  const zeilen = [];
  const p = teilPlan(teile, e.uebergang);
  // Jeder Teil ist ein eigener Eingang (siehe eingaben: -ss/-t schon beim Lesen).
  // Nicht mit asplit arbeiten: asplit + acrossfade blieb in ffmpeg stehen (19.12.2026).
  // Mit Vorlauf eingelesen (MP3 ist nach einem Sprung die ersten ~20 ms ungenau), hier genau zuschneiden
  p.teile.forEach((t, i) => zeilen.push(`${vor(i)},atrim=start=${zahl(vorlauf(t))}:end=${zahl(vorlauf(t) + t.za - t.qa)},asetpts=PTS-STARTPTS`
    + `${Math.abs(t.f - 1) > 0.0005 ? ',' + TEMPO(t.f) : ''}${t.g ? `,volume=${zahl(t.g, 2)}dB` : ''}[t${i}]`));
  if (n === 1) {
    zeilen.push('[t0]anull[roh]');
    return { zeilen, laenge: p.laenge };
  }
  let vorher = 't0';
  for (let i = 1; i < n; i++) {
    const aus = i === n - 1 ? 'roh' : `x${i}`;
    zeilen.push(`[${vorher}][t${i}]acrossfade=d=${zahl(p.d)}:c1=${ff(e.kurveUeber)}:c2=${ff(e.kurveUeber)}[${aus}]`);
    vorher = aus;
  }
  return { zeilen, laenge: p.laenge };
}

// Gewählter Standard: 'aus', '-14', '-16', '-23', '-9' oder 'spitze' (alt: angleichen = -14)
function normModus(e) {
  const n = e.normalisieren || (e.angleichen ? '-14' : 'aus');
  return n === 'aus' ? null : n;
}

function baueFilter(e, bits = 0, grenze = 0.88) {
  const tempo = Math.min(2, Math.max(0.5, e.tempo || 1));
  const b = basis(e);
  let dauer = b.laenge / tempo;

  const kette = [];
  // Tempo immer mit Rubber Band in höchster Qualität: Tonhöhe bleibt gleich (Entscheid 19.12.2026)
  if (Math.abs(tempo - 1) > 0.001) kette.push(TEMPO(tempo));
  const ein = Math.min(e.einblenden || 0, dauer / 2);
  const aus = Math.min(e.ausblenden || 0, dauer / 2);
  // Ohne Blende trotzdem 10 ms weich, sonst knackt der harte Anfang/Schluss
  kette.push(`afade=t=in:st=0:d=${zahl(Math.max(ein, 0.01))}:curve=${ein > 0 ? ff(e.kurveEin) : 'tri'}`);
  kette.push(`afade=t=out:st=${zahl(dauer - Math.max(aus, 0.01))}:d=${zahl(Math.max(aus, 0.01))}:curve=${aus > 0 ? ff(e.kurveAus) : 'tri'}`);

  const zeilen = [...b.zeilen, `[roh]${kette.length ? kette.join(',') : 'anull'}[haupt]`];
  const fa = e.effektAnfang && e.effektAnfang !== 'kein' ? e.effektAnfang : null;
  const fe = e.effektEnde && e.effektEnde !== 'kein' ? e.effektEnde : null;

  let letzter = 'haupt';
  if (fa || fe) {
    let lA = fa ? effektLaenge(e.einblenden) : 0;
    let lE = fe ? effektLaenge(e.ausblenden) : 0;
    // Bereiche dürfen sich nicht überschneiden
    if (lA + lE > dauer) {
      const f = dauer / (lA + lE);
      lA *= f; lE *= f;
    }
    const teile = [];
    const n = (fa ? 1 : 0) + (fe ? 1 : 0) + 1;
    const ziele = [];
    if (fa) ziele.push('[ka]');
    ziele.push('[km]');
    if (fe) ziele.push('[ke]');
    zeilen.push(`[haupt]asplit=${n}${ziele.join('')}`);
    if (fa) {
      zeilen.push(`[ka]atrim=end=${zahl(lA + FX_X)},asetpts=PTS-STARTPTS[kaa]`);
      zeilen.push(...effekt(fa, 'kaa', 'kaf', lA + FX_X, 'anfang', 'a'));
      teile.push('[kaf]');
    }
    zeilen.push(`[km]atrim=start=${zahl(lA)}:end=${zahl(dauer - lE + (fe ? FX_X : 0))},asetpts=PTS-STARTPTS[kmm]`);
    teile.push('[kmm]');
    if (fe) {
      zeilen.push(`[ke]atrim=start=${zahl(dauer - lE)},asetpts=PTS-STARTPTS[kee]`);
      zeilen.push(...effekt(fe, 'kee', 'kef', lE, 'ende', 'e'));
      teile.push('[kef]');
    }
    // Effektbereich und Lied überlappen FX_X und werden weich verbunden (hartes concat knackte, Prüfung 20.12.2026)
    let v = teile[0].slice(1, -1);
    for (let i = 1; i < teile.length; i++) {
      const z = i === teile.length - 1 ? 'gesamt' : `fx${i}`;
      zeilen.push(`[${v}]${teile[i]}acrossfade=d=${FX_X}:c1=qsin:c2=qsin[${z}]`);
      v = z;
    }
    if (teile.length === 1) zeilen.push(`${teile[0]}anull[gesamt]`);
    letzter = 'gesamt';
    dauer = schaetzeDauer(dauer, fa, fe, lA, lE);
  }

  const schluss = [];
  // Normalisieren auf einen Standard. Beim Speichern zwei Durchgänge: zuerst messen (e.nurMessen),
  // dann mit den Messwerten (e.messung) genau angleichen.
  const norm = normModus(e);
  if (norm === 'spitze') {
    if (e.nurMessen) schluss.push('volumedetect');
    else if (e.messung) schluss.push(`volume=${zahl(-1 - e.messung.spitze, 2)}dB`);
  } else if (norm) {
    const I = Number(norm);
    if (e.nurMessen) schluss.push(`loudnorm=I=${I}:TP=-1:LRA=11:print_format=json`);
    else if (e.messung) {
      const m = e.messung;
      schluss.push(`loudnorm=I=${I}:TP=-1:LRA=11:measured_I=${m.I}:measured_TP=${m.TP}:measured_LRA=${m.LRA}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true`, `aresample=${SR}:${RS}`);
    } else schluss.push(`loudnorm=I=${I}:TP=-1:LRA=11`, `aresample=${SR}:${RS}`);
  }
  if (e.nurMessen) {
    zeilen.push(`[${letzter}]${schluss.length ? schluss.join(',') : 'anull'}[aus]`);
    return { graph: zeilen.join(';'), dauer };
  }
  // Lautstärke nach dem Angleichen, damit der Regler immer wirkt
  if (e.lautDb) schluss.push(`volume=${zahl(e.lautDb, 2)}dB`);
  // Spitzenbegrenzung auf −1 dBTP (True Peak): vierfach überabgetastet begrenzen, damit auch
  // Spitzen zwischen den Abtastwerten erfasst werden (Rundfunk-/Streaming-Norm)
  schluss.push(`aresample=${SR * 4}:${RS}`, `alimiter=limit=${grenze}:attack=5:release=50:level=false:latency=1`, `aresample=${SR}:${RS}`);
  // Beim Verringern auf 16 Bit: Dithering (dreieckförmig, hochpassgeformt) gegen Verzerrungen in leisen Stellen
  if (bits === 16) schluss.push('aresample=osf=s16:dither_method=triangular_hp');
  zeilen.push(`[${letzter}]${schluss.join(',')}[aus]`);
  return { graph: zeilen.join(';'), dauer };
}

// Dauer nach Tonband-Effekten und Nachklang
function schaetzeDauer(d, fa, fe, lA, lE) {
  const band = (l) => {
    let s = 0;
    for (let i = 0; i < BAND_STUFEN; i++) s += (l / BAND_STUFEN) / (1 - 0.8 * ((i + 0.5) / BAND_STUFEN));
    return s;
  };
  const bandAn = (l) => {
    let s = 0;
    for (let i = 0; i < BAND_STUFEN; i++) s += (l / BAND_STUFEN) / (0.2 + 0.8 * ((i + 0.5) / BAND_STUFEN));
    return s;
  };
  // Anlaufen wird über lA + FX_X berechnet, danach überlappt FX_X mit dem Lied
  if (fa === 'anlaufen') d += bandAn(lA + FX_X) - FX_X - lA;
  if (fe === 'bremse') d += band(lE) - lE;
  if (fe && NACHKLANG[fe]) d += NACHKLANG[fe];
  return d;
}

// Messwerte aus der ffmpeg-Ausgabe lesen (loudnorm als JSON, sonst volumedetect)
function messwerte(txt, norm) {
  if (norm === 'spitze') {
    const m = /max_volume: (-?[\d.]+) dB/.exec(txt);
    return { spitze: m ? Number(m[1]) : -1 };
  }
  const j = /\{[^{}]*"input_i"[^{}]*\}/.exec(txt);
  if (!j) throw new Error('Die Lautheit liess sich nicht messen');
  const d = JSON.parse(j[0]);
  const zahl = (x, ersatz) => (Number.isFinite(Number(x)) ? Number(x) : ersatz);
  return { I: zahl(d.input_i, -70), TP: zahl(d.input_tp, -70), LRA: zahl(d.input_lra, 0), thresh: zahl(d.input_thresh, -70), offset: zahl(d.target_offset, 0) };
}

const FORMATE = {
  // grenze: Spitzenbegrenzung vor dem Kodieren (verlustbehaftet −2,5 dBTP, sonst −1 dBTP)
  mp3: { ext: 'mp3', args: ['-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3'], bild: true, grenze: 0.75 },
  m4a: { ext: 'm4a', args: ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'], bild: true, grenze: 0.7 },
  flac: { ext: 'flac', args: ['-c:a', 'flac', '-sample_fmt', 's32', '-bits_per_raw_sample', '24'], bild: true, bits: 24 },
  wav: { ext: 'wav', args: ['-c:a', 'pcm_s16le'], bild: false, bits: 16 },
  wav24: { ext: 'wav', args: ['-c:a', 'pcm_s24le'], bild: false, bits: 24 },
  ogg: { ext: 'ogg', args: ['-c:a', 'libvorbis', '-q:a', '7'], bild: false, grenze: 0.75 },
};

// Vollständige Argumentliste für ffmpeg
// Vorlauf vor jedem Teil (höchstens 0,5 s, nicht vor den Liedanfang)
function vorlauf(t) { return Math.min(0.5, Math.max(0, t.qa)); }

// Eingänge für ffmpeg: ohne Teile die Lieder selbst, mit Teilen je Teil ein Ausschnitt (-ss/-t)
function eingaben(eingang, e) {
  const liste = Array.isArray(eingang) ? eingang : [eingang];
  const teile = (e.teile || []).filter((t) => t.z - t.q > 0.05);
  if (!teile.length) return liste.flatMap((d) => ['-i', d]);
  return teilPlan(teile, e.uebergang).teile.flatMap((t) => ['-ss', zahl(t.qa - vorlauf(t)), '-t', zahl(vorlauf(t) + t.za - t.qa + 0.05), '-i', liste[t.s || 0] || liste[0]]);
}

// eingang: eine Datei oder eine Liste (erstes Lied = Nummer 0, liefert Titelangaben und Bild)
function ffmpegArgs(eingang, ausgang, e, format, mitBild = true) {
  const f = FORMATE[format] || FORMATE.mp3;
  const { graph, dauer } = baueFilter(e, f.bits || 0, f.grenze || 0.88);
  const args = ['-hide_banner', '-y', ...eingaben(eingang, e), '-filter_complex', graph, '-map', '[aus]'];
  if (mitBild && f.bild) args.push('-map', '0:v?', '-c:v', 'copy', '-disposition:v', 'attached_pic');
  args.push('-map_metadata', '0', ...f.args, ausgang);
  return { args, dauer };
}

module.exports = { teilPlan, teilLaenge, eingaben, messwerte, normModus, baueFilter, basis, uebergangDauer, ffmpegArgs, FORMATE, effektLaenge, NACHKLANG, TEMPO };
