# LabDraw als Anwendung

Diese Hülle verpackt `index.html` unverändert als Programm für macOS, Windows und Linux (Electron).

## Neuen Stand übernehmen und bauen

    npm ci
    npm run uebernehmen -- /Pfad/zu/index.html   # kopiert die Datei, Version kommt aus APPV
    npm test                                      # Linux ohne Bildschirm: xvfb-run -a npm test
    npm run bauen                                 # alle Pakete nach dist/, einzeln: npm run bauen -- win

Gebaut wird unter Linux. Nötig sind `makensis` (Paket `nsis`) und für macOS:

- `rcodesign` aus <https://github.com/indygreg/apple-platform-rs>, Version 0.29.0, Pfad in `RCODESIGN`
- `mkfs.hfsplus` (Paket `hfsprogs`) und <https://github.com/mozilla/libdmg-hfsplus>, Build-Ordner in `LIBDMG`
- Python mit `ds_store` und `mac_alias`, Pfad in `PYTHON`

## Aufbau

- `src/main.js`: Fenster, Menü, Dateidialoge, Doppelklick auf `.labdraw`, Nachfrage beim Schließen
- `src/preload.js`: ersetzt `showSaveFilePicker`/`showOpenFilePicker` durch native Dialoge
- Eigene Komponenten: `src/main.js` liest und schreibt den Ordner `LabDraw-Komponenten` im Benutzerverzeichnis (eine Datei je Komponente),
  `src/preload.js` stellt ihn als `window.labdrawKomp` bereit. Der Ordner liegt außerhalb der App und übersteht Updates. Er entsteht erst beim
  ersten Speichern oder Öffnen. Für Tests lässt er sich mit `LABDRAW_KOMPONENTEN` verlegen
- `scripts/`: Übernehmen, Bauen, Härtung der Laufzeit
- `build/installer.nsi`: Installer für Windows, ohne Administratorrechte
- `scripts/dmg.py`: Installationsfenster für macOS, Hintergrund in `build/dmg-hintergrund.*`
- `recht/`: Lizenzen, liegen jedem Paket bei

## Updates

`electron-updater` mit GitHub Releases passt zu dieser Technik. Auf dem Mac verlangt es eine
Apple-Signatur, ohne sie bleibt dort ein Hinweis mit Link zum Download.
