// Erklärvideo als echte Aufnahme: eine sichtbare Maus bedient das Programm wirklich
// (echte Maus-Ereignisse über ks.testMaus), jedes Bild und der Ton des Programms werden aufgenommen.
// Start über test/video-werkzeug/film-aufnehmen.ps1 (setzt window.__film = { lied, ordner, dauern }).
(async () => {
  const k = window.__ks;
  const F = window.__film;
  const $ = (id) => document.getElementById(id);
  const warteEcht = (ms) => new Promise((r) => setTimeout(r, ms));
  // Zügiger erklären (Wunsch 20.12.2026: «ziemlich langsam»): Handlungen und Pausen 25 % kürzer, Stimme wartet echt
  const warte = (ms) => warteEcht(ms * 0.75);
  const marken = [];

  // ---------- Sichtbare Maus ----------
  const css = document.createElement('style');
  css.textContent = `
    #fmaus{position:fixed;left:0;top:0;width:30px;height:30px;z-index:100000;pointer-events:none;
      filter:drop-shadow(0 3px 5px rgba(0,0,0,.6));transform:translate(-3px,-2px)}
    .fwelle{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;z-index:99999;pointer-events:none;
      border:3px solid #ffd34d;animation:fwelle .55s ease-out forwards}
    .fwelle.r{border-color:#ff6b6b}
    @keyframes fwelle{to{transform:scale(3.4);opacity:0}}
    #ftitel{position:fixed;inset:0;z-index:100001;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;
      background:radial-gradient(circle at 50% 40%,#203a3c 0,#16181c 70%);color:#fff;font-family:"Segoe UI";transition:opacity .6s}
    #ftitel img{width:170px;height:170px;filter:drop-shadow(0 18px 40px rgba(34,181,184,.45))}
    #ftitel h1{font-size:58px;margin:0;font-weight:700}
    #ftitel p{font-size:28px;margin:0;color:#b9c2d6}
    #fschritt{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:99998;background:rgba(15,17,22,.92);color:#fff;
      font:600 22px "Segoe UI";padding:8px 22px;border-radius:12px;border:2px solid #22b5b8;box-shadow:0 8px 30px rgba(0,0,0,.6);transition:opacity .3s}`;
  document.head.append(css);
  const maus = document.createElement('div');
  maus.id = 'fmaus';
  maus.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M3 2 L3 20 L8 15.5 L11.5 22.5 L14.5 21 L11 14 L18 14 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  document.body.append(maus);
  let mx = window.innerWidth / 2, my = window.innerHeight / 2;
  const setze = (x, y) => { mx = x; my = y; maus.style.left = x + 'px'; maus.style.top = y + 'px'; };
  setze(mx, my);
  const schritt = document.createElement('div');
  schritt.id = 'fschritt'; schritt.style.opacity = 0;
  document.body.append(schritt);
  const zeigeSchritt = (t) => { schritt.textContent = t; schritt.style.opacity = t ? 1 : 0; };

  const glatt = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
  // Maus fahren; mit taste = gedrückt halten (Ziehen)
  async function fahre(x, y, ms = 700, taste = false) {
    const x0 = mx, y0 = my;
    const d = Math.hypot(x - x0, y - y0);
    ms = Math.max(200, Math.min(ms * 0.8, 200 + d * 0.95));
    const t0 = performance.now();
    for (;;) {
      const u = Math.min(1, (performance.now() - t0) / ms);
      const g = glatt(u);
      setze(x0 + (x - x0) * g, y0 + (y - y0) * g);
      await ks.testMaus('mouseMove', mx, my, taste ? { modifiers: ['leftButtonDown'] } : {});
      if (u >= 1) break;
      await new Promise((r) => requestAnimationFrame(r));
    }
  }
  function welle(rechts) {
    const w = document.createElement('div');
    w.className = 'fwelle' + (rechts ? ' r' : '');
    w.style.left = mx + 'px'; w.style.top = my + 'px';
    document.body.append(w);
    setTimeout(() => w.remove(), 700);
  }
  const mitte = (el) => { const r = (typeof el === 'string' ? $(el) : el).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  async function klick(el, nurZeigen = false) {
    const [x, y] = Array.isArray(el) ? el : mitte(el);
    await fahre(x, y);
    await warte(180);
    welle(false);
    if (!nurZeigen) {
      await ks.testMaus('mouseDown', x, y);
      await warte(70);
      await ks.testMaus('mouseUp', x, y);
    }
    await warte(250);
  }
  async function rechtsklick(x, y) {
    await fahre(x, y);
    await warte(200);
    welle(true);
    await ks.testMaus('mouseDown', x, y, { button: 'right' });
    await warte(60);
    await ks.testMaus('mouseUp', x, y, { button: 'right' });
    await warte(450);
  }
  async function ziehe(x1, y1, x2, y2, ms = 1400) {
    await fahre(x1, y1);
    await warte(150);
    await ks.testMaus('mouseDown', x1, y1);
    await fahre(x2, y2, ms, true);
    await warte(120);
    await ks.testMaus('mouseUp', x2, y2);
    await warte(250);
  }
  // Regler (input range) auf einen Wert ziehen
  async function regler(id, wert) {
    const el = $(id);
    const r = el.getBoundingClientRect();
    const min = Number(el.min), max = Number(el.max);
    const xv = (v) => r.left + 8 + ((v - min) / (max - min)) * (r.width - 16);
    await ziehe(xv(Number(el.value)), r.top + r.height / 2, xv(wert), r.top + r.height / 2, 1100);
  }
  // Menüeintrag im offenen Rechtsklickmenü anklicken
  async function menue(text) {
    const e = [...document.querySelectorAll('.kmenu .e')].find((d) => d.textContent.trim().startsWith(text));
    if (!e) throw new Error('Menüeintrag fehlt: ' + text);
    const [x, y] = mitte(e);
    await fahre(x - 40, y, 600);
    await warte(250);
    welle(false);
    e.click();
    await warte(300);
  }
  const reiter = (name) => document.querySelector(`.tab[data-tab="${name}"]`);
  // Auswahlliste: native Liste lässt sich nicht filmen, darum zeigen und Wert setzen
  async function auswahl(id, wert) {
    await klick(id, true);
    const el = $(id);
    el.value = wert;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.style.outline = '3px solid #ffd34d';
    await warte(900);
    el.style.outline = '';
  }
  // Sprechtext: Zeit merken, Länge abwarten (parallel dazu laufen die Handlungen)
  // Handlungen genau beim gesprochenen Wort (Wortzeiten aus sprechen.mjs → woerter.json).
  // Rückmeldung 20.12.2026: «Erklärung nicht synchron mit dem, was gezeigt wird».
  let aktuell = null;
  const normW = (s) => String(s).replace(/[«»„“".,!?:;]/g, '').toLowerCase();
  async function bis(wort, vorher = 0.15) {
    const liste = (F.woerter || {})[aktuell.id] || [];
    const i = liste.findIndex((w, j) => j >= aktuell.pos && normW(w[0]) === normW(wort));
    if (i < 0) { console.warn('Wort fehlt: ' + wort + ' in ' + aktuell.id); return; }
    aktuell.pos = i + 1;
    const ziel = aktuell.start + (liste[i][1] - vorher) * 1000;
    if (ziel > Date.now()) await warteEcht(ziel - Date.now());
  }
  async function sag(id, handlungen, nach = 500) {
    aktuell = { id, start: Date.now(), pos: 0 };
    marken.push([id, aktuell.start]);
    const d = (F.dauern[id] || 3) * 1000;
    await Promise.all([warteEcht(d + nach * 0.75), handlungen ? handlungen() : null]);
  }
  function titel(h, p) {
    const t = document.createElement('div');
    t.id = 'ftitel';
    t.innerHTML = '<img src="logo.svg"><h1></h1><p></p>';
    t.querySelector('h1').textContent = h;
    t.querySelector('p').textContent = p;
    document.body.append(t);
    return t;
  }
  const streifen = () => $('streifen');
  const clipLage = (i) => {
    const sv = streifen();
    const b = sv.getBoundingClientRect();
    const o = k.streifenLayout(sv.clientWidth).r[i];
    return { x: b.left + sv.clientLeft + o.x, y: b.top + sv.clientTop + o.y, b: o.b, hh: o.hh };
  };

  // ---------- Aufnahme starten: Bilder und Ton des Programms ----------
  const dest = k.ton.ctx.createMediaStreamDestination();
  k.ton.limiter.connect(dest);
  const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
  const stuecke = [];
  rec.ondataavailable = (e) => e.data.size && stuecke.push(e.data);
  let tonStart = 0;
  const gestartet = new Promise((r) => { rec.onstart = () => { tonStart = Date.now(); r(); }; });
  if (k.ton.ctx.state !== 'running') await k.ton.ctx.resume();
  const t0 = await ks.testFilm(true, F.ordner + 'bilder');
  rec.start(1000);
  await gestartet;

  // ---------- 1 Titel ----------
  let t = titel('Schneiden, zusammensetzen, speichern', 'Nicole schneidet den Song – so geht’s');
  await warte(800);
  await sag('s01', null, 300);
  t.style.opacity = 0; await warte(650); t.remove();

  // ---------- 2 Öffnen ----------
  zeigeSchritt('1  Lied öffnen');
  await sag('s02', async () => {
    await bis('Öffnen');
    await klick('oeffnen', true);
    await bis('wähle');
    await k.laden(F.lied);
    await bis('Welle');
    await fahre(...mitte('welle'), 700);
  });
  const dauer = k.quellen[0].dauer;
  const welleX = (s, d = dauer, z = null) => { const r = $('welle').getBoundingClientRect(); const [a, b] = z || [0, d]; return r.left + ((s - a) / (b - a)) * r.width; };
  const welleY = () => { const r = $('welle').getBoundingClientRect(); return r.top + r.height * 0.55; };

  // ---------- 3 Anhören ----------
  zeigeSchritt('2  Hineinhören');
  await sag('s03', async () => {
    await bis('grünen');
    await klick('play');
    // auf die Taktzahlen oben in der Welle zeigen
    const r = $('welle').getBoundingClientRect();
    await bis('Zahlen');
    await fahre(r.left + r.width * 0.3, r.top + 14, 700);
    await bis('Takte');
    await fahre(r.left + r.width * 0.45, r.top + 14, 700);
    await bis('rasten');
    await fahre(...mitte('rasterAn'), 700);
  }, 1500);
  await klick('play');

  // ---------- K1 Lied kürzen: Ablauf vorschlagen (1.6.0) ----------
  zeigeSchritt('Lied kürzen: «Ablauf vorschlagen»');
  await sag('k1', async () => {
    await bis('kürzen');
    await fahre(...mitte('zielLaenge'), 800);
    await bis('Länge');
    await auswahl('zielLaenge', '120');
    await bis('klicke');
    await klick('ablaufVorschlag');
    await bis('farbig');
    { const r = $('welle').getBoundingClientRect(); await fahre(r.left + r.width * 0.35, r.top + 29, 800); await warte(500); await fahre(r.left + r.width * 0.6, r.top + 29, 900); }
    await bis('Eins');
    { const c = clipLage(1); await fahre(c.x + 4, c.y + c.hh / 2, 800); }
    await bis('Anderer');
    await klick('ablaufAnders');
    await bis('Ganzes');
    await klick('aufloesen');
  });

  // ---------- 4 Erster Teil ----------
  zeigeSchritt('3  Anfang markieren  →  «＋ In Montage»');
  await sag('s04', async () => {
    await bis('Ziehe');
    // von rechts nach links ziehen: links liegt der grüne Anfangsgriff
    await ziehe(welleX(92), welleY(), welleX(0.2), welleY(), 2400);
    await bis('klickst');
    await klick('alsTeil');
    await bis('Unten');
    await fahre(clipLage(0).x + clipLage(0).b / 2, clipLage(0).y + 40, 800);
  });

  // ---------- 5 Zweiter Teil ----------
  zeigeSchritt('4  Fortsetzung markieren  →  «＋ In Montage»');
  await sag('s05', async () => {
    await bis('markierst');
    await ziehe(welleX(122), welleY(), welleX(200), welleY(), 2200);
    await bis('wieder');
    await klick('alsTeil');
  });

  // ---------- 6 Passend ----------
  zeigeSchritt('Automatisch im Takt geschnitten');
  await sag('s06', async () => {
    await bis('Eins');
    const c = clipLage(1);
    await fahre(c.x, c.y + c.hh / 2, 800);
  });

  // ---------- 7 Rechtsklick, Übergang anhören ----------
  zeigeSchritt('Rechtsklick wie in WaveLab');
  await sag('s07', async () => {
    await bis('Rechtsklick');
    const c = clipLage(1);
    await rechtsklick(c.x + Math.min(160, c.b / 3), c.y + c.hh * 0.62);
    await bis('wählst');
    await menue('Übergang zum vorherigen Clip anhören');
  }, 200);
  await warte(8500);
  await klick('play');

  // ---------- W1 Zweites Lied öffnen ----------
  zeigeSchritt('5  Zweites Lied: «＋ Weiteres Lied»');
  await sag('w1', async () => {
    await bis('Weiteres');
    await klick(document.querySelector('.reiter.plus'), true);
    await bis('wähle');
    await k.weiteresLied(F.lied2);
    await bis('B');
    const rb = [...document.querySelectorAll('.reiter')].find((b) => b.textContent.includes('B'));
    if (rb) await fahre(...mitte(rb), 700);
    await bis('erste');
    const ra = [...document.querySelectorAll('.reiter')].find((b) => b.textContent.trim().startsWith('A'));
    if (ra) await fahre(...mitte(ra), 700);
  });
  const dauerB = k.quellen[1].dauer;

  // ---------- Z1 Zoomen mit dem Mausrad (1.5.1) ----------
  zeigeSchritt('Zoomen: am Mausrad drehen');
  await sag('z1', async () => {
    await bis('Mausrad');
    const x = welleX(165, dauerB), y = welleY();
    await fahre(x, y, 700);
    for (let i = 0; i < 7; i++) { await ks.testMaus('mouseWheel', x, y, { deltaY: 120 }); await warteEcht(260); }
    await bis('Leiste');
    { const b = $('zoomBahn').getBoundingClientRect(); await fahre(b.left + b.width * 0.68, b.top + b.height / 2, 800); }
    await bis('Ganzes');
    await klick('zoomGanz', true);
  });

  // ---------- W2 Stück aus dem zweiten Lied einfügen ----------
  zeigeSchritt('6  Stück aus Lied B  →  «＋ In Montage»');
  await sag('w2', async () => {
    // Ausschnitt so legen, dass der ganze Refrain (2:30–3:00) sichtbar ist
    if (k.quellen[1].zoom) k.zoomSetzen(143, 187);
    await bis('Markiere');
    // von rechts nach links ziehen (links liegt der Anfangsgriff)
    await ziehe(welleX(180, dauerB, k.quellen[1].zoom), welleY(), welleX(150, dauerB, k.quellen[1].zoom), welleY(), 2200);
    await bis('klicke');
    await klick('alsTeil');
    await bis('Spur');
    if (k.quellen[1].zoom) $('zoomGanz').click();
    const c = clipLage(k.E.teile.length - 1);
    await fahre(c.x + c.b / 2, c.y + c.hh / 2, 800);
  });

  // ---------- W3 Verschieben, zurück und wieder in die Mitte ----------
  zeigeSchritt('Verschieben: in der Mitte packen und ziehen');
  await sag('w3', async () => {
    await bis('verschiebst');
    const c = clipLage(k.E.teile.length - 1), z = clipLage(1);
    await ziehe(c.x + c.b / 2, c.y + c.hh * 0.4, z.x + 20, c.y + c.hh * 0.4, 2000);
    await bis('Pfeil');
    await klick('rueck');
    // wieder in die Mitte legen – dort bleibt es (Wunsch 20.12.2026)
    await bis('legen');
    const c2 = clipLage(k.E.teile.length - 1), z2 = clipLage(1);
    await ziehe(c2.x + c2.b / 2, c2.y + c2.hh * 0.4, z2.x + 20, c2.y + c2.hh * 0.4, 1800);
  });

  // ---------- W4 Übergang ins zweite Lied anhören ----------
  zeigeSchritt('Übergang ins zweite Lied anhören');
  await sag('w4', async () => {
    const c = clipLage(1);
    await rechtsklick(c.x + Math.min(120, c.b / 3), c.y + c.hh * 0.62);
    await menue('Übergang zum vorherigen Clip anhören');
  }, 200);
  await warte(9000);
  await klick('play');

  // ---------- 8 Einblenden ----------
  zeigeSchritt('7  Einblenden');
  await sag('s08', async () => {
    await bis('Reiter');
    await klick(reiter('blenden'));
    await bis('ziehst');
    await regler('ein', 3);
  });

  // ---------- 9 Ausblenden mit Hall ----------
  zeigeSchritt('8  Ausblenden mit Hall');
  await sag('s09', async () => {
    await bis('ziehst');
    await regler('aus', 8);
    await bis('Hall');
    await klick(document.querySelector('#fxEnde [data-fx="hall"]'));
  }, 200);
  await klick(reiter('bearbeiten'));
  await klick('endeHoeren');
  await warte(13000);
  await klick('play');

  // ---------- 10 Kurvenform ----------
  zeigeSchritt('Form der Blende: Rechtsklick auf die Blende');
  await sag('s10', async () => {
    const c = clipLage(k.E.teile.length - 1);
    await bis('Rechtsklick');
    await rechtsklick(c.x + c.b - 9, c.y + c.hh * 0.4);
    await bis('Logarithmisch');
    await menue('Logarithmisch');
    await bis('Kurve');
    await fahre(c.x + c.b - 60, c.y + 30, 700);
  });

  // ---------- 11 Tempo ----------
  zeigeSchritt('9  Tempo');
  await sag('s11', async () => {
    await bis('Reiter');
    await klick(reiter('klang'));
    await bis('hier');
    await regler('tempo', 105);
  }, 300);
  await k.tempoVorbereiten();
  await klick('play');
  await warte(7000);
  await klick('play');

  // ---------- 12 Lautstärke ----------
  zeigeSchritt('10  Lautstärke');
  await sag('s12', async () => {
    await bis('Regler');
    await regler('laut', 3);
    await bis('leiser');
    await regler('laut', 0);
  });

  // ---------- 13 Normalisieren ----------
  zeigeSchritt('11  Normalisieren');
  await sag('s13', async () => {
    await bis('Reiter');
    await klick(reiter('lautheit'));
    await bis('Streaming');
    await auswahl('normalisieren', '-14');
  });

  // ---------- 14 Rendern ----------
  zeigeSchritt('12  Rendern = fertiges Lied speichern');
  await sag('s14', async () => {
    await bis('Reiter');
    await klick(reiter('rendern'));
    await bis('Vorlage');
    await fahre(...mitte('vorlageSpeichern'), 700);
    await bis('Format');
    await auswahl('format', 'wav24');
    await bis('Speichern');
    await klick('speichern', true);
  });
  // Wirklich speichern, aber im Hintergrund (sonst steht das Bild still, bis die Datei fertig ist)
  const speichern = k.speichernNach(F.ordner + 'ergebnis.wav', 'wav24');

  // ---------- 15 Schluss ----------
  zeigeSchritt('');
  t = titel('Viel Spass, Nicole!', 'Rückgängig: Strg + Z');
  t.style.opacity = 0; await warte(50); t.style.opacity = 1;
  await sag('s15', null, 1500);

  // ---------- Aufnahme beenden ----------
  const ende = Date.now();
  rec.stop();
  await new Promise((r) => { rec.onstop = r; });
  const blob = new Blob(stuecke, { type: 'audio/webm' });
  await ks.testDatei(F.ordner + 'programmton.webm', new Uint8Array(await blob.arrayBuffer()));
  const bilder = await ks.testFilm(false);
  const zeiten = { t0, tonStart, marken, ende };
  await ks.testDatei(F.ordner + 'zeiten.json', new TextEncoder().encode(JSON.stringify(zeiten)));
  // Datei wirklich fertig speichern lassen (höchstens 3 Minuten warten)
  const gespeichert = await Promise.race([speichern.then(() => 'ja', (e) => 'Fehler ' + e.message), warte(180000).then(() => 'Zeit um')]);
  return { bilder, ton: blob.size, marken: marken.length, gespeichert };
})();
