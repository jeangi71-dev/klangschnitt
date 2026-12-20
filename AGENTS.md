# Nicole schneidet den Song (Projektordner klangschnitt)

Eigenes Projekt (nicht Klangwerk). Electron-Programm, Ton wird mit ffmpeg (ffmpeg-static) verarbeitet.

## Entscheide (19.12.2026)
- Funktionen: Anfang/Ende schneiden, Lautstärke, Tempo, Ein-/Ausblenden, Effekte nur am Anfang oder Ende (Echo, Hall, Radio, Dumpf, Anlaufen, Bremse), Stille wegschneiden, Refrain finden, Lautheit angleichen, Vorlagen, mehrere Dateien auf einmal.
- Tempo: immer mit Rubber Band in höchster Qualität (TEMPO in filter.js). Die Tonhöhe bleibt immer gleich, es gibt keinen Schalter dafür (Wunsch des Nutzers: «Qualität darf nicht leiden, Tonhöhe nicht verändern»). Die Vorschau soll dieselbe Berechnung hören lassen.
- Name «Nicole schneidet den Song» (Wunsch des Nutzers, 19.12.2026), Logo Vorschlag B aus design/logos.png = `build/logo.svg` (auch `renderer/logo.svg`); `build/icon.png` wird daraus mit Edge erzeugt.
- Design: dunkle Oberfläche gemäss design/vorschau.png (Wellenform oben, Felder Klang/Anfang/Ende, unten Vorlage/Format/Speichern). Vor dem Bau freigeben lassen.
- Updates ohne Neuinstallation: electron-updater mit GitHub-Veröffentlichungen (jeangi71-dev/klangschnitt), gleicher Ablauf wie pdf-wandler.
- Das Original wird nie verändert; beim Speichern nie überschreiben.

## Prüfen
- `npm test`: alle Effekte, Tempo, Lautheit und Formate mit echtem ffmpeg (Länge und Spitzenpegel).
- Programm im Prüfmodus: `electron . --test-js=test/ui.js --test-shot=test-out/ui.png` (eigener Datenordner, keine Updates).

