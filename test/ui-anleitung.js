// Läuft im Programm: Anleitung öffnen und prüfen, ob das Video lädt.
(async () => {
  document.getElementById('anleitung').click();
  const v = document.getElementById('video');
  for (let i = 0; i < 50 && !(v.duration > 0); i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 1500));
  return [`Fenster offen: ${!document.getElementById('videoModal').hidden}`, `Videolänge ${v.duration.toFixed(1)} s, läuft: ${!v.paused}, Stelle ${v.currentTime.toFixed(1)} s`];
})();
