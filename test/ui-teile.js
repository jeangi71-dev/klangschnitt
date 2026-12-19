// Läuft im Programmfenster: Teile markieren, ein zweites Lied dazunehmen, neu zusammensetzen, abspielen, speichern.
(async () => {
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const k = window.__ks;
  const log = [];
  const ordner = 'C:/Users/Admin/Projekte/klangschnitt/test-out/';
  const klick = (id) => document.getElementById(id).click();
  await k.laden(ordner + 'testlied.mp3');
  // Zwei Markierungen im Hauptlied
  k.E.marken = [{ s: 0, a: 5, b: 12, nr: ++k.E.zaehler }, { s: 0, a: 20, b: 30, nr: ++k.E.zaehler }];
  k.alles();
  klick('alsTeil');
  log.push(`Teile nach «Als Teil»: ${k.E.teile.length}, Marken: ${k.E.marken.length}`);
  // Zweites Lied, Teil daraus einfügen
  await k.weiteresLied(ordner + 'testlied-b.mp3');
  log.push(`Lieder offen: ${k.quellen.length}`);
  k.E.marken = [{ s: 1, a: 2, b: 8, nr: ++k.E.zaehler }];
  k.alles();
  klick('alsTeil');
  log.push(`Teile: ${k.E.teile.map((t) => `${'AB'[t.s]}${t.q}-${t.z}`).join(', ')}`);
  // Doppeln und Übergang
  document.getElementById('uebergang').value = '1';
  document.getElementById('uebergang').dispatchEvent(new Event('change'));
  log.push(`Neue Länge: ${document.getElementById('neueLaenge').textContent}`);
  // Normalisieren
  const n = document.getElementById('normalisieren'); n.value = '-14'; n.dispatchEvent(new Event('change'));
  await k.spielen(0);
  await warte(1200);
  log.push(`spielt: ${k.ton.laeuft}, Position im Ergebnis ${k.kopfA.toFixed(2)} s`);
  k.pause();
  // Rückgängig und wieder vorwärts prüfen
  const vor = k.E.teile.length;
  klick('rueck');
  log.push(`Rückgängig: ${vor} → ${k.E.teile.length} Teile`);
  // Wieder herstellen für Speichern
  k.E.teile.push({ s: 1, q: 2, z: 8, nr: 99 });
  k.alles();
  // Anfang/Ende eines Teils verschieben (Knöpfe und Ziehen in der Leiste)
  const sv = document.getElementById('streifen');
  const box = sv.getBoundingClientRect();
  sv.dispatchEvent(new PointerEvent('pointerdown', { clientX: box.left + 200, clientY: box.top + 30, pointerId: 1, bubbles: true }));
  sv.dispatchEvent(new PointerEvent('pointerup', { clientX: box.left + 200, clientY: box.top + 30, pointerId: 1, bubbles: true }));
  const q0 = k.E.teile[0].q;
  document.querySelector('[data-rand="q:0.05"]').click();
  document.querySelector('[data-rand="q:0.05"]').click();
  log.push(`Teil 1 Anfang ${q0} → ${k.E.teile[0].q.toFixed(2)}, Anzeige ${document.getElementById('teilQ').textContent}`);
  const z0 = k.E.teile[0].z;
  const rechts = box.left + 4 + (sv.clientWidth > 0 ? 0 : 0);
  // rechten Rand des ersten Teils suchen und 40 px nach links ziehen
  let xr = 0; for (let x = 60; x < 600; x++) { sv.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + x, clientY: box.top + 30, bubbles: true })); if (sv.style.cursor === 'ew-resize' && x > 100) { xr = x; break; } }
  sv.dispatchEvent(new PointerEvent('pointerdown', { clientX: box.left + xr, clientY: box.top + 30, pointerId: 1, bubbles: true }));
  sv.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + xr - 40, clientY: box.top + 30, pointerId: 1, bubbles: true }));
  sv.dispatchEvent(new PointerEvent('pointerup', { clientX: box.left + xr - 40, clientY: box.top + 30, pointerId: 1, bubbles: true }));
  log.push(`Teil 1 Ende gezogen (Rand bei ${xr} px): ${z0} → ${k.E.teile[0].z.toFixed(2)}`);
  document.getElementById('einrasten').click();
  log.push(`Auf Takt: ${k.E.teile.map((t) => `${t.q.toFixed(2)}-${t.z.toFixed(2)}`).join(', ')}`);
  document.getElementById('teileLaut').click();
  log.push(`Gleich laut: ${k.E.teile.map((t) => t.g).join(' / ')} dB · Meldung: ${document.getElementById('toast').textContent}`);
  await warte(600);
  const r = await k.speichernNach(ordner + 'ui-teile.mp3', 'mp3');
  log.push('gespeichert: ' + r);
  return log;
})();
