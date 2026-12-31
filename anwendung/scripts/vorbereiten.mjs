// Übernimmt den aktuellen Stand von index.html in die App.
// Aufruf: node scripts/vorbereiten.mjs [Pfad zu index.html]
// Die Quelldatei wird nur gelesen und unverändert nach app/ kopiert. Die Version kommt aus APPV.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(process.argv[2] || join(root, '..', 'index.html'));
const html = readFileSync(src, 'utf8');
const fail = m => { console.error('FEHLER: ' + m); process.exit(1); };

const v = html.match(/\bAPPV\s*=\s*'(\d+\.\d+\.\d+)'/);
if (!v) fail('Versionsnummer APPV nicht gefunden.');
// Diese Namen benutzt die App-Hülle. Fehlt einer, muss src/preload.js angepasst werden.
for (const n of ['loadText', 'saveDoc', 'openFile', 'newDoc', 'openDlg', 'endTour', 'expClose', 'uiConfirm', 'isDirty', 'tourI', 'pubKeep', 'kImport', 'isKomp', 'kParse', 'kOpen'])
  if (!new RegExp(`(function|const|let|,)\\s*${n}\\b\\s*[=(]`).test(html)) fail(`„${n}“ fehlt in ${src}.`);

mkdirSync(join(root, 'app'), { recursive: true });
writeFileSync(join(root, 'app', 'index.html'), html);
const pj = join(root, 'package.json'), p = JSON.parse(readFileSync(pj, 'utf8'));
p.version = v[1];
writeFileSync(pj, JSON.stringify(p, null, 2) + '\n');
console.log(`LabDraw ${v[1]} übernommen aus ${src}`);