## Veröffentlichen (wie pdf-wandler)
- Version in package.json erhöhen → `npm run dist` → `dist\win-unpacked\Nicole schneidet den Song.exe` hier zuerst starten (Smart App Control kann unsignierte Dateien blockieren; dann NICHT veröffentlichen) → `gh release create vX.Y.Z` mit Setup-.exe, .blockmap und latest.yml aus dist\.
- Das Programm sucht beim Start und alle 4 Stunden nach Updates, lädt sie still und installiert beim Schliessen (oder sofort über den Knopf «Jetzt neu starten»).
- Eigener Server (19.12.2026, Wunsch): Die geplante Aufgabe `../oracle-server/apps-hochladen.mjs` lädt die neuste Setup-Datei aus `dist\` alle 10 Minuten in den Bereich «Apps» von Mein Server (Name in `NAMEN`: klangschnitt → «Nicole schneidet den Song»). Updates im Programm kommen weiterhin von GitHub.
- Dauerhafter Download-Link: https://github.com/jeangi71-dev/klangschnitt/releases/latest

## Teile und mehrere Lieder (19.12.2026, Version 1.1.0)
- Wunsch: mehrere Teile markieren, ausschneiden und neu zusammensetzen («wie Steinberg»), auch Teile aus einem zweiten Lied einfügen. Variante A aus design/teile.png gewählt: Teile-Leiste unter der Wellenform.
- Bedienung: Ziehen in der Wellenform = Markierung, Strg+Ziehen = weitere. Knöpfe «Als Teil übernehmen», «Aus dem Lied schneiden», «Nur das behalten», «Hier teilen» (S), «Markierungen» (Esc). In der Leiste: verschieben mit der Maus, Doppelklick = vorhören, Doppeln, Entfernen (Entf), Übergang (Hart bis 2 s), «Ganzes Lied».
- Weitere Lieder: Reiter A, B, … über der Wellenform («＋ Weiteres Lied» oder Datei ins Fenster ziehen). Teile tragen `s` = Nummer des Lieds; `E.quellen` = Pfade, Lied A liefert Titelangaben und Bild.
- ffmpeg: jeder Teil ist ein eigener Eingang mit `-ss/-t` (filter.js `eingaben`). Nicht asplit verwenden: asplit + acrossfade blieb in ffmpeg stehen.
- Normalisieren (Wunsch 19.12.2026, ersetzt «Lautheit angleichen»): Auswahl Aus, Streaming −14, Podcast −16, Radio/TV −23, Laut −9 LUFS, Spitze auf −1 dB. Beim Speichern zwei Durchgänge (messen, dann genau angleichen), geprüft in `npm test`.
- Bedienungstest Teile: `electron . --test-js=test/ui-teile.js --test-shot=test-out/ui-teile.png` (braucht vorher `npm test` für testlied-b.mp3).- Teile anpassen (Wunsch 19.12.2026): Anfang/Ende jedes Teils ziehbar (Rand in der Leiste oder Griffe in der Wellenform) und fein mit ‹ › (0,05 s). Helfer: «▶ Anhören» (Übergang ab 3 s davor), «Auf Takt» (Schnitte auf den nächsten Einsatz, audio.js `einsatz`), «Gleich laut» (Lautstärke je Teil `t.g` in dB, gleich laut wie Teil 1).
## Ein Lied aus Teilen (19.12.2026, Version 1.2.0)
- Wunsch: «Aus mehreren Teilstücken entsteht ein neues Lied. Keine Lücken, es soll wie ein ganzes Lied klingen.»
- Übergang liegt mittig auf dem Schnitt (`teilPlan` in filter.js und audio.js, gleiche Rechnung): jeder Teil wird um d/2 verlängert, das Ergebnis ist genau die Summe der Teile.
- «✨ Passend machen» (und «Automatisch», Standard an, beim Einfügen): Stille an den inneren Schnitten weg, Schnitte auf den nächsten Schlag, Tempo von Teilen aus anderen Liedern an Lied A angleichen (Takterkennung `Ton.bpm`, nur 80–125 %, Rubber Band je Teil `t.f`, Tonhöhe bleibt), alle Teile gleich laut wie Teil 1 (`t.g`). Ersetzt die Knöpfe «Auf Takt» und «Gleich laut».
- Nahtlose Nachbarn (gleiches Lied, Ende = Anfang, z. B. nach «Hier teilen») werden nicht verschoben.
- Test: `test/ui-passend.js` mit takt-120.mp3 und takt-100.mp3 (von `npm test` erzeugt).
- Noch nicht: Tonart angleichen.
## Takt-Raster wie Steinberg (19.12.2026, Version 1.3.0)
- Wunsch: Teile so passend zusammensetzen, wie Steinberg es macht. Gewählt: Taktraster, Schnitte auf der Eins, Nulldurchgang (Überblendung je Schnitt einstellbar: noch nicht).
- `Ton.raster`: Tempo, Lage der Schläge und der Eins (stärkste tiefe Anschläge, 4 Schläge pro Takt). In der Wellenform als Linien mit Taktnummern, Schalter «Takt-Raster» (gespeichert in localStorage).
- Markieren und Ränder ziehen rasten auf Schlägen ein, Alt-Taste = frei.
- «Passend machen» schneidet auf die nächste Eins (fein auf den Anschlag ±60 ms, dann Nulldurchgang ±5 ms); Teil kürzer als ein Takt: auf Schläge. Rasterlinie hinter dem Liedende: die vorherige.
- Testlieder haben eine betonte Eins, B mit 0,25 s Versatz (Eins bei 2,15 s); ui-passend.js prüft die Erkennung.
- Idee für später (vom Nutzer gefragt): KI erkennt Strophe/Refrain und schlägt einen Ablauf vor.
## Erklärvideo und genauere Takterkennung (19.12.2026, Version 1.3.1)
- Wunsch: Erklärvideo, wie man mehrere Stücke ausschneidet, zu einem flüssigen Lied zusammensetzt, mit Ein-/Ausblenden mit oder ohne Effekt; danach «an die App anhängen».
- Knopf «❓ Anleitung» oben spielt `renderer/hilfe/erklaervideo.mp4` (Hinweis einmal nach dem Update, nicht im Prüfmodus).
- Video neu machen: `electron . --test-video=1 --test-js=test/video.js --test-shot=test-out/video/ende.png`, vorher `node test/video-werkzeug/lieder.cjs <ordner>` (selbst erzeugte Beispiellieder, keine fremde Musik), dann `test/video-werkzeug/video-bauen.ps1` (Sprecherin Hedda, ffmpeg). Skripte erwarten alles in test-out/video.
- Takterkennung: Lautstärke über ein 25-ms-Fenster messen (kürzer flackert der Bass und täuscht einen falschen Takt vor), logarithmisch, Takt über 2 und 4 Schläge prüfen; danach Tempo ±3 % und Schlaglage gemeinsam über das ganze Lied verfeinern. Prüfen: `node test-out/takt-pruefen.cjs <dateien>`.
## Aufbau wie WaveLab und Studioqualität (20.12.2026, Version 1.4.0)
- Wunsch: Die Schwester arbeitet mit Steinberg WaveLab und will hier «genau den gleichen Ablauf» und das gleiche Aussehen, **ohne Umschalter** (das ganze Programm sieht so aus). Nachgebaut, nicht kopiert: kein Steinberg-Logo, -Name oder -Symbole.
- Aufbau: Werkzeugleiste mit Transport, Reiter (Bearbeiten, Blenden, Lautstärke & Tempo, Lautheit, Rendern), oben «Audio-Datei», unten «Montage» mit Spuren, Lineal (Takte), Clips mit Kopfband und Crossfade-X, rechts Inspektor, unten Statusleiste. Hauptknöpfe gross: «＋ In Montage», «✂ Schneiden», «💾 Speichern».
- Rechtsklickmenüs genau nach dem deutschen WaveLab-12-Handbuch (steinberg.help, Audiomontage): Fade-In/Fade-Out-Bereich, obere Clip-Hälfte = «Clips», untere = «Aktiver Clip», Clip-Name = «Effekte», Spurkopf, Zeitlineal. Gleiche Wörter und Reihenfolge; was das Programm nicht kann, steht grau da. Eigene Extras immer unten unter «Zusätzlich».
- Blendkurven wie WaveLab (Linear, Sinus (*), Quadratwurzel (*), Sinusoid, Logarithmisch, Exponentiell, Exponentiell+) für Fade-In, Fade-Out und Crossfade; gleiche Formeln in audio.js (`KURVEN`) und filter.js (`KURVE_FF` → afade/acrossfade). Kurve wird im Clip gezeichnet.
- Tasten wie WaveLab: Leertaste, Eingabetaste = Start, 0 Ziffernblock = Stopp, S = teilen, Strg+C/X/V/D/Z/S, Einfg, Entf, Pos1, Ende.
- Studioqualität (für Shows): Spitzenbegrenzung −1 dBTP vierfach überabgetastet, Umrechnung mit langem Kaiser-Filter (SoX fehlt in ffmpeg-static), WAV 24 Bit und FLAC 24 Bit, bei WAV 16 Bit Dithering (triangular_hp). `npm test` prüft Spitze ≤ −0,8 dB.
- Test Montage/Menüs: `test/ui-montage.js`.
- Erklärvideo von 1.3.1 zeigt noch das alte Aussehen; neues Video folgt (echte Aufnahme, Stimme Katja Neural).
- Update bereit (1.4.1, Wunsch: oben zu klein): grosses Fenster in der Mitte mit «Jetzt neu starten» / «Später». Filmmodus --test-film=1 (nur Prüfmodus): Bildaufnahme mit Zeitstempeln, echte Maus-/Tastenereignisse, für das Erklärvideo.
- Aussehen näher an WaveLab (1.4.2, nach Vergleich mit dem Handbuchbild): türkise Clips (kleines Farbfeld = Markierung oben), roter Abspielzeiger, Knöpfe M (stumm) und S (solo) im Spurkopf. Stumm/Solo: Teile behalten ihren Platz, klingen aber nicht (`teileWirk`, g = −90 dB), auch beim Speichern. Test: `electron . --test-film=1 --test-js=test/ui-spuren.js`.
- Clips wie im Handbuchbild mit Musik: dunkelgrau, türkise Welle je Kanal (oben links, unten rechts), Name unten Mitte (gewählt blau). Rechtsklick auf den Namen = Menü «Effekte».

## Erklärvideo auf dem Server und bessere Effekte (20.12.2026, Version 1.4.3)
- Wunsch: Nicole soll das neue Video (echte Aufnahme mit «The Greatest Showman», Stimme Katja) im ❓-Fenster sehen, ohne Testtöne. Das Video liegt NICHT im Programm (öffentliches Repo, Urheberrecht), sondern auf dem eigenen Server unter einem festen, nicht erratbaren Link (/srv/teilen/<kennung>/erklaervideo.mp4, Caddy /t/*, noindex). Ohne Internet spielt das mitgelieferte alte Video (data-ersatz).
- Video neu aufnehmen: Stimme mit `test-out/stimme/sprechen.mjs (msedge-tts, de-DE-KatjaNeural) nach <ordner>/stimme, dann `test/video-werkzeug/film-aufnehmen.ps1 -Lied <mp3> -Ordner <ordner> (echte Maus über --test-film=1, Fenster rahmenlos 1280×720 bei Zoom 0,85, echte Maus geht durch das Fenster hindurch), dann `n.cjs <ordner> <ziel.mp4> (30 Bilder/s, 1920×1080, Musik wird unter der Stimme leiser). Texte: `test/video-werkzeug/texte.json.
- Effekte (Recherche Profi-Enden, 20.12.2026): Hall ist jetzt echter Faltungshall (künstlicher Stereo-Raum, ~2,6 s, ohne Bass, wächst in den Bereich hinein, Nachklang 3,5 s) statt kammartiger Echos; Bremse/Anlaufen mit 40 statt 12 Stufen (keine Tonhöhen-Treppe); neu «Filter» (Filter-Fahrt: Tiefpass 18 kHz → 180 Hz am Ende, umgekehrt am Anfang), auch in der Vorschau.
- Weitere Ideen aus der Recherche (noch nicht gebaut): Echo im Takt (Abstand aus dem Tempo), Hall-Fahne mit hartem Stopp auf der Eins, rückwärts anschwellender Hall als Anfang, Stotter-Ende, Spin-Back. Ketten und Hörproben: `t-out/effekte-recherche/.
## Prüfung durch zwei unabhängige Prüfer (20.12.2026, Version 1.4.4)
- Wunsch: «Es muss wirklich professionell sein» – Takt, Schnitte, Blenden, Effekte gemessen (Berichte und Skripte in test-out/pruefer-takt und test-out/pruefer-effekte).
- Schnitte: Lieder ändern ihr Tempo (Showman 154 → 158 BPM). Ton.rasterOrt bestimmt Tempo und Schläge ±6 s um jeden Schnitt; dann keine einsatz-Nachkorrektur mehr (verschob richtige Schnitte). Showman-Schnitt: vorher 155–176 ms neben dem Schlag, jetzt 0–13 ms.
- «Gleich laut» nur noch für Teile aus anderen Liedern (Dynamik eines Lieds bleibt).
- Export: Teile mit 0,5 s Vorlauf einlesen und genau zuschneiden (MP3 war nach -ss ~20 ms falsch → Aussetzer bei harter Überblendung). Begrenzer latency=1 (vorher 5 ms Versatz).
- Immer mindestens 10 ms Ein-/Ausblende (harter Anfang/Schluss knackte). Effektbereich ↔ Lied überlappen 30 ms mit acrossfade (FX_X) statt concat. Bremse/Anlaufen 64 überblendete Stufen. Echo: Original bleibt 0 dB, 4 Wiederholungen. «Logarithmisch» = ffmpeg ipar (log blendete kaum). Spitzenbegrenzung je Format: WAV/FLAC 0,88, MP3/OGG 0,75, M4A 0,7 (Kodierer schiessen über).
- Offen: Bremse ganz stufenlos (Vorberechnung mit variablem Lesetempo), Tempo-Verdopplung bei halbiert erkanntem Takt, Eins über Akkordwechsel erkennen, Echo im Takt, −9 LUFS ganz erreichen.## Hilfe-Knopf, gleitendes Dumpf, Takt verdoppeln (20.12.2026, Version 1.4.5)
- Rückmeldung: ❓ nicht gefunden – bei nicht maximiertem Fenster lag er rechts ausserhalb. Jetzt roter Knopf «❓ Hilfe», Leiste rückt bei schmalen Fenstern zusammen (Logo-Text und Knopftexte fallen weg, Symbole bleiben). Prüfen: `--test-breite=1000`.
- Rückmeldung: «Dumpf knallt sofort rein». Dumpf gleitet jetzt wie die Filter-Fahrt: Ende 18 kHz → 450 Hz über die ersten 60 % des Bereichs, Anfang umgekehrt (auch in der Vorschau).
- Takt: halbes Tempo erkannt (z. B. 67 statt 135 BPM) → wenn mitten zwischen den Schlägen fast so starke Bassschläge liegen (Verhältnis > 0,6) und das Doppelte ≤ 185 BPM ist, wird verdoppelt. Eins im ganzen Lied: Bassdrum + Akkordwechsel (Tonklassen je Schlag). Prüfen: `node test-out/pruefer-takt/bpm-test.cjs`.
- Versucht und verworfen: Eins des ganzen Lieds auf das örtliche Raster am Schnitt übertragen – Schnitte lagen danach einen halben Schlag daneben.
- Rückmeldung (1.4.6): Beim Ziehen am rechten Clip veränderte sich oft der linke (überlappende Clips bei Überblendung, der linke gewann). Jetzt: markierter Clip hat an seinen Rändern (±9 px, auch knapp daneben) Vorrang – erst anklicken, dann Länge ziehen; sonst gewinnt der obenauf gezeichnete (rechte) Clip. Tempo/Lautstärke im Reiter gelten fürs ganze Lied; je Teil nur über «Passend machen».
- Wunsch (1.4.7): «Öffnen» startet im Ordner des zuletzt geöffneten Lieds (auch nach Neustart, auch nach Hineinziehen). Gespeichert in userData/letzter-ordner.json.
- Wunsch (1.4.8): Jedes Stück in der Montage in seiner eigenen Farbe (Welle, leichte Tönung, Streifen oben), gleiche Farbe wie die Markierung in der Wellenform. Hilfe-Knopf mit weissem ❔.
- Erledigt (20.12.2026, Video aufgenommen, wartet auf Freigabe zum Hochladen): Erklärvideo ganz neu aufnehmen, EIN Video mit allem (Wunsch: «ein Video mit allem»), zusätzlich: (zweites Lied mit «＋ Weiteres Lied», Stück einfügen/verschieben, Farben, «Passend machen», Reiter «Rendern»), Schneller erklären (Wunsch: «ziemlich langsam»): Stimme Katja etwa +15 %, kürzere Pausen und Mausbewegungen. Wartet auf ein zweites Lied vom Nutzer (in Downloads\Für Schwester).
- Video 2 (20.12.2026): zweites Lied «This Is Me» (Wunsch, statt «What Is Love»), Refrain 150–180 s als Schluss; 96 BPM wird auf 82 % (Halbtakt zu 158 BPM) angeglichen. Aufruf: film-aufnehmen.ps1 -Lied <A> -Lied2 <B> -Ordner test-out/film2; Stimme mit TEMPO=+12% (Standard in sprechen.mjs); film.js Handlungen 25 % schneller.
- 1.4.9: Neues Erklärvideo (mit zweitem Lied) auf dem Server; Hinweis «Neues Erklärvideo» erscheint noch einmal (anleitungGesehen = 3). Altes Video auf dem Server als .erklaervideo-alt.mp4 behalten.
- 1.5.0 (Rückmeldung «ich sehe gar keine Zahlen»): Taktzahlen in der Welle weiss auf dunklem Schild, nur jeder 1./2./4./8./… Takt beschriftet (mind. 44 px Abstand) – vorher fehlten sie bei langen Liedern ganz. Video neu aufgenommen, Katja zeigt auf die Zahlen.

