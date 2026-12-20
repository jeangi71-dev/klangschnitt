// Läuft im Programmfenster: Montage mit zwei Liedern, Kurven, Rechtsklickmenüs.
(async () => {
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const k = window.__ks;
  const log = [];
  const ordner = 'C:/Users/Admin/Projekte/klangschnitt/test-out/';
  await k.laden(ordner + 'takt-120.mp3');
  k.E.marken = [{ s: 0, a: 2, b: 10, nr: ++k.E.zaehler }, { s: 0, a: 14, b: 22, nr: ++k.E.zaehler }];
  k.alles();
  document.getElementById('alsTeil').click();
  await k.weiteresLied(ordner + 'takt-100.mp3');
  k.E.marken = [{ s: 1, a: 4.5, b: 14, nr: ++k.E.zaehler }];
  k.alles();
  document.getElementById('alsTeil').click();
  await warte(400);
  // Blenden und Kurven
  const setze = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); el.dispatchEvent(new Event('change')); };
  setze('ein', '3'); setze('aus', '5');
  setze('kurveEin', 'log'); setze('kurveAus', 'expplus'); setze('kurveUeber', 'wurzel');
  log.push(`Kurven: ${k.E.kurveEin}/${k.E.kurveAus}/${k.E.kurveUeber}, Blenden ${k.E.einblenden}/${k.E.ausblenden}`);
  // Rechtsklick auf den zweiten Clip (untere Hälfte = «Aktiver Clip»)
  const sv = document.getElementById('streifen');
  const box = sv.getBoundingClientRect();
  const r = k.streifenLayout(sv.clientWidth).r;
  const o = r[1];
  sv.dispatchEvent(new MouseEvent('contextmenu', { clientX: box.left + o.x + o.b / 2, clientY: box.top + o.y + o.hh * 0.75, bubbles: true }));
  await warte(200);
  const menue = document.querySelector('.kmenu');
  log.push(`Menü: ${menue ? menue.querySelector('.titel').textContent + ' · ' + menue.querySelectorAll('.e').length + ' Einträge' : 'keins'}`);
  // Rechtsklick in die obere Hälfte und Untermenü öffnen
  sv.dispatchEvent(new MouseEvent('contextmenu', { clientX: box.left + o.x + o.b / 2, clientY: box.top + o.y + 25, bubbles: true }));
  await warte(150);
  const m2 = document.querySelector('.kmenu');
  const ueber = [...m2.querySelectorAll('.e')].find((e) => e.textContent.includes('Crossfade-Kurve'));
  ueber.dispatchEvent(new MouseEvent('mouseenter'));
  await warte(150);
  log.push(`Untermenüs offen: ${document.querySelectorAll('.kmenu').length}`);
  // Speichern mit den neuen Kurven
  const ziel = ordner + 'ui-montage.wav';
  await k.speichernNach(ziel, 'wav');
  log.push(`gespeichert: ${ziel}`);
  return log;
})();
