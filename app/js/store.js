// Speicher auf dem Gerät (IndexedDB): "items" = Infos, "parts" = Videodaten in Stücken, "folders" = Ordnerpfade wie "Urlaub/2026"
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('bildfang', 2);
  r.onupgradeneeded = () => {
    const has = r.result.objectStoreNames;
    if (!has.contains('items')) r.result.createObjectStore('items', { keyPath: 'id' });
    if (!has.contains('parts')) r.result.createObjectStore('parts', { keyPath: ['id', 'n'] });
    if (!has.contains('folders')) r.result.createObjectStore('folders', { keyPath: 'path' });
  };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
  r.onerror = () => { dbp = null; no(r.error); };
});
async function tx(store, mode, fn) {
  let t;
  try { t = (await open()).transaction(store, mode); }
  catch { dbp = null; t = (await open()).transaction(store, mode); } // iOS trennt die Datenbank manchmal im Hintergrund
  return new Promise((ok, no) => {
    const rq = fn(...[].concat(store).map((s) => t.objectStore(s)));
    t.oncomplete = () => ok(rq?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('Speichern abgebrochen'));
  });
}
const range = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export const items = () => tx('items', 'readonly', (s) => s.getAll());
export const getItem = (id) => tx('items', 'readonly', (s) => s.get(id));
export const putItem = (it) => tx('items', 'readwrite', (s) => s.put(it));
export const putPart = (id, n, blob) => tx('parts', 'readwrite', (s) => s.put({ id, n, blob }));
export const countParts = (id) => tx('parts', 'readonly', (s) => s.count(range(id)));
export const removeItem = (id) => tx(['items', 'parts'], 'readwrite', (i, p) => { i.delete(id); p.delete(range(id)); });
export async function patchItem(id, patch) {
  // Lesen und Schreiben in einem Schritt, damit sich Änderungen nicht überholen
  return tx('items', 'readwrite', (s) => { const r = s.get(id); r.onsuccess = () => { if (r.result) s.put({ ...r.result, ...patch }); }; });
}
export async function getBlob(item) {
  const parts = await tx('parts', 'readonly', (s) => s.getAll(range(item.id)));
  if (!parts.length) throw new Error('Die Videodaten fehlen auf diesem Gerät.');
  return new Blob(parts.map((p) => p.blob), { type: item.mime || 'video/mp4' });
}

/* ---------- Ordner ---------- */
export const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const inside = (p, root) => !root || p === root || (p || '').startsWith(root + '/');
export async function folders() {
  const [saved, its] = [await tx('folders', 'readonly', (s) => s.getAll()), await items()];
  const all = new Set();
  // auch Elternordner und Ordner, die nur an Dateien stehen
  for (let p of [...saved.map((f) => f.path), ...its.map((i) => i.folder)]) for (; p; p = parentOf(p)) all.add(p);
  return [...all].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
}
export const addFolder = (path) => tx('folders', 'readwrite', (s) => { for (let p = path; p; p = parentOf(p)) s.put({ path: p }); });
// Alle Pfade unter "from" umschreiben; to(path) gibt den neuen Pfad oder null (= Hauptordner) zurück
const rewrite = (from, to) => tx(['items', 'folders'], 'readwrite', (it, fo) => {
  const a = fo.getAll(), b = it.getAll();
  a.onsuccess = () => { for (const { path } of a.result) if (inside(path, from)) { fo.delete(path); const n = to(path); if (n) fo.put({ path: n }); } };
  b.onsuccess = () => { for (const i of b.result) if (i.folder && inside(i.folder, from)) it.put({ ...i, folder: to(i.folder) || null }); };
});
export async function moveFolder(from, target) {
  await rewrite(from, (p) => target + p.slice(from.length));
  await addFolder(target);
}
// Ordner auflösen: der Inhalt rutscht eine Ebene höher
export const dissolveFolder = (path) => rewrite(path, (p) => [parentOf(path), p.slice(path.length + 1)].filter(Boolean).join('/'));
export async function deleteFolder(path) {
  for (const i of await items()) if (i.folder && inside(i.folder, path)) await removeItem(i.id);
  await rewrite(path, () => null);
}
