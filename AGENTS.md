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
