// Zwei musikähnliche Beispiellieder fürs Erklärvideo (selbst erzeugt, keine fremde Musik)
const { execFileSync } = require('child_process');
const FF = require('ffmpeg-static');
const out = process.argv[2];
function lied(datei, P, grund, dauer, teile) {
  const zeit = teile.map(([a, b, v]) => `gte(t,${a})*lt(t,${b})*${v}`).join('+');
  const eins = `(0.45+0.55*eq(mod(floor(t/${P}),4),0))`;
  const kick = `0.55*sin(2*PI*52*t)*exp(-28*mod(t,${P}))*${eins}*gte(t,${teile[1][0]})`;
  const hat = `0.05*(random(0)-0.5)*exp(-70*mod(t+${P / 2},${P}))*gte(t,${teile[2][0]})`;
  const ton = (f) => `sin(2*PI*${f}*t)`;
  const akk = `if(lt(mod(t,${16 * P}),${8 * P}),1,0.75)`;
  const pad = `0.09*(${ton(grund * 4)}*1+${ton(grund * 5)}*${akk}+${ton(grund * 6)})`;
  const bass = `0.22*sin(2*PI*${grund}*${akk}*t)*(0.6+0.4*exp(-6*mod(t,${P})))`;
  const expr = `0.42*(${zeit})*(${kick}+${hat}+${pad}+${bass})`.replace(/,/g, '\\,');
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=44100:d=${dauer}`,
    '-af', 'volume=10dB', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', datei]);
}
lied(out + '/Sommerhit.mp3', 0.5, 55, 64, [[2, 10, 0.35], [10, 30, 0.6], [30, 50, 1], [50, 58, 0.7], [58, 62, 0.3]]);
lied(out + '/Partymix.mp3', 0.6, 65.4, 48, [[1, 6, 0.4], [6, 24, 0.75], [24, 42, 1], [42, 47, 0.5]]);
