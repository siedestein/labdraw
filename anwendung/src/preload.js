// Verbindet die LabDraw-Oberfläche mit dem Betriebssystem. index.html bleibt unverändert:
// Es nutzt showSaveFilePicker/showOpenFilePicker, und die werden hier durch native Dialoge ersetzt.
const { contextBridge, ipcRenderer } = require('electron');

const api = {
  pickSave: o => ipcRenderer.invoke('pick-save', o),
  pickOpen: o => ipcRenderer.invoke('pick-open', o),
  read: t => ipcRenderer.invoke('read', t),
  write: (t, buf) => ipcRenderer.invoke('write', t, buf),
  kList: () => ipcRenderer.invoke('komp-list'),
  kWrite: (f, n, t) => ipcRenderer.invoke('komp-write', f, n, t),
  kRemove: f => ipcRenderer.invoke('komp-remove', f),
  kDir: () => ipcRenderer.invoke('komp-dir')
};

contextBridge.executeInMainWorld({
  args: [api],
  func: api => {
    const handle = f => ({
      kind: 'file', name: f.name,
      async getFile() { return new File([await api.read(f.token)], f.name); },
      async createWritable() {
        const parts = [];
        return {
          async write(d) { parts.push(d); },
          async close() {
            const err = await api.write(f.token, await new Blob(parts).arrayBuffer());
            if (err) throw new Error(err);
          }
        };
      }
    });
    const filters = o => (o.types || []).map(t => ({
      name: t.description || '', extensions: Object.values(t.accept).flat().map(e => e.replace(/^\./, ''))
    }));
    const abort = () => { throw new DOMException('Abgebrochen', 'AbortError'); };
    window.showSaveFilePicker = async (o = {}) => {
      const f = await api.pickSave({ name: o.suggestedName || '', filters: filters(o) });
      return f ? handle(f) : abort();
    };
    window.showOpenFilePicker = async (o = {}) => {
      const f = await api.pickOpen({ filters: filters(o) });
      return f ? [handle(f)] : abort();
    };
    // Ordner für eigene Komponenten. Ist das Objekt da, nutzt LabDraw ihn statt des Browser-Speichers.
    Object.defineProperty(window, 'labdrawKomp', { value: Object.freeze({ list: () => api.kList(), write: (f, n, t) => api.kWrite(f, n, t), remove: f => api.kRemove(f), openDir: () => api.kDir() }) });
    /* global kImport, isKomp, kParse, kOpen, tourI, endTour, pubKeep, expClose, isDirty, uiConfirm, loadText, saveDoc, newDoc, openFile, openDlg */
    const tidy = () => {               // Tour und offene Dialoge verlassen
      if (tourI >= 0) endTour();
      document.querySelectorAll('dialog[open]').forEach(d => { if (d.id !== 'splash') d.close(); });
      if (pubKeep) expClose();
    };
    const shell = {
      async open(f) {
        tidy();
        const h = handle(f), text = await (await h.getFile()).text();
        try { if (isKomp(kParse(text))) { kImport(text); return true; } } catch { /* Zeichnung oder ungültig: loadText meldet es */ }
        if (isDirty() && !await uiConfirm('Die Zeichnung hat ungespeicherte Änderungen. Trotzdem eine andere Datei öffnen? Der aktuelle Stand bleibt im Versionsverlauf.', 'Öffnen')) return false;
        loadText(text, f.name, /\.labdraw$/i.test(f.name) ? h : null);
        return true;
      },
      dirty() { if (tourI >= 0) endTour(); if (pubKeep) tidy(); return !!isDirty(); },
      async save() { tidy(); await saveDoc(); return !isDirty(); },
      menu(cmd) {
        if (tourI >= 0) return;
        const s = document.getElementById('splash');
        if ([...document.querySelectorAll('dialog[open]')].some(d => d !== s)) return;
        if (s && s.open) { if (cmd !== 'open' && cmd !== 'new') return; if (cmd === 'new') { s.close(); s.remove(); return; } }
        ({ new: newDoc, open: openFile, save: () => saveDoc(), saveAs: () => saveDoc(true), export: () => openDlg('export'), komp: () => kOpen() })[cmd]();
      }
    };
    Object.defineProperty(window, '__labdrawApp', { value: Object.freeze(shell) });
  }
});

window.addEventListener('DOMContentLoaded', () => {
  const send = () => ipcRenderer.send('lang', document.documentElement.lang);
  new MutationObserver(send).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  send();
});
