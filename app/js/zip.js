// ZIP schreiben und lesen, ohne die Videos in den Arbeitsspeicher zu laden.
// Geschrieben wird unkomprimiert: Videos sind schon komprimiert, es brächte nichts.
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
async function crc32(blob, onBytes) {
  let c = 0xffffffff;
  for (let o = 0; o < blob.size; o += 4 << 20) {
    const b = new Uint8Array(await blob.slice(o, o + (4 << 20)).arrayBuffer());
    for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
    onBytes(b.length);
  }
  return (c ^ 0xffffffff) >>> 0;
}
export const MAX = 0xfff00000; // knapp 4 GB, die Grenze des einfachen ZIP-Formats

// files: [{ path, blob, date }], Ordner enden auf "/" und haben keinen blob
export async function makeZip(files, progress, signal) {
  const enc = new TextEncoder(), parts = [], central = [];
  const total = files.reduce((s, f) => s + (f.blob?.size || 0), 0) || 1;
  if (total > MAX || files.length > 65000) throw new Error('Zu groß für eine ZIP-Datei (höchstens 4 GB). Wähle weniger aus.');
  let off = 0, done = 0;
  for (const f of files) {
    const name = enc.encode(f.path), size = f.blob?.size || 0, d = new Date(f.date || Date.now());
    const crc = f.blob ? await crc32(f.blob, (n) => { if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError'); done += n; progress?.(done / total); }) : 0;
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const day = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, 0, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, day, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, size, true); v.setUint32(o + 18, size, true); v.setUint16(o + 22, name.length, true); };
    const l = new DataView(new ArrayBuffer(30));
    l.setUint32(0, 0x04034b50, true); common(l, 4);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); common(c, 6);
    c.setUint32(38, f.blob ? 0 : 16, true); c.setUint32(42, off, true);
    parts.push(l.buffer, name); if (f.blob) parts.push(f.blob);
    central.push(c.buffer, name);
    off += 30 + name.length + size;
  }
  const cs = central.reduce((s, p) => s + p.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}

// Gibt [{ path, dir, size, blob(type) }] zurück
export async function readZip(zip) {
  const tail = new DataView(await zip.slice(Math.max(0, zip.size - 65557)).arrayBuffer());
  let p = tail.byteLength - 22;
  while (p >= 0 && tail.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) throw new Error('Das ist keine gültige ZIP-Datei.');
  const n = tail.getUint16(p + 10, true), size = tail.getUint32(p + 12, true), start = tail.getUint32(p + 16, true);
  if (start === 0xffffffff || n === 0xffff) throw new Error('ZIP-Dateien über 4 GB gehen nicht. Teile sie auf.');
  const buf = await zip.slice(start, start + size).arrayBuffer(), v = new DataView(buf), out = [];
  for (let i = 0, o = 0; i < n; i++) {
    if (o + 46 > v.byteLength || v.getUint32(o, true) !== 0x02014b50) throw new Error('Die ZIP-Datei ist beschädigt.');
    const flags = v.getUint16(o + 8, true), method = v.getUint16(o + 10, true), csize = v.getUint32(o + 20, true), usize = v.getUint32(o + 24, true);
    const nl = v.getUint16(o + 28, true), xl = v.getUint16(o + 30, true), cl = v.getUint16(o + 32, true), at = v.getUint32(o + 42, true);
    const raw = new Uint8Array(buf, o + 46, nl);
    let path;
    try { path = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { path = new TextDecoder('windows-1252').decode(raw); }
    path = path.normalize('NFC').replace(/\\/g, '/');
    o += 46 + nl + xl + cl;
    out.push({
      path, dir: path.endsWith('/'), size: usize,
      async blob(type = '') {
        if (flags & 1) throw new Error('Die ZIP-Datei ist mit einem Passwort geschützt.');
        const h = new DataView(await zip.slice(at, at + 30).arrayBuffer());
        if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Error('Die ZIP-Datei ist beschädigt.');
        const from = at + 30 + h.getUint16(26, true) + h.getUint16(28, true), data = zip.slice(from, from + csize, type);
        if (data.size !== csize) throw new Error('Die ZIP-Datei ist unvollständig.');
        if (method === 0) return data;
        if (method !== 8) throw new Error('Diese Art der Komprimierung wird nicht unterstützt.');
        const b = await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        return b.slice(0, b.size, type);
      },
    });
  }
  return out;
}
