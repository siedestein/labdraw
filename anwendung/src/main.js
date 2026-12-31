const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fileURLToPath } = require('node:url');

const mac = process.platform === 'darwin';
const HOST = 'labdraw://app/';
const PAGE = path.join(__dirname, '..', 'app', 'index.html');
let win = null, ready = false, asking = false, lang = 'de';
let pending = null;                       // Datei, die vor dem Laden der Oberfläche geöffnet wurde
const T = (de, en) => lang === 'en' ? en : de;

/* ---------- Dateien: Die Oberfläche bekommt nur Kennungen, nie freie Pfade ---------- */
const files = new Map();
function grant(p) {
  const token = crypto.randomUUID();
  files.set(token, p);
  return { token, name: path.basename(p) };
}
async function writeSafe(p, data) {       // erst daneben schreiben, dann ersetzen: ein Abbruch zerstört nichts
  let target = p, mode;
  try { target = await fs.promises.realpath(p); mode = (await fs.promises.stat(target)).mode; await fs.promises.access(target, fs.constants.W_OK); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.tmp`);
  try {
    const f = await fs.promises.open(tmp, 'w', mode);
    try { await f.writeFile(data); await f.sync(); } finally { await f.close(); }
    await fs.promises.rename(tmp, target);
  } catch {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    await fs.promises.writeFile(target, data);   // z. B. Ordner ohne Schreibrecht, Datei aber beschreibbar
  }
}
const fromApp = e => { if (!e.senderFrame || !e.senderFrame.url.startsWith(HOST)) throw new Error('Unzulässiger Aufruf'); };

/* ---------- Eigene Komponenten: ein Ordner im Benutzerverzeichnis, eine Datei je Komponente ----------
   Bewusst nicht unter „Dokumente“: Dort fragt macOS beim Start nach einer Freigabe. Der Ordner entsteht erst, wenn er gebraucht wird.
   Die Oberfläche nennt nur Dateinamen, nie Pfade. Verknüpfungen und sehr große Dateien werden übergangen. */
const kDir = () => process.env.LABDRAW_KOMPONENTEN || path.join(app.getPath('home'), 'LabDraw-Komponenten');
const kName = n => typeof n === 'string' && n.length < 140 && /\.labdraw$/i.test(n) && !/^\.|[\\/:*?"<>|\0-\x1f]/.test(n);
const kPath = n => { if (!kName(n)) throw new Error('Unzulässiger Dateiname'); return path.join(kDir(), n); };
const isFile = async p => { try { return (await fs.promises.lstat(p)).isFile(); } catch { return false; } };
async function kList() {
  let names = [];
  try { names = (await fs.promises.readdir(kDir())).filter(kName).sort().slice(0, 500); } catch { return []; }
  const out = [];
  for (const n of names) {
    try {
      const s = await fs.promises.lstat(kPath(n));
      if (s.isFile()) out.push({ file: n, text: s.size < 2e6 ? await fs.promises.readFile(kPath(n), 'utf8') : '' });
    } catch { /* nicht lesbar: übergehen */ }
  }
  return out;
}
async function kWrite(file, name, text) {
  if (typeof text !== 'string' || text.length > 2e6) throw new Error('Datei zu groß');
  await fs.promises.mkdir(kDir(), { recursive: true });
  if (file && kName(file) && await isFile(kPath(file))) { await writeSafe(kPath(file), text); return file; }
  let b = String(name).replace(/[\\/:*?"<>|\0-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80).trim() || 'Komponente';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(b)) b += ' 1';
  for (let i = 1; i < 1000; i++) {
    const n = (i > 1 ? `${b} (${i})` : b) + '.labdraw';
    try { await fs.promises.writeFile(kPath(n), text, { flag: 'wx' }); return n; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('Kein freier Dateiname');
}
async function kRemove(file) {
  const p = kPath(file);
  if (!await isFile(p)) return;
  try { await shell.trashItem(p); } catch { await fs.promises.rm(p); }   // möglichst in den Papierkorb
}
async function kOpenDir() { await fs.promises.mkdir(kDir(), { recursive: true }); return shell.openPath(kDir()); }

function registerIpc() {
  ipcMain.handle('komp-list', e => { fromApp(e); return kList(); });
  ipcMain.handle('komp-write', (e, f, n, t) => { fromApp(e); return kWrite(f, n, t); });
  ipcMain.handle('komp-remove', (e, f) => { fromApp(e); return kRemove(f); });
  ipcMain.handle('komp-dir', e => { fromApp(e); return kOpenDir(); });
  ipcMain.handle('pick-save', async (e, o) => {
    fromApp(e);
    const ext = o.filters[0]?.extensions[0];
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(lastDir(), path.basename(o.name)), filters: o.filters });
    if (r.canceled || !r.filePath) return null;
    let p = r.filePath;
    if (ext && !p.toLowerCase().endsWith('.' + ext)) {     // Linux hängt die Endung nicht selbst an
      p += '.' + ext;
      if (fs.existsSync(p)) {
        const a = await dialog.showMessageBox(win, { type: 'warning', buttons: [T('Ersetzen', 'Replace'), T('Abbrechen', 'Cancel')], defaultId: 1, cancelId: 1, message: T(`„${path.basename(p)}“ gibt es schon. Ersetzen?`, `“${path.basename(p)}” already exists. Replace it?`) });
        if (a.response) return null;
      }
    }
    dir = path.dirname(p);
    return grant(p);
  });
  ipcMain.handle('pick-open', async (e, o) => {
    fromApp(e);
    const all = [...new Set(o.filters.flatMap(f => f.extensions))];
    const r = await dialog.showOpenDialog(win, { defaultPath: lastDir(), properties: ['openFile'], filters: [{ name: T('LabDraw-Zeichnung', 'LabDraw drawing'), extensions: all }] });
    if (r.canceled || !r.filePaths[0]) return null;
    dir = path.dirname(r.filePaths[0]);
    recent(r.filePaths[0]);
    return grant(r.filePaths[0]);
  });
  ipcMain.handle('read', async (e, t) => { fromApp(e); if (!files.has(t)) throw new Error('Unbekannte Datei'); return fs.promises.readFile(files.get(t)); });
  ipcMain.handle('write', async (e, t, buf) => {
    fromApp(e);
    if (!files.has(t)) return 'Unbekannte Datei';
    try { await writeSafe(files.get(t), Buffer.from(buf)); recent(files.get(t)); return null; } catch (x) { return x.message; }
  });
  ipcMain.on('lang', (e, l) => { fromApp(e); lang = l === 'en' ? 'en' : 'de'; buildMenu(); });
}
let dir = null;
const lastDir = () => dir || app.getPath('documents');
const recent = p => { if (/\.labdraw$/i.test(p)) app.addRecentDocument(p); };

/* ---------- Doppelklick auf eine .labdraw-Datei ---------- */
const call = js => win.webContents.executeJavaScript('__labdrawApp.' + js, true);
async function openPath(p) {
  if (!ready) { pending = p; return; }
  if (win.isMinimized()) win.restore();
  win.focus();
  try {
    await fs.promises.access(p, fs.constants.R_OK);
    if (await call(`open(${JSON.stringify(grant(p))})`)) { dir = path.dirname(p); recent(p); }
  } catch (e) { dialog.showMessageBox(win, { type: 'error', message: T('Die Datei konnte nicht geöffnet werden.', 'The file could not be opened.'), detail: p + '\n' + e.message }); }
}
const fromArgs = (argv, cwd) => {        // Linux-Dateimanager übergeben file://-Adressen
  const a = argv.slice(1).find(a => /\.labdraw$/i.test(a) && !a.startsWith('-'));
  if (!a) return null;
  try { return a.startsWith('file:') ? fileURLToPath(a) : path.resolve(cwd, a); } catch { return null; }
};

/* ---------- Fenster ---------- */
const stateFile = () => path.join(app.getPath('userData'), 'fenster.json');
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8')), b = s.bounds;
    const seen = screen.getAllDisplays().some(({ workArea: w }) => b.x < w.x + w.width - 80 && b.x + b.width > w.x + 80 && b.y >= w.y - 10 && b.y < w.y + w.height - 80);
    return seen ? s : {};
  } catch { return {}; }
}
function createWindow() {
  const s = loadState();
  win = new BrowserWindow({
    width: 1400, height: 900, ...s.bounds, minWidth: 900, minHeight: 600, show: false, title: 'LabDraw', backgroundColor: '#f4f6fa',
    ...(process.platform === 'linux' ? { icon: path.join(__dirname, '..', 'build', 'icon.png') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  if (s.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); });
  wc.on('did-start-loading', () => { ready = false; });
  wc.on('did-finish-load', () => { ready = true; if (pending) { const p = pending; pending = null; openPath(p); } });
  wc.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit') win.reload(); });
  win.on('close', e => { e.preventDefault(); askClose(); });
  win.loadURL(HOST + 'index.html');
}
async function askClose() {
  if (asking) return;
  asking = true;
  try {
    let dirty = false;
    if (ready) dirty = await Promise.race([call('dirty()').catch(() => false), new Promise(r => setTimeout(r, 4000, 'hängt'))]);
    if (dirty) {
      const stuck = dirty === 'hängt';
      const r = await dialog.showMessageBox(win, stuck
        ? { type: 'warning', message: T('LabDraw reagiert gerade nicht.', 'LabDraw is not responding.'), buttons: [T('Warten', 'Wait'), T('Trotzdem beenden', 'Quit anyway')], cancelId: 0, defaultId: 0 }
        : { type: 'question', message: T('Möchtest du die Änderungen an der Zeichnung speichern?', 'Do you want to save the changes to your drawing?'),
            detail: T('Ohne Speichern findest du den letzten Stand nur noch im Versionsverlauf.', 'If you don’t save, the last state is only available in the version history.'),
            buttons: [T('Speichern', 'Save'), T('Abbrechen', 'Cancel'), T('Nicht speichern', 'Don’t save')], defaultId: 0, cancelId: 1, noLink: true });
      if (stuck ? r.response === 0 : r.response === 1 || (r.response === 0 && !await call('save()'))) return;
    }
    fs.writeFileSync(stateFile(), JSON.stringify({ bounds: win.getNormalBounds(), max: win.isMaximized() }));
    session.defaultSession.flushStorageData();
    win.destroy();
    app.quit();
  } catch (e) { dialog.showErrorBox('LabDraw', e.message); } finally { asking = false; }
}

/* ---------- Menü: macOS braucht eine Menüleiste, sonst genügt das Menü in LabDraw ---------- */
function buildMenu() {
  if (!mac) { Menu.setApplicationMenu(null); return; }
  const cmd = (label, accelerator, c) => ({ label, accelerator, click: () => win && ready && call(`menu('${c}')`).catch(() => {}) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'LabDraw', submenu: [{ role: 'about', label: T('Über LabDraw', 'About LabDraw') }, { type: 'separator' }, { role: 'hide', label: T('LabDraw ausblenden', 'Hide LabDraw') }, { role: 'hideOthers', label: T('Andere ausblenden', 'Hide Others') }, { role: 'unhide', label: T('Alle einblenden', 'Show All') }, { type: 'separator' }, { role: 'quit', label: T('LabDraw beenden', 'Quit LabDraw') }] },
    { label: T('Ablage', 'File'), submenu: [cmd(T('Neue Zeichnung', 'New drawing'), 'Cmd+N', 'new'), cmd(T('Öffnen …', 'Open…'), 'Cmd+O', 'open'),
      { role: 'recentDocuments', label: T('Benutzte Dokumente', 'Open Recent'), submenu: [{ role: 'clearRecentDocuments', label: T('Einträge löschen', 'Clear Menu') }] }, { type: 'separator' },
      cmd(T('Speichern', 'Save'), 'Cmd+S', 'save'), cmd(T('Speichern unter …', 'Save As…'), 'Shift+Cmd+S', 'saveAs'), cmd(T('Exportieren …', 'Export…'), 'Cmd+E', 'export'), { type: 'separator' },
      cmd(T('Eigene Komponenten …', 'My Components…'), undefined, 'komp'), { label: T('Komponenten-Ordner öffnen', 'Open Components Folder'), click: () => kOpenDir().catch(() => {}) }, { type: 'separator' }, { role: 'close', label: T('Fenster schließen', 'Close Window') }] },
    { label: T('Bearbeiten', 'Edit'), submenu: [{ role: 'undo', label: T('Widerrufen', 'Undo') }, { role: 'redo', label: T('Wiederholen', 'Redo') }, { type: 'separator' }, { role: 'cut', label: T('Ausschneiden', 'Cut') }, { role: 'copy', label: T('Kopieren', 'Copy') }, { role: 'paste', label: T('Einsetzen', 'Paste') }, { role: 'selectAll', label: T('Alles auswählen', 'Select All') }] },
    { role: 'windowMenu', label: T('Fenster', 'Window'), submenu: [{ role: 'minimize', label: T('Im Dock ablegen', 'Minimize') }, { role: 'zoom', label: T('Zoomen', 'Zoom') }, { role: 'togglefullscreen', label: T('Vollbild', 'Full Screen') }] }
  ]));
}

/* ---------- Start ---------- */
app.setName('LabDraw');
protocol.registerSchemesAsPrivileged([{ scheme: 'labdraw', privileges: { standard: true, secure: true } }]);
app.on('open-file', (e, p) => { e.preventDefault(); openPath(p); });
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (e, argv, cwd) => { const p = fromArgs(argv, cwd); if (p) openPath(p); else if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    protocol.handle('labdraw', req => req.url === HOST + 'index.html'
      ? new Response(fs.readFileSync(PAGE), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'" } })
      : new Response('', { status: 404 }));
    session.defaultSession.setSpellCheckerLanguages([]);     // sonst lädt die Laufzeit ein Wörterbuch von Google
    session.defaultSession.setSpellCheckerEnabled(false);
    const ok = p => p === 'clipboard-sanitized-write' || p === 'fullscreen';
    session.defaultSession.setPermissionRequestHandler((w, p, cb) => cb(ok(p)));
    session.defaultSession.setPermissionCheckHandler((w, p) => ok(p));
    app.setAboutPanelOptions({ applicationName: 'LabDraw', applicationVersion: app.getVersion() + ' Beta', copyright: '© 2026 Siedestein · MIT-Lizenz' });
    lang = /^de/i.test(app.getLocale()) ? 'de' : 'en';
    pending = pending || fromArgs(process.argv, process.cwd());
    registerIpc(); buildMenu(); createWindow();
  });
}
