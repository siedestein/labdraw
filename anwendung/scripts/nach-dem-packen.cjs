// Schaltet Hintertüren der Laufzeit ab (App nicht als Node-Programm missbrauchbar).
// Läuft vor der Signatur in bauen.mjs.
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
const path = require('node:path');
const fs = require('node:fs');
const plist = require('plist');
exports.default = async ({ appOutDir, electronPlatformName: p, packager }) => {
  const name = packager.appInfo.productFilename;
  const bin = p === 'darwin' ? path.join(appOutDir, name + '.app') : path.join(appOutDir, p === 'win32' ? name + '.exe' : packager.executableName);
  if (p === 'darwin') {   // Kamera, Mikrofon und Bluetooth nutzt LabDraw nicht: Vorgabetexte der Laufzeit entfernen
    const f = path.join(bin, 'Contents', 'Info.plist'), info = plist.parse(fs.readFileSync(f, 'utf8'));
    for (const k of Object.keys(info)) if (/^NS.*UsageDescription$/.test(k)) delete info[k];
    fs.writeFileSync(f, plist.build(info));
  }
  await flipFuses(bin, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    // Der automatische Test braucht --inspect, daher für Testbauten offen lassen
    [FuseV1Options.EnableNodeCliInspectArguments]: process.env.LABDRAW_TESTBAU === '1',
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false
  });
};
