// Prüft die App-Hülle im echten Programm. LABDRAW_BIN=<Pfad> testet ein fertig gebautes Paket.
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const bin = process.env.LABDRAW_BIN, root = path.join(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'labdraw-test-'));
const kdir = process.env.LABDRAW_KOMPONENTEN = path.join(tmp, 'Komponenten');
const extra = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
const start = async (...args) => {
  const a = await _electron.launch({ executablePath: bin || createRequire(import.meta.url)('electron'), args: [...(bin ? [] : [root]), ...extra, '--user-data-dir=' + path.join(tmp, 'profil'), ...args] });
  const w = await a.firstWindow(); w.errs = []; w.on('pageerror', e => w.errs.push(e.message)); w.on('console', m => m.type() === 'error' && w.errs.push(m.text()));
  await w.waitForFunction(() => window.__labdrawApp && document.readyState === 'complete'); return [a, w];
};
const dialogs = (a, d) => a.evaluate(({ dialog }, d) => {
  if ('save' in d) dialog.showSaveDialog = async () => ({ canceled: !d.save, filePath: d.save });
  if ('open' in d) dialog.showOpenDialog = async () => ({ canceled: !d.open, filePaths: d.open ? [d.open] : [] });
  if ('box' in d) { globalThis.boxes = []; dialog.showMessageBox = async (w, o) => { globalThis.boxes.push(o.message); return { response: d.box }; }; }
}, d);
const closeAll = w => w.evaluate(() => { if (tourI >= 0) endTour(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('splash')?.remove(); });
const draw = w => w.evaluate(() => { const n = insertBlueprint(tplItems(TPL[0]), 0, 0); renderAll(); commit(); return n.length; });
const count = w => w.evaluate(() => S.items.length);
let n = 0; const test = async (name, f) => { await f(); n++; console.log('ok', name); };

let [a, w] = await start();
const file = path.join(tmp, 'Destillation Ü.labdraw');
let items;
await test('startet ohne Fehler, Oberfläche geladen', async () => { assert.deepEqual(w.errs, []); assert.match(await w.title(), /LabDraw/); });
await test('Oberfläche hat keinen Zugriff auf Node', async () => assert.equal(await w.evaluate(() => typeof require + typeof process), 'undefinedundefined'));
await test('Netz ist gesperrt', async () => assert.equal(await w.evaluate(() => fetch('https://example.com').then(() => 'offen', () => 'zu')), 'zu'));
w.errs.length = 0;
await test('Speichern fügt Endung an und schreibt die Datei', async () => {
  await closeAll(w); items = await draw(w); await dialogs(a, { save: file.replace('.labdraw', '') }); await w.evaluate(() => saveDoc());
  assert.equal(JSON.parse(fs.readFileSync(file)).pages[0].scene.items.length, items); assert.equal(await w.evaluate(() => isDirty()), false);
});
await test('Erneutes Speichern überschreibt ohne Nachfrage', async () => {
  await draw(w); await dialogs(a, { save: null }); await w.keyboard.press('Control+s'); await w.waitForFunction(() => !isDirty());
  assert.equal(JSON.parse(fs.readFileSync(file)).pages[0].scene.items.length, await count(w));
  assert.deepEqual(fs.readdirSync(tmp).filter(f => f.endsWith('.tmp')), []);
});
for (const f of ['pdf', 'svg', 'eps', 'png', 'jpeg', 'tiff']) await test('Export ' + f, async () => {
  const p = path.join(tmp, 'x.' + ({ jpeg: 'jpg', tiff: 'tif' }[f] || f)); await dialogs(a, { save: p });
  await w.evaluate(f => { openDlg('export'); document.querySelector(`#dlg [name=fmt][value=${f}]`).checked = true; dlgUpdate(); document.getElementById('dlgOk').click(); }, f);
  for (let i = 0; i < 100 && !(fs.existsSync(p) && fs.statSync(p).size); i++) await new Promise(r => setTimeout(r, 100));
  const h = fs.readFileSync(p).subarray(0, 5).toString('latin1');
  assert.ok({ pdf: '%PDF', svg: '<', eps: '%!PS', png: '\x89PNG', jpeg: '\xff\xd8', tiff: 'II' }[f] === h.slice(0, { svg: 1, jpeg: 2, tiff: 2 }[f] || 4), h);
});
await test('Bild in die Zwischenablage', async () => {
  await a.evaluate(({ clipboard }) => clipboard.clear()); await w.bringToFront(); await w.evaluate(() => copyImage(false));
  assert.ok(await a.evaluate(({ clipboard }) => clipboard.has('image/png')));
});
await test('Tastenanzeige passt zum System', async () => {
  if (process.platform === 'darwin') return; const t = () => w.evaluate(() => document.getElementById('bSave').title + '|' + document.getElementById('bUndo').title);
  await w.evaluate(() => setLang('de')); await w.waitForTimeout(200); assert.match(await t(), /Strg\+S.*Strg\+Z/); await w.evaluate(() => setLang('en')); await w.waitForTimeout(200); assert.match(await t(), /Ctrl\+S.*Undo \(Ctrl\+Z\)/); await w.evaluate(() => setLang('de'));
});
await test('Zweiter Start mit Datei öffnet sie im laufenden Fenster', async () => {
  const two = path.join(tmp, 'zwei.labdraw'); fs.copyFileSync(file, two); await w.evaluate(() => { while (isDirty()) markSaved(); });
  await a.evaluate(({ app }, p) => { app.emit('second-instance', {}, ['labdraw', p], '/'); }, two); await w.waitForFunction(() => docName === 'zwei');
});
await test('Schließen mit Änderungen: Abbrechen hält das Fenster offen', async () => {
  await draw(w); await dialogs(a, { box: 1 }); await a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await w.waitForTimeout(500);
  assert.equal((await a.evaluate(() => globalThis.boxes)).length, 1); assert.equal(await w.evaluate(() => isDirty()), true);
});
const kf = () => fs.existsSync(kdir) ? fs.readdirSync(kdir).sort() : [];
const lib = () => w.evaluate(() => kLib().map(s => s.title).sort());
await test('Komponenten: Speichern legt den Ordner und eine Datei je Komponente an', async () => {
  await closeAll(w); assert.deepEqual(kf(), []);
  await w.evaluate(async () => { for (const b of KBSP) await kSave({ ...compCheck(b).c, id: newKid() }); });
  assert.deepEqual(kf(), ['Vorratsflasche mit Schliff.labdraw', 'pH-Messgerät.labdraw'].sort()); assert.equal((await lib()).length, 2);
  assert.equal(await w.evaluate(() => localStorage.getItem('labdraw.komponenten')), null);
});
await test('Komponenten: von Hand hineingelegte Datei erscheint, kaputte und Verknüpfungen werden übergangen', async () => {
  const o = JSON.parse(fs.readFileSync(path.join(kdir, kf()[0]))); o.name = 'Von Hand'; delete o.id; delete o.name_en;
  fs.writeFileSync(path.join(kdir, 'neu.labdraw'), JSON.stringify(o)); fs.writeFileSync(path.join(kdir, 'kaputt.labdraw'), '{'); fs.writeFileSync(path.join(kdir, 'boese.labdraw'), JSON.stringify({ ...o, name: { toString: 1 }, formen: [{ art: 'kreis', x: 0, y: 0, r: 5, fuellung: ['#a9d3f5'] }] })); fs.writeFileSync(path.join(kdir, 'notiz.txt'), 'x'); fs.symlinkSync('/etc/hostname', path.join(kdir, 'link.labdraw'));
  await w.evaluate(() => kFolder()); assert.ok((await lib()).includes('Von Hand')); assert.equal((await lib()).length, 3); assert.equal(await w.evaluate(() => kBad), 2);
  assert.match(JSON.parse(fs.readFileSync(path.join(kdir, 'neu.labdraw'))).id, /^u_/);
});
await test('Komponenten: Umbenennen schreibt dieselbe Datei, gleicher Name bekommt eine eigene', async () => {
  const n = kf().length; await w.evaluate(async () => { const s = kLib().find(s => s.title === 'Von Hand'); await kSave({ ...s.own, name: 'Umbenannt' }); }); assert.equal(kf().length, n);
  await w.evaluate(async () => { const s = kLib().find(s => s.title === 'pH-Messgerät'); await kSave({ ...s.own, id: newKid() }); }); assert.ok(kf().includes('pH-Messgerät (2).labdraw'));
});
await test('Komponenten: Pfade außerhalb des Ordners sind gesperrt', async () => {
  for (const f of ['../x.labdraw', '/etc/passwd', '..\\x.labdraw', '.versteckt.labdraw', 'x.txt', '', null, {}]) assert.equal(await w.evaluate(f => labdrawKomp.remove(f).then(() => 'offen', () => 'zu'), f), 'zu');
  const n = await w.evaluate(() => labdrawKomp.write('../böse.labdraw', '../../raus', '{}')); assert.equal(path.dirname(fs.realpathSync(path.join(kdir, n))), fs.realpathSync(kdir)); fs.rmSync(path.join(kdir, n));
  assert.ok(!fs.existsSync(path.join(tmp, 'böse.labdraw')) && !fs.existsSync(path.join(tmp, 'raus.labdraw')));
});
await test('Komponenten: Löschen entfernt die Datei, Doppelklick auf eine Komponente zeigt die Vorschau', async () => {
  const p = path.join(tmp, 'fremd.labdraw'); fs.copyFileSync(path.join(kdir, 'pH-Messgerät (2).labdraw'), p);
  await w.evaluate(async () => { window.uiConfirm = async () => true; }); await w.evaluate(async () => { const s = Object.values(ST).find(s => s.own && KFILE[s.id] === 'pH-Messgerät (2).labdraw'); await labdrawKomp.remove(KFILE[s.id]); s.lib = false; delete KFILE[s.id]; });
  assert.ok(!kf().includes('pH-Messgerät (2).labdraw'));
  await a.evaluate(({ app }, p) => { app.emit('second-instance', {}, ['labdraw', p], '/'); }, p); await w.waitForFunction(() => document.getElementById('kedit').open); await closeAll(w);
});
const nItems = await count(w);
await test('Keine Skriptfehler', async () => assert.deepEqual(w.errs, []));
await test('Schließen mit „Speichern“ sichert und beendet', async () => {
  await dialogs(a, { box: 0 }); const end = a.waitForEvent('close'); a.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }).catch(() => {}); await end;
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'zwei.labdraw'))).pages[0].scene.items.length, nItems);
});
[a, w] = await start(pathToFileURL(file).href);   // so übergeben es Linux-Dateimanager
await test('Start per Doppelklick öffnet die Zeichnung und schließt den Startbildschirm', async () => {
  await w.waitForFunction(() => docName.startsWith('Destillation')); assert.ok(await count(w) > 0); assert.equal(await w.evaluate(() => !!document.querySelector('dialog[open]')), false);
});
await test('Komponenten sind nach dem Neustart wieder da', async () => { await w.waitForFunction(() => kLib().length === 3); });
await test('Letzte Sitzung bleibt nach Neustart erhalten', async () => assert.ok(await w.evaluate(() => JSON.parse(localStorage.getItem('labdraw.versions')).length > 0)));
if (process.env.SHOT) await w.screenshot({ path: process.env.SHOT });
await test('Schließen ohne Änderungen fragt nicht', async () => { await dialogs(a, { box: 1 }); const end = a.waitForEvent('close'); a.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }).catch(() => {}); await end; });
console.log(`${n} Prüfungen bestanden`); fs.rmSync(tmp, { recursive: true, force: true });
