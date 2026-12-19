// Erklärvideo: führt das Programm Schritt für Schritt vor und nimmt je Schritt ein Bild auf.
// Start: electron . --test-video=1 --test-js=test/video.js  (Bilder und texte.json in test-out/video)
(async () => {
  const k = window.__ks;
  const $ = (id) => document.getElementById(id);
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const ordner = 'C:/Users/Admin/Projekte/klangschnitt/test-out/video/';
  const css = document.createElement('style');
  css.textContent = `
    #vk{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:rgba(12,14,20,.94);color:#fff;
      font:600 30px "Segoe UI";padding:16px 34px;border-radius:16px;border:2px solid #4f8cff;max-width:82%;
      text-align:center;z-index:9999;box-shadow:0 12px 50px rgba(0,0,0,.7);line-height:1.35}
    #vk small{display:block;font:400 21px "Segoe UI";color:#b9c2d6;margin-top:4px}
    .vring{position:fixed;border:4px solid #ffd34d;border-radius:12px;z-index:9998;pointer-events:none;
      box-shadow:0 0 0 7px rgba(255,211,77,.22),0 0 34px rgba(255,211,77,.65)}
    #vtitel{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;
      background:radial-gradient(circle at 50% 40%,#2a2f52 0,#14161b 70%);color:#fff;font-family:"Segoe UI"}
    #vtitel img{width:190px;height:190px;filter:drop-shadow(0 18px 40px rgba(79,140,255,.45))}
    #vtitel h1{font-size:64px;margin:0;font-weight:700}
    #vtitel p{font-size:30px;margin:0;color:#b9c2d6}`;
  document.head.append(css);
  const vk = document.createElement('div');
  vk.id = 'vk';
  document.body.append(vk);
  const szenen = [];
  let nr = 0;

  // Bereich in der Wellenform (Zeit von…bis im angezeigten Lied)
  const wellenBereich = (t0, t1, dauer) => {
    const r = $('welle').getBoundingClientRect();
    return { left: r.left + (t0 / dauer) * r.width, top: r.top, width: Math.max(14, ((t1 - t0) / dauer) * r.width), height: r.height };
  };
  function ringe(ziele) {
    for (const z of ziele) {
      const r = typeof z === 'string' ? $(z).getBoundingClientRect() : z;
      const d = document.createElement('div');
      d.className = 'vring';
      Object.assign(d.style, { left: r.left - 8 + 'px', top: r.top - 8 + 'px', width: r.width + 16 + 'px', height: r.height + 16 + 'px' });
      document.body.append(d);
    }
  }
  async function bild(titel, unter, sprecher, ziele = []) {
    vk.hidden = !titel;
    vk.innerHTML = '';
    vk.append(titel || '');
    if (unter) { const s = document.createElement('small'); s.textContent = unter; vk.append(s); }
    k.alles();
    await warte(350);
    ringe(ziele);
    await warte(250);
    const datei = `${ordner}szene-${String(++nr).padStart(2, '0')}.png`;
    await ks.testBild(datei);
    szenen.push({ datei, sprecher });
    document.querySelectorAll('.vring').forEach((d) => d.remove());
  }
  function titelKarte(h, p) {
    const t = document.createElement('div');
    t.id = 'vtitel';
    t.innerHTML = '<img src="logo.svg"><h1></h1><p></p>';
    t.querySelector('h1').textContent = h;
    t.querySelector('p').textContent = p;
    document.body.append(t);
    return t;
  }

  // 1 Titel
  let t = titelKarte('Aus Stücken ein neues Lied', 'Nicole schneidet den Song – so geht’s');
  await bild('', '', 'Willkommen bei Nicole schneidet den Song. Ich zeige dir, wie du aus mehreren Stücken ein neues Lied machst, das flüssig klingt wie aus einem Guss, mit schönem Anfang und Schluss.');
  t.remove();

  // 2 Öffnen
  await k.laden(ordner + 'Sommerhit.mp3');
  const dA = k.quellen[0].dauer;
  await bild('1. Lied öffnen', '«Öffnen» oder Datei ins Fenster ziehen',
    'Öffne zuerst dein Lied mit Öffnen, oder zieh die Datei einfach ins Fenster. Oben siehst du die Wellenform. Mit der Leertaste spielst du ab.', ['oeffnen', 'welle']);

  // 3 Raster
  await bild('Das Takt-Raster', 'Die Nummern zeigen jeden Taktanfang – die «Eins»',
    'Das Programm erkennt den Takt. Die Nummern zeigen den Anfang jedes Takts, die Eins. Darauf rasten deine Schnitte ein, darum passen die Stücke später im Rhythmus.', ['rasterAn', wellenBereich(0, dA, dA)]);

  // 4 Erstes Stück
  k.E.marken = [{ s: 0, a: 2, b: 10, nr: ++k.E.zaehler }];
  await bild('2. Erstes Stück markieren', 'Mit der Maus über die Wellenform ziehen',
    'Jetzt suchst du die Stücke aus. Ziehe mit der Maus über das erste Stück, hier das Intro.', [wellenBereich(2, 10, dA)]);
  $('alsTeil').click();
  await bild('«＋ Als Teil übernehmen»', 'Das Stück kommt unten in die Teile-Leiste',
    'Drücke Als Teil übernehmen. Das Stück erscheint unten in der Teile-Leiste. Daraus entsteht dein neues Lied, von links nach rechts.', ['alsTeil', 'streifen']);

  // 5 Mehrere Stücke
  k.E.marken = [{ s: 0, a: 30, b: 38, nr: ++k.E.zaehler }, { s: 0, a: 10, b: 16, nr: ++k.E.zaehler }];
  await bild('3. Mehrere Stücke auf einmal', 'Strg-Taste halten und weitere Stücke ziehen',
    'Mit gedrückter Steuerungstaste markierst du mehrere Stücke nacheinander, zum Beispiel den Refrain und eine Strophe. Ein Druck auf Plus, und alle kommen in die Leiste.', [wellenBereich(30, 38, dA), wellenBereich(10, 16, dA)]);
  $('alsTeil').click();
  await warte(400);

  // 6 Zweites Lied
  await k.weiteresLied(ordner + 'Partymix.mp3');
  const dB = k.quellen[1].dauer;
  await bild('4. Stücke aus einem anderen Lied', '«＋ Weiteres Lied» – oben wechselst du zwischen A und B',
    'Auch ein zweites Lied kann mitspielen. Öffne es mit Weiteres Lied. Oben wechselst du zwischen Lied A und Lied B.', ['quellen', wellenBereich(0, dB, dB)]);
  k.waehlen(1);
  k.E.marken = [{ s: 1, a: 24, b: 33.6, nr: ++k.E.zaehler }];
  await bild('Stück aus Lied B markieren', 'Zum Beispiel den Refrain des zweiten Lieds',
    'Markiere das Stück aus Lied B, hier seinen Refrain, und drücke wieder Als Teil übernehmen.', [wellenBereich(24, 33.6, dB), 'alsTeil']);
  $('alsTeil').click();
  await warte(600);

  // 7 Passend
  await bild('5. Automatisch flüssig', 'Schnitt auf der Eins · gleiches Tempo · gleich laut · keine Lücke',
    'Jetzt passiert das Wichtigste von selbst: Das Programm schneidet jedes Stück auf der Eins, gleicht das Tempo von Lied B an Lied A an, ohne die Tonhöhe zu ändern, macht alle Stücke gleich laut, und zwischen den Stücken entsteht keine Lücke.', ['streifen', 'autoPassend']);
  await bild('Weiche Übergänge', '«Übergang»: Hart oder weich überblenden · «✨ Passend machen» jederzeit',
    'An jeder Schnittstelle wird weich überblendet. Wie lange, stellst du bei Übergang ein, von hart bis zwei Sekunden. Hast du etwas verändert, macht Passend machen alles wieder stimmig.', ['uebergang', 'passend']);

  // 8 Reihenfolge: Intro, Strophe, Refrain A, Refrain B, Refrain A
  const finde = (s, um) => k.E.teile.find((x) => (x.s || 0) === s && Math.abs(x.q - um) < 1.5);
  const intro = finde(0, 2), strophe = finde(0, 10), refA = finde(0, 30), refB = finde(1, 24);
  k.E.teile.splice(0, k.E.teile.length, intro, strophe, refA, refB);
  k.waehlen(2);
  $('doppeln').click();
  await warte(200);
  const kopie = k.E.teile.splice(3, 1)[0];
  k.E.teile.push(kopie);
  $('passend').click();
  await warte(500);
  k.waehlen(4);
  await bild('6. Reihenfolge bauen', 'Teile mit der Maus verschieben · «Doppeln» wiederholt einen Teil',
    'Die Reihenfolge baust du in der Leiste: Teile einfach mit der Maus verschieben. Hier: Intro, Strophe, Refrain, der Refrain aus Lied B, und mit Doppeln noch einmal der erste Refrain zum Schluss.', ['streifen', 'doppeln']);

  // 9 Anpassen und anhören
  k.waehlen(3);
  await bild('7. Feinschliff', 'Rand ziehen oder ‹ › · «▶ Anhören» spielt den Übergang',
    'Klicke einen Teil an. Seinen Anfang und sein Ende verschiebst du am Rand oder ganz fein mit den Pfeilen. Mit Anhören hörst du genau den Übergang zum vorherigen Teil.', ['randzeile']);

  // 10 Herausschneiden
  k.waehlen(1);
  k.E.marken = [{ s: 0, a: 12, b: 14, nr: ++k.E.zaehler }];
  k.alles();
  await bild('Stücke herausschneiden', 'Markieren und «✂ Aus dem Lied schneiden»',
    'Willst du innerhalb eines Stücks etwas loswerden, markiere es und drücke Aus dem Lied schneiden. Der Rest wird nahtlos zusammengefügt. Rückgängig geht immer mit Steuerung und Z.', ['ausschneiden', 'rueck', wellenBereich(12, 14, dA)]);
  $('ausschneiden').click();
  await warte(300);
  // 11 Einblenden
  k.E.einblenden = 3; k.E.effektAnfang = 'kein';
  await bild('8. Sanfter Anfang', 'Einblenden: das Lied wird langsam lauter',
    'Jetzt der Anfang deines neuen Lieds. Mit Einblenden wird es zu Beginn langsam lauter. Du kannst ohne Effekt beginnen, oder zum Beispiel mit Anlaufen, wie ein Plattenspieler, der startet.', ['ein', 'fxAnfang']);

  // 12 Ausblenden mit Effekt
  k.E.ausblenden = 5; k.E.effektEnde = 'hall';
  await bild('9. Schöner Schluss', 'Ausblenden – ohne Effekt oder mit Echo, Hall, Radio, Dumpf, Bremse',
    'Und der Schluss: Mit Ausblenden wird das Lied am Ende leiser. Dazu wählst du einen Effekt, hier Hall, der schön ausklingt. Oder Echo, Bremse, oder ganz ohne Effekt.', ['aus', 'fxEnde']);

  // 13 Lautstärke
  k.E.normalisieren = '-14';
  await bild('10. Gleichmässig laut', '«Normalisieren»: Standard-Lautstärke für das fertige Lied',
    'Mit Normalisieren bekommt dein fertiges Lied eine Standard-Lautstärke, damit es neben anderen Liedern nicht zu leise oder zu laut ist.', ['normalisieren', 'laut']);

  // 14 Speichern
  await bild('11. Speichern', 'Format wählen und speichern – die Originale bleiben unverändert',
    'Zum Schluss wählst du das Format und drückst Speichern. Deine Original-Lieder bleiben dabei immer unverändert.', ['format', 'speichern']);
  const ergebnis = await k.speichernNach(ordner + 'ergebnis.wav', 'wav');

  // 15 Ergebnis
  t = titelKarte('So klingt das Ergebnis', 'Stücke aus zwei Liedern – ein neues Lied');
  await bild('', '', 'So klingt das Ergebnis: Stücke aus zwei Liedern, zu einem neuen Lied zusammengesetzt.');
  szenen[szenen.length - 1].musik = ergebnis;
  t.remove();

  // 16 Schluss
  t = titelKarte('Viel Spass beim Schneiden!', 'Neue Funktionen kommen von selbst als Update');
  await bild('', '', 'Viel Spass beim Schneiden!');
  t.remove();
  await ks.schreibeTest?.(szenen);
  return szenen;
})();
