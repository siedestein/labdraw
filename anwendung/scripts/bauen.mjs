// Baut alle Pakete: node scripts/bauen.mjs [mac] [win] [linux]   (ohne Angabe: alle)
// Läuft unter Linux. Gebraucht werden makensis (Paket nsis) und für macOS rcodesign
// (Pfad in RCODESIGN oder im PATH) sowie die Werkzeuge aus scripts/dmg.py.
import { execFileSync as run } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(import.meta.dirname, '..'); process.chdir(root);
const want = process.argv.slice(2), on = p => !want.length || want.includes(p);
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const eb = (...a) => run('node', ['node_modules/electron-builder/cli.js', ...a, '--publish', 'never'], { stdio: 'inherit' });
if (!fs.existsSync('app/index.html')) throw new Error('Zuerst „npm run uebernehmen“ ausführen.');
if (on('win')) {
  eb('--win', '--x64');
  const ico = fs.readdirSync('dist/.icon-ico').find(f => f.endsWith('.ico'));
  run('makensis', ['-V2', '-WX', '-INPUTCHARSET', 'UTF8', `-DVERSION=${version}`, `-DSRC=${path.resolve('dist/win-unpacked')}`,
    `-DICO=${path.resolve('dist/.icon-ico', ico)}`, `-DOUT=${path.resolve(`dist/LabDraw-${version}-Windows-Setup.exe`)}`, 'build/installer.nsi'], { stdio: 'inherit' });
}
if (on('linux')) eb('--linux', '--x64');
if (on('mac')) {
  eb('--mac', '--x64', '--arm64');
  for (const [dir, label] of [['mac', 'Intel'], ['mac-arm64', 'AppleSilicon']]) {
    // Ad-hoc-Signatur ohne Apple-Konto: ohne sie meldet macOS die App als „beschädigt“
    run(process.env.RCODESIGN || 'rcodesign', ['sign', `dist/${dir}/LabDraw.app`], { stdio: 'inherit' });
    run(process.env.PYTHON || 'python3', ['scripts/dmg.py', `dist/${dir}/LabDraw.app`, `dist/LabDraw-${version}-macOS-${label}.dmg`], { stdio: 'inherit' });
  }
}
