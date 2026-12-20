'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const rufe = (k) => (...a) => ipcRenderer.invoke(k, ...a);
contextBridge.exposeInMainWorld('ks', {
  testBild: (datei) => ipcRenderer.invoke('test-bild', datei),
  testModus: process.argv.some((a) => a.startsWith('--test-')),
  testFilm: rufe('test-film'),
  testMaus: rufe('test-maus'),
  testTaste: rufe('test-taste'),
  testDatei: rufe('test-datei'),
  testZeit: rufe('test-zeit'),
  oeffnenDialog: rufe('oeffnen-dialog'),
  ordnerDialog: rufe('ordner-dialog'),
  speichernDialog: rufe('speichern-dialog'),
  laden: rufe('laden'),
  gestreckt: rufe('gestreckt'),
  speichern: rufe('speichern'),
  zielname: rufe('zielname'),
  zeigen: rufe('zeigen'),
  vorlagenLesen: rufe('vorlagen-lesen'),
  vorlagenSchreiben: rufe('vorlagen-schreiben'),
  einstLesen: rufe('einst-lesen'),
  einstSchreiben: rufe('einst-schreiben'),
  version: rufe('version'),
  updateJetzt: rufe('update-jetzt'),
  updateSuchen: rufe('update-suchen'),
  pfadVon: (datei) => webUtils.getPathForFile(datei),
  bei: (k, fn) => ipcRenderer.on(k, (_e, ...a) => fn(...a)),
});
