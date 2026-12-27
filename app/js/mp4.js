// Liest aus MP4/MOV-Dateien die exakte Anzeigezeit jedes einzelnen Bildes.
// Damit funktioniert Bild für Bild auch bei iPhone-Aufnahmen mit schwankender Bildrate.
// read(offset, length) -> Promise<ArrayBuffer>, size = Dateigröße

const type = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

function* boxes(dv, start, end) {
  let o = start;
  while (o + 8 <= end) {
    let size = dv.getUint32(o), head = 8;
    if (size === 1) { size = Number(dv.getBigUint64(o + 8)); head = 16; }
    else if (size === 0) size = end - o;
    if (size < head) return;
    yield { type: type(dv, o + 4), start: o + head, end: Math.min(o + size, end) };
    o += size;
  }
}
const child = (dv, b, t) => { for (const c of boxes(dv, b.start, b.end)) if (c.type === t) return c; };

async function loadMoov(read, size) {
  let o = 0;
  for (let i = 0; i < 200 && o + 8 <= size; i++) {
    const dv = new DataView(await read(o, Math.min(16, size - o)));
    let n = dv.getUint32(0);
    const t = type(dv, 4);
    if (n === 1 && dv.byteLength >= 16) n = Number(dv.getBigUint64(8));
    else if (n === 0) n = size - o;
    if (n < 8) return null;
    if (t === 'moov') return n > 200e6 ? null : new DataView(await read(o, n));
    if (i === 0 && !['ftyp', 'wide', 'free', 'skip', 'mdat'].includes(t)) return null;
    o += n;
  }
  return null;
}

export async function frameTimes(read, size) {
  const dv = await loadMoov(read, size);
  if (!dv) return null;
  const moov = boxes(dv, 0, dv.byteLength).next().value;
  const mvhd = child(dv, moov, 'mvhd');
  const movieScale = dv.getUint32(mvhd.start + (dv.getUint8(mvhd.start) === 1 ? 20 : 12));
  for (const trak of boxes(dv, moov.start, moov.end)) {
    if (trak.type !== 'trak') continue;
    const mdia = child(dv, trak, 'mdia');
    const hdlr = mdia && child(dv, mdia, 'hdlr');
    if (!hdlr || type(dv, hdlr.start + 8) !== 'vide') continue;
    const mdhd = child(dv, mdia, 'mdhd');
    const scale = dv.getUint32(mdhd.start + (dv.getUint8(mdhd.start) === 1 ? 20 : 12));
    const stbl = child(dv, child(dv, mdia, 'minf'), 'stbl');
    const stts = child(dv, stbl, 'stts'), ctts = child(dv, stbl, 'ctts');

    let count = 0;
    const nT = dv.getUint32(stts.start + 4);
    for (let i = 0; i < nT; i++) count += dv.getUint32(stts.start + 8 + i * 8);
    if (count < 2) continue; // Vorschaubild-Spur oder fragmentiertes MP4

    const pts = new Float64Array(count);
    let k = 0, t = 0;
    for (let i = 0; i < nT; i++) {
      const n = dv.getUint32(stts.start + 8 + i * 8), d = dv.getUint32(stts.start + 12 + i * 8);
      for (let j = 0; j < n; j++) { pts[k++] = t; t += d; }
    }
    const end = t;
    if (ctts) {
      const nC = dv.getUint32(ctts.start + 4);
      k = 0;
      for (let i = 0; i < nC; i++) {
        const n = dv.getUint32(ctts.start + 8 + i * 8), d = dv.getInt32(ctts.start + 12 + i * 8);
        for (let j = 0; j < n && k < count; j++) pts[k++] += d;
      }
    }

    // Schnittliste: Verschiebung zwischen Datei-Zeit und angezeigter Zeit
    let delay = 0, mediaStart = 0, mediaEnd = Infinity;
    const edts = child(dv, trak, 'edts'), elst = edts && child(dv, edts, 'elst');
    if (elst) {
      const v1 = dv.getUint8(elst.start) === 1, n = dv.getUint32(elst.start + 4), step = v1 ? 20 : 12;
      for (let i = 0; i < n; i++) {
        const o = elst.start + 8 + i * step;
        const dur = v1 ? Number(dv.getBigUint64(o)) : dv.getUint32(o);
        const mt = v1 ? Number(dv.getBigInt64(o + 8)) : dv.getInt32(o + 4);
        if (mt < 0) { delay += dur / movieScale; continue; }
        mediaStart = mt;
        if (dur) mediaEnd = mt + (dur / movieScale) * scale;
        break;
      }
    }
    pts.sort();
    const frameLen = (end / count) || 1;
    const out = [];
    for (let i = 0; i < count; i++) {
      const next = i + 1 < count ? pts[i + 1] : pts[i] + frameLen;
      // kleine Toleranz wegen Rundung in der Schnittliste
      if (next <= mediaStart + frameLen * 0.01 || pts[i] >= mediaEnd - frameLen * 0.05) continue;
      out.push(Math.max(0, (pts[i] - mediaStart) / scale) + delay);
    }
    if (out.length < 2) continue;
    const times = Float64Array.from(out);
    return { times, fps: (times.length - 1) / (times[times.length - 1] - times[0]) };
  }
  return null;
}

export const blobReader = (blob) => (o, n) => blob.slice(o, o + n).arrayBuffer();
export const urlReader = (url) => async (o, n) => {
  const r = await fetch(url, { headers: { Range: `bytes=${o}-${o + n - 1}` } });
  if (r.status !== 206) throw new Error('Range nicht unterstützt');
  return r.arrayBuffer();
};
