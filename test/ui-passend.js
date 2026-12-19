// Läuft im Programmfenster: Teile aus zwei Liedern mit anderem Takt automatisch passend einfügen.
(async () => {
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const k = window.__ks;
  const log = [];
  const ordner = 'C:/Users/Admin/Projekte/klangschnitt/test-out/';
  const klick = (id) => document.getElementById(id).click();
  await k.laden(ordner + 'takt-120.mp3');
  document.getElementById('autoPassend').checked = true;
  k.E.marken = [{ s: 0, a: 4.13, b: 12.2, nr: ++k.E.zaehler }, { s: 0, a: 20.07, b: 28.3, nr: ++k.E.zaehler }];
  k.alles();
  klick('alsTeil');
  await k.weiteresLied(ordner + 'takt-100.mp3');
  log.push(`Takt A ${k.liedBpm(0).toFixed(1)}, Takt B ${k.liedBpm(1).toFixed(1)} Schläge/min`);
  k.waehlen(0);
  k.E.marken = [{ s: 1, a: 22.1, b: 30, nr: ++k.E.zaehler }];
  k.alles();
  klick('alsTeil');
  log.push('Meldung: ' + document.getElementById('toast').textContent);
  log.push('Teile: ' + k.E.teile.map((t) => `${'AB'[t.s]} ${t.q.toFixed(2)}-${t.z.toFixed(2)} Tempo ${t.f || 1} ${t.g || 0} dB`).join(' | '));
  log.push(`Länge ${k.rohLaenge().toFixed(2)} s = Summe ${k.E.teile.reduce((s, t) => s + (t.z - t.q) / (t.f || 1), 0).toFixed(2)} s`);
  await k.spielen(0);
  await warte(1500);
  log.push(`spielt: ${k.ton.laeuft}, Position ${k.kopfA.toFixed(2)} s`);
  k.pause();
  const r = await k.speichernNach(ordner + 'ui-passend.wav', 'wav');
  log.push('gespeichert: ' + r);
  return log;
})();
