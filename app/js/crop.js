// Ausschnitt aus einem Videobild wählen und als PNG in Originalauflösung sichern
const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const root = $('#crop'), area = $('#cropArea'), img = $('#cropImg'), box = $('#cropBox');
const RATIOS = [['Frei', 0], ['Ganzes Bild', -1], ['1:1', 1], ['16:9', 16 / 9], ['9:16', 9 / 16], ['4:3', 4 / 3], ['3:4', 3 / 4]];
const MIN = 16;
let o = null, r = null, ratio = 0, k = 1, busy = false; // r = Rahmen in Videopixeln, k = Bildschirm- je Videopixel
export const cropOpen = () => !root.hidden;

function grab() {
  const v = o.video;
  img.width = v.videoWidth; img.height = v.videoHeight;
  img.getContext('2d').drawImage(v, 0, 0);
  $('#cropNo').textContent = o.label();
}
function layout() {
  if (!o) return;
  const p = 18, w = area.clientWidth - 2 * p, h = area.clientHeight - 2 * p;
  k = Math.min(w / img.width, h / img.height);
  const left = (area.clientWidth - img.width * k) / 2, top = (area.clientHeight - img.height * k) / 2;
  Object.assign(img.style, { left: left + 'px', top: top + 'px', width: img.width * k + 'px', height: img.height * k + 'px' });
  Object.assign(box.style, { left: left + r.x * k + 'px', top: top + r.y * k + 'px', width: r.w * k + 'px', height: r.h * k + 'px' });
  const c = pixels();
  $('#cropSize').textContent = `${c.w} × ${c.h}`;
}
function pixels() {
  const x = clamp(Math.round(r.x), 0, img.width - 1), y = clamp(Math.round(r.y), 0, img.height - 1);
  return { x, y, w: clamp(Math.round(r.w), 1, img.width - x), h: clamp(Math.round(r.h), 1, img.height - y) };
}
function setRatio(q) {
  ratio = q;
  if (q === -1) { r = { x: 0, y: 0, w: img.width, h: img.height }; ratio = 0; }
  else if (q) {                                      // größter passender Rahmen um die bisherige Mitte
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, size = Math.max(r.w, r.h * q);
    const w = Math.min(size, img.width, img.height * q), h = w / q;
    r = { w, h, x: clamp(cx - w / 2, 0, img.width - w), y: clamp(cy - h / 2, 0, img.height - h) };
  }
  [...$('#ratios').children].forEach((b, i) => b.setAttribute('aria-pressed', RATIOS[i][1] === q));
  layout();
}
$('#ratios').append(...RATIOS.map(([t, q]) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => setRatio(q); return b; }));

/* ---------- Ziehen: Ecke, Kante oder ganzer Rahmen ---------- */
{
  let id = null, sx = 0, sy = 0, from = null, ex = 0, ey = 0;
  area.addEventListener('pointerdown', (e) => {
    if (id != null) return;
    const b = box.getBoundingClientRect(), x = e.clientX, y = e.clientY, near = 34;
    // bei kleinen Rahmen bleibt innen immer Platz zum Verschieben
    const inX = Math.min(near, b.width / 4), inY = Math.min(near, b.height / 4);
    ex = ey = 0;
    if (y > b.top - near && y < b.bottom + near) ex = Math.abs(x - b.left) < near && x < b.left + inX ? -1 : Math.abs(x - b.right) < near && x > b.right - inX ? 1 : 0;
    if (x > b.left - near && x < b.right + near) ey = Math.abs(y - b.top) < near && y < b.top + inY ? -1 : Math.abs(y - b.bottom) < near && y > b.bottom - inY ? 1 : 0;
    if (!ex && !ey && (x < b.left || x > b.right || y < b.top || y > b.bottom)) return;
    if (ratio && (ex || ey)) { ex ||= x < b.left + b.width / 2 ? -1 : 1; ey ||= y < b.top + b.height / 2 ? -1 : 1; }
    id = e.pointerId; area.setPointerCapture(id); sx = x; sy = y; from = { ...r };
  });
  area.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = (e.clientX - sx) / k, dy = (e.clientY - sy) / k, W = img.width, H = img.height, f = from;
    if (!ex && !ey) { r.x = clamp(f.x + dx, 0, W - f.w); r.y = clamp(f.y + dy, 0, H - f.h); return layout(); }
    let l = f.x, t = f.y, R = f.x + f.w, B = f.y + f.h;
    if (ex < 0) l = clamp(l + dx, 0, R - MIN); if (ex > 0) R = clamp(R + dx, l + MIN, W);
    if (ey < 0) t = clamp(t + dy, 0, B - MIN); if (ey > 0) B = clamp(B + dy, t + MIN, H);
    let w = R - l, h = B - t;
    if (ratio) {                                     // die gegenüberliegende Ecke bleibt fest
      const maxW = Math.min(ex < 0 ? R : W - l, (ey < 0 ? B : H - t) * ratio);
      w = clamp(Math.max(w, h * ratio), Math.min(MIN * Math.max(1, ratio), maxW), maxW); h = w / ratio;
      if (ex < 0) l = R - w; if (ey < 0) t = B - h;
    }
    r = { x: l, y: t, w, h };
    if (!ratio) [...$('#ratios').children].forEach((b, i) => b.setAttribute('aria-pressed', i === 0));
    layout();
  });
  const up = (e) => { if (e.pointerId === id) id = null; };
  area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
}

/* ---------- Ergebnis ---------- */
function render() {
  const p = pixels(), c = document.createElement('canvas');
  c.width = p.w; c.height = p.h;
  c.getContext('2d').drawImage(img, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('leer'))), 'image/png'));
}
const isPart = () => { const p = pixels(); return p.w < img.width || p.h < img.height; };
$('#cropSave').onclick = async () => { const s = o.save, part = isPart(); s(await render(), part); };
$('#cropCopy').onclick = async (e) => {
  const b = e.currentTarget;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': render() })]); b.textContent = 'Kopiert'; }
  catch { b.textContent = 'Ging nicht'; }
  setTimeout(() => { b.textContent = 'Kopieren'; }, 1400);
};
async function step(n) {
  if (busy) return;
  busy = true;
  const me = o;
  try { await me.step(n); if (o === me) { grab(); layout(); } } finally { busy = false; }
}
$('#cropPrev').onclick = () => step(-1);
$('#cropNext').onclick = () => step(1);
function close() { root.hidden = true; o = null; img.width = img.height = 1; }
$('#cropClose').onclick = close;
document.addEventListener('keydown', (e) => {
  if (!cropOpen() || document.querySelector('dialog[open]')) return;
  const f = { Escape: close, ArrowLeft: () => step(-1), ArrowRight: () => step(1) }[e.key];
  if (f) { e.preventDefault(); e.stopImmediatePropagation(); f(); }
}, true);
new ResizeObserver(layout).observe(area);

export function openCrop(opts) {
  o = opts; ratio = 0;
  root.hidden = false;
  $('#cropCopy').hidden = !(window.ClipboardItem && navigator.clipboard?.write);
  grab();
  const W = img.width, H = img.height;
  r = opts.area && opts.area.w >= MIN && opts.area.h >= MIN ? opts.area : { x: W * 0.1, y: H * 0.1, w: W * 0.8, h: H * 0.8 };
  setRatio(0);
}
