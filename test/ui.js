// Läuft im Programmfenster: Laden, Schneiden, Effekte, Tempo, Abspielen, Speichern.
(async () => {
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const k = window.__ks;
  const log = [];
  const pfad = location.href.includes('file:') ? decodeURIComponent(new URL('../test-out/testlied.mp3', location.href).pathname.slice(1)) : '';
  const t0 = performance.now();
  await k.laden(pfad);
  log.push(`geladen in ${Math.round(performance.now() - t0)} ms, Dauer ${k.datei.dauer.toFixed(2)} s`);
  k.schneiden('stille');
  log.push(`Stille: ${k.E.start.toFixed(2)} – ${k.E.ende.toFixed(2)}`);
  document.querySelector('#fxEnde [data-fx=echo]').click();
  const ein = document.getElementById('ein'); ein.value = 3; ein.dispatchEvent(new Event('input'));
  const aus = document.getElementById('aus'); aus.value = 5; aus.dispatchEvent(new Event('input'));
  const tempo = document.getElementById('tempo'); tempo.value = 110; tempo.dispatchEvent(new Event('input')); tempo.dispatchEvent(new Event('change'));
  const t1 = performance.now();
  await k.tempoVorbereiten();
  log.push(`Tempo 110 % berechnet in ${Math.round(performance.now() - t1)} ms, gestreckt: ${k.gestreckt.has(1.1)}`);
  await k.spielen(10);
  await warte(1500);
  const pos = k.ton.position();
  log.push(`spielt: ${k.ton.laeuft}, Position ${pos && pos.toFixed(2)} s (erwartet ~11.4)`);
  k.pause();
  const ziel = pfad.replace('testlied.mp3', 'ui-ergebnis.mp3');
  const r = await k.speichernNach(ziel, 'mp3');
  log.push('gespeichert: ' + r);
  return log;
})();
