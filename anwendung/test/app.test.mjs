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
await test('Letzte Sitzung bleibt nach Neustart erhalten', async () => assert.ok(await w.evaluate(() => JSON.parse(localStorage.getItem('labdraw.versions')).length > 0)));
if (process.env.SHOT) await w.screenshot({ path: process.env.SHOT });
await test('Schließen ohne Änderungen fragt nicht', async () => { await dialogs(a, { box: 1 }); const end = a.waitForEvent('close'); a.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }).catch(() => {}); await end; });
console.log(`${n} Prüfungen bestanden`); fs.rmSync(tmp, { recursive: true, force: true });
