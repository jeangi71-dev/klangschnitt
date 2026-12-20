(async () => {
  const k = window.__ks; const w = (ms) => new Promise((r) => setTimeout(r, ms));
  await k.laden('C:/Users/Admin/Projekte/klangschnitt/test-out/takt-120.mp3');
  await k.weiteresLied('C:/Users/Admin/Projekte/klangschnitt/test-out/takt-100.mp3');
  k.E.marken = [{ s: 1, a: 4.5, b: 14, nr: ++k.E.zaehler }]; k.alles(); document.getElementById('alsTeil').click(); await w(300);
  const sv = document.getElementById('streifen'); const box = sv.getBoundingClientRect(); const L = k.streifenLayout(sv.clientWidth);
  let info = '';
  sv.addEventListener('pointerdown', (e) => { info = `offset ${e.offsetX},${e.offsetY} button ${e.button}`; }, true);
  const x = box.left + sv.clientLeft + 20, y = box.top + sv.clientTop + 24 + L.spurH + 52; await ks.testMaus('mouseMove', x, y); await ks.testMaus('mouseDown', x, y); await ks.testMaus('mouseUp', x, y); await w(300);
  await k.speichernNach('C:/Users/Admin/Projekte/klangschnitt/test-out/ms.wav', 'wav'); const p = Ton.teilPlan(k.E.teile, k.E.uebergang); return ['B ab ' + p.an[1].toFixed(2), info, 'spurH ' + L.spurH, 'stumm ' + JSON.stringify(k.E.stumm), 'teile ' + k.E.teile.length];
})();