- Erklärvideo synchron (20.12.2026): sprechen.mjs schreibt Wortzeiten (woerter.json, wordBoundaryEnabled); in film.js wartet jede Handlung mit bis('Wort') auf das gesprochene Wort. Neue Handlungen immer an ein Wort aus texte.json binden, keine festen Wartezeiten.
- 1.5.1 (Wunsch 20.12.2026, alle vier Vorschläge): Taktzahlen in der Montage weiss auf dunklem Schild wie in der Welle; gelbe Tipps beim ersten Mal (welle, montage, lieder; localStorage tipp-<id>, nie im Prüfmodus); Zoom in der Welle mit dem Mausrad (Umschalt+Rad verschiebt, Leiste unten mit Griff und «Ganzes Lied», Ausschnitt je Lied in quellen[i].zoom, xVon/tVon rechnen über fenster(), beim Abspielen blättert die Ansicht mit); jedes Lied hat seine Farbe (LIEDFARBEN: Reiter, Welle, Streifen im Spurkopf), die Stücke behalten ihre eigenen Farben.

## Lied kürzen: Ablauf vorschlagen (20.12.2026, Version 1.6.0)
- Wunsch: Programm erkennt Intro, Strophe, Refrain, Bridge und schlägt eine gekürzte Fassung vor, «professionell geknüpft». Vorschau gewählt (farbiges Band in der Welle, rechts «Lied kürzen» mit Ziellänge, «Ablauf vorschlagen» / «Anderer Vorschlag»).
- audio.js Ton.ablauf: je Takt Akkordfarbe (Bass und Melodie getrennt, Melodie zählt mehr) und Klangfarbe (8 Bänder, Stimme 1–3 kHz unterscheidet Strophe/Refrain); Grenzen per Neuheit (±4 Takte) + Lautstärkesprung, Einteilung per dynamischer Programmierung (2–16 Takte, 8/16 bevorzugt); Gruppen = gleiche Akkordfolge und gleiches Klangprofil (Durchschnittsverknüpfung); lauteste/häufigste Gruppe = Refrain, erste andere = Strophe, vor dem Refrain = Überleitung, Einzelteile nach dem ersten Refrain = Bridge.
- Ton.ablaufVorschlaege: alle Teilmengen (Anfang und Schluss bleiben), Kosten = Abweichung von der Ziellänge + Sprungkosten (Takte vor/nach dem Sprung müssen dem Original ähneln, z. B. Refrain 1 → Bridge statt Refrain 2 → Bridge) − Abwechslung; erste Strophe und mind. 2 Refrains bevorzugt. Danach «Passend machen» (Eins, Überblendung). Clips heissen nach den Abschnitten (t.titel).
- Grenzen: Lieder, die fast nur eine Schleife wiederholen (z. B. What Is Love), werden grossteils als Refrain erkannt; das Kürzen funktioniert trotzdem. Prüfen: node test-out/pruefer-takt/ablauf-test.cjs <datei> [ziel s].
