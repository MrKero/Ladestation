// Player mit exaktem Bild-für-Bild-Modus.
// Grundregel der Bedienung: läuft das Video, steuern Gesten die Zeit. Steht es, steuern sie einzelne Bilder.
import { frameTimes, blobReader, urlReader } from './mp4.js';
import { openCrop, cropOpen } from './crop.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad = (n, l = 2) => String(Math.floor(n)).padStart(l, '0');
export const clock = (t) => { t = Math.max(0, t || 0); const h = Math.floor(t / 3600); return (h ? h + ':' + pad((t / 60) % 60) : Math.floor(t / 60)) + ':' + pad(t % 60); };
const num = (n) => n.toLocaleString('de-DE');

const root = $('#player'), stage = $('#stage'), video = $('#video'), wheel = $('#wheel'), line = $('#line');
let cur = null;          // { item, times, fps, url, cues, onSave }
let idx = 0;             // aktuelles Bild
let pos = 0;             // Position des Bildrads (mit Nachkommastellen)
let zoom = 1, panX = 0, panY = 0;
let loop = { a: null, b: null };
let rate = 1, session = 0;

/* ---------- Zeit <-> Bild ---------- */
const count = () => cur.times ? cur.times.length : Math.max(1, Math.round((video.duration || 0) * cur.fps));
const start = (i) => cur.times ? cur.times[i] : i / cur.fps;
function middle(i) {
  // In die Mitte des Bildes springen: so landet jeder Browser sicher auf genau diesem Bild
  const a = start(i), b = i + 1 < count() ? start(i + 1) : a + 1 / cur.fps;
  return Math.min(a + (b - a) / 2, (video.duration || Infinity) - 0.0005);
}
function frameAt(t) {
  t += 1e-4;
  if (!cur.times) return clamp(Math.floor(t * cur.fps), 0, count() - 1);
  let lo = 0, hi = cur.times.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cur.times[m] <= t) lo = m; else hi = m - 1; }
  return lo;
}

/* ---------- Springen: es läuft immer nur ein Sprung, danach sofort der neueste ---------- */
let want = null, seekTimer;
function seek(t) {
  want = clamp(t, 0, Math.max(0, (video.duration || 0) - 0.0005));
  pump();
}
function pump() {
  if (want == null || video.seeking || !video.duration) return;
  const t = want;
  want = null;
  if (Math.abs(video.currentTime - t) < 1e-5) return;
  video.currentTime = t;
}
video.addEventListener('seeked', () => { pump(); if (want == null && !video.seeking) paint(); });

const hasFrames = () => cur && cur.item.kind !== 'audio';
function goto(i, fromWheel) {
  if (!cur) return;
  idx = clamp(i, 0, count() - 1);
  if (!fromWheel) { spin = 0; pos = idx; }
  seek(middle(idx));
  paint();
}
function step(n) {
  if (!hasFrames()) return seek(video.currentTime + n * 5);
  if (!video.paused) { pause(); }
  goto(idx + n);
  if ($('#frames').hidden) bubble(`Bild ${num(idx + 1)}`);    // ohne offenes Bildrad trotzdem sehen, wo man ist
}

/* ---------- Abspielen ---------- */
const playing = () => cur && !video.paused && !video.ended;
function play() {
  if (!cur) return;
  spin = 0;
  const t = want;                                             // ein noch offener Sprung darf nicht verloren gehen
  want = null; shown = null;
  if (hasFrames() ? idx >= count() - 1 : video.ended && t == null) video.currentTime = loop.b != null ? loop.a : 0;
  else if (t != null) video.currentTime = t;
  video.playbackRate = rate;
  video.play().catch(() => {});
}
function pause() {
  video.pause();
  if (hasFrames()) { idx = frameAt(shown ?? video.currentTime); pos = idx; seek(middle(idx)); }
  paint();
}
const toggle = () => (playing() ? pause() : play());

let shown = null; // Zeit des zuletzt wirklich gezeigten Bildes
let painted = null; // wie shown, aber auch während eines Sprungs
let frameCb = 0;  // genau eine laufende Anmeldung, auch nach mehrfachem Öffnen
function onFrame(_, m) {
  frameCb = cur ? video.requestVideoFrameCallback(onFrame) : 0;
  painted = m.mediaTime;
  if (!cur || video.seeking) return;                          // Bild von vor dem Sprung nicht mehr werten
  shown = m.mediaTime;
  if (playing()) { idx = frameAt(shown); pos = idx; checkLoop(shown); }
}
function checkLoop(t) {
  if (loop.a != null && loop.b != null && t >= loop.b - 1e-4) { shown = null; video.currentTime = loop.a + 0.0005; }
}
/* ---------- Umgebungslicht: die Farben des Videos schimmern durch das Glas ---------- */
const amb = $('#amb'), ax = amb.getContext('2d');
let ambAt = 0;
function glow(now, force) {
  if (!force && now - ambAt < 250) return;
  ambAt = now;
  const src = cur?.cover || (video.readyState >= 2 && video.videoWidth ? video : null);
  if (!src) return;
  try { ax.globalAlpha = force ? 1 : 0.35; ax.drawImage(src, 0, 0, 16, 16); } catch { /* Bild noch nicht bereit */ }
}
let raf = 0;
function tick(now) {
  if (!cur) return;
  glow(now || 0);
  if (playing()) {
    if (!video.requestVideoFrameCallback || !hasFrames()) { idx = frameAt(video.currentTime); pos = idx; checkLoop(video.currentTime); }
    paint();
  } else if (spin) moveWheel();
  raf = requestAnimationFrame(tick);
}

/* ---------- Anzeige ---------- */
const lcd = $('#frameNo'), lcdT = $('#timeNo');
function paint() {
  if (!cur) return;
  const p = playing(), t = p ? video.currentTime : hasFrames() ? start(idx) : (want ?? video.currentTime), d = video.duration || 0;
  root.classList.toggle('playing', p);
  $('#play').setAttribute('aria-label', p ? 'Pause' : 'Abspielen');
  if (hasFrames()) {
    lcd.textContent = `Bild ${num(idx + 1)}`;
    $('#frameAll').textContent = `von ${num(count())}`;
  } else { lcd.textContent = clock(t); $('#frameAll').textContent = ''; }
  $('#tNow').textContent = clock(t); $('#tLeft').textContent = '−' + clock(d - t);
  lcdT.textContent = `${clock(t)}${hasFrames() ? ',' + pad((t % 1) * 1000, 3) : ''} / ${clock(d)}`;
  line.style.setProperty('--p', d ? t / d : 0);
  line.setAttribute('aria-valuenow', Math.round(t));
  line.setAttribute('aria-valuemax', Math.round(d));
  line.setAttribute('aria-valuetext', clock(t));
  const sub = cur.cues && cur.subsOn ? cur.cues.filter((c) => t >= c.a && t < c.b).map((c) => c.text).join('\n') : '';
  if ($('#subs').textContent !== sub) $('#subs').textContent = sub;
  drawWheel();
}
function paintMarks() {
  const d = video.duration || 1, box = $('#marks');
  box.replaceChildren();
  for (const m of cur.item.marks || []) {
    const i = document.createElement('i');
    i.style.left = (m / d) * 100 + '%';
    box.append(i);
  }
  const l = $('#loop');
  l.hidden = loop.a == null;
  if (loop.a != null) { l.style.left = (loop.a / d) * 100 + '%'; l.style.right = (loop.b != null ? 100 - (loop.b / d) * 100 : 100 - (loop.a / d) * 100 - 0.6) + '%'; }
  $('#ab').textContent = loop.a == null ? 'A–B' : loop.b == null ? 'B setzen' : 'A–B aus';
  $('#ab').setAttribute('aria-pressed', loop.a != null);
}

/* ---------- Bildrad ---------- */
const GAP = 15; // Breite eines Bildes auf dem Rad in Pixeln
let spin = 0, wheelW = 0, wheelH = 0;
const cx = wheel.getContext('2d');
function sizeWheel() {
  const r = wheel.getBoundingClientRect(), s = Math.min(3, devicePixelRatio || 1);
  wheelW = r.width; wheelH = r.height;
  wheel.width = Math.round(r.width * s); wheel.height = Math.round(r.height * s);
  cx.setTransform(s, 0, 0, s, 0, 0);
  if (cur) drawWheel();
}
function drawWheel() {
  if (!wheelW || !hasFrames()) return;
  const w = wheelW, h = wheelH, mid = w / 2, n = count();
  cx.clearRect(0, 0, w, h);
  const from = Math.max(0, Math.floor(pos - mid / GAP) - 1), to = Math.min(n - 1, Math.ceil(pos + mid / GAP) + 1);
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.font = '600 12px -apple-system, system-ui, sans-serif';
  const low = h < 60; // Querformat: flaches Rad ohne Lochung
  const marks = new Set((cur.item.marks || []).map(frameAt));
  for (let i = from; i <= to; i++) {
    const x = mid + (i - pos) * GAP, fade = 1 - (Math.abs(x - mid) / mid) ** 2, big = (i + 1) % 10 === 0;
    cx.globalAlpha = Math.max(0, fade);
    const mk = marks.has(i), top = low ? 8 : 19, len = low ? h - 30 : h - 50;
    if (!low) {                                             // Perforation wie bei einem Filmstreifen
      cx.fillStyle = '#ffffff2b';
      cx.beginPath(); cx.roundRect(x - 4, 6, 8, 6, 2); cx.fill();
    }
    cx.fillStyle = mk ? '#ff6961' : big ? '#fff' : '#ffffffa6';
    cx.beginPath(); cx.roundRect(x - (mk ? 1.5 : 1), big || mk ? top : top + len * 0.2, mk ? 3 : 2, big || mk ? len : len * 0.6, 1); cx.fill();
    if (big && Math.abs(x - mid) > 13) cx.fillText(num(i + 1), x, h - (low ? 11 : 15));
  }
  cx.globalAlpha = 1;
}
function moveWheel() {
  pos += spin; spin *= 0.94;
  if (pos < 0 || pos > count() - 1) { pos = clamp(pos, 0, count() - 1); spin = 0; }
  if (Math.abs(spin) < 0.03) { spin = 0; pos = Math.round(pos); }
  setPos();
}
function setPos() {
  const i = clamp(Math.round(pos), 0, count() - 1);
  if (i !== idx) goto(i, true); else drawWheel();
}
{
  let id = null, lastX = 0, lastT = 0, v = 0, moved = 0;
  wheel.addEventListener('pointerdown', (e) => {
    if (id != null || !hasFrames()) return;
    id = e.pointerId; wheel.setPointerCapture(id);
    if (!video.paused) pause();
    spin = 0; v = 0; moved = 0; lastX = e.clientX; lastT = e.timeStamp;
  });
  wheel.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - lastX, dt = Math.max(1, e.timeStamp - lastT);
    lastX = e.clientX; lastT = e.timeStamp; moved += Math.abs(dx);
    v = v * 0.6 + (-dx / GAP / dt) * 16 * 0.4;
    pos = clamp(pos - dx / GAP, 0, count() - 1);
    setPos();
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (moved < 6 && e.type === 'pointerup') {               // Antippen: zu diesem Bild
      const r = wheel.getBoundingClientRect();
      return goto(Math.round(pos + (e.clientX - r.left - r.width / 2) / GAP));
    }
    if (e.timeStamp - lastT > 80) v = 0;
    if (Math.abs(v) > 0.12) spin = clamp(v, -6, 6); else { pos = Math.round(pos); setPos(); drawWheel(); }
  };
  wheel.addEventListener('pointerup', up);
  wheel.addEventListener('pointercancel', up);
}

/* ---------- Zeitleiste (Finger nach oben ziehen = feiner) ---------- */
{
  let id = null, last = 0, t = 0, was = false;
  const set = () => { const f = hasFrames(); if (f) { idx = frameAt(t); pos = idx; seek(middle(idx)); } else seek(t); paint(); };
  line.addEventListener('pointerdown', (e) => {
    if (id != null || !cur) return;
    id = e.pointerId; line.setPointerCapture(id); was = playing(); spin = 0;
    if (was) video.pause();
    const r = line.getBoundingClientRect();
    t = clamp((e.clientX - r.left) / r.width, 0, 1) * (video.duration || 0); last = e.clientX;
    line.classList.add('drag'); set();
  });
  line.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const r = line.getBoundingClientRect(), up = r.top - e.clientY;
    const fine = up > 180 ? 0.1 : up > 110 ? 0.25 : up > 50 ? 0.5 : 1;
    t = clamp(t + ((e.clientX - last) / r.width) * (video.duration || 0) * fine, 0, video.duration || 0);
    last = e.clientX;
    bubble(clock(t) + (fine < 1 ? `  ·  fein ${{ 0.5: '½', 0.25: '¼', 0.1: '⅒' }[fine]}` : ''), true);
    set();
  });
  const up = (e) => { if (e.pointerId !== id) return; id = null; line.classList.remove('drag'); bubble(); if (was) play(); };
  line.addEventListener('pointerup', up); line.addEventListener('pointercancel', up);
  line.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); seekBy(e.key === 'ArrowUp' ? 10 : -10); } });
}

/* ---------- Hinweisblase ---------- */
let bubbleT;
export function bubble(text, stay) {
  const b = $('#bubble');
  clearTimeout(bubbleT);
  if (!text) { b.classList.remove('on'); return; }
  b.textContent = text; b.classList.add('on');
  if (!stay) bubbleT = setTimeout(() => b.classList.remove('on'), 800);
}
let fxT;
function skipFx(side, s) {
  const f = $('#skip');
  bubble();
  f.className = side < 0 ? 'l' : 'r';
  f.lastElementChild.textContent = `${s} Sekunden`;
  void f.offsetWidth;                                         // Animation neu starten
  f.classList.add('on');
  clearTimeout(fxT); fxT = setTimeout(() => { f.className = ''; }, 650);
}
function seekBy(s) {
  const t = clamp((want != null ? want : !playing() && hasFrames() ? start(idx) : video.currentTime) + s, 0, video.duration || 0);
  if (playing()) { want = null; shown = null; video.currentTime = t; } else if (hasFrames()) goto(frameAt(t)); else { seek(t); paint(); }
  bubble(`${s > 0 ? '+' : '−'}${Math.abs(s)} s`);
}

/* ---------- Halten = weiterlaufen lassen, wird langsam schneller ---------- */
let holdRun = 0;
function holdStep(dir) {
  const me = ++holdRun, t0 = performance.now();
  let next = 0;
  const go = (now) => {
    if (me !== holdRun || !cur) return;
    const fps = clamp(6 + ((now - t0) / 1000) * 8, 6, 30);
    // erst weiter, wenn das vorige Bild wirklich zu sehen ist
    if (now >= next && !video.seeking && want == null) { goto(idx + dir); next = now + 1000 / fps; }
    requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}
const holdStop = () => { holdRun++; };
for (const [sel, dir] of [['#prev', -1], ['#next', 1]]) {
  const b = $(sel); let t;
  b.addEventListener('pointerdown', (e) => {
    b.setPointerCapture(e.pointerId); step(dir);
    if (hasFrames()) t = setTimeout(() => holdStep(dir), 350);
  });
  for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { clearTimeout(t); holdStop(); });
  b.addEventListener('click', (e) => { if (e.detail === 0) step(dir); }); // Tastatur / VoiceOver
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

/* ---------- Zoom ---------- */
function applyZoom() {
  const w = stage.clientWidth, h = stage.clientHeight;
  zoom = clamp(zoom, 1, 12);
  panX = clamp(panX, (-w * (zoom - 1)) / 2, (w * (zoom - 1)) / 2);
  panY = clamp(panY, (-h * (zoom - 1)) / 2, (h * (zoom - 1)) / 2);
  video.style.transform = zoom === 1 ? '' : `translate(${panX}px,${panY}px) scale(${zoom})`;
  $('#zoomOut').hidden = zoom === 1;
  $('#zoomOut').textContent = `${zoom.toFixed(1).replace('.', ',')}× zurücksetzen`;
}
function zoomAt(z, x, y) {
  const r = stage.getBoundingClientRect(), px = x - r.left - r.width / 2, py = y - r.top - r.height / 2;
  z = clamp(z, 1, 12);
  panX = px - ((px - panX) * z) / zoom; panY = py - ((py - panY) * z) / zoom; zoom = z;
  applyZoom();
}
const resetZoom = () => { zoom = 1; panX = panY = 0; applyZoom(); };

/* ---------- Gesten auf dem Bild ---------- */
{
  const pts = new Map();
  let mode = null, x0 = 0, y0 = 0, lx = 0, ly = 0, t0 = 0, base = 0, holdT, pinch = null, lastTap = null, tapT, was = false;
  const zone = (x) => { const r = stage.getBoundingClientRect(), f = (x - r.left) / r.width; return f < 0.4 ? -1 : f > 0.6 ? 1 : 0; };
  const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

  stage.addEventListener('pointerdown', (e) => {
    if (!cur || e.target.closest('button') || (e.pointerType === 'mouse' && e.button)) return;
    stage.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    clearTimeout(holdT);
    if (pts.size === 2) {
      if (mode === 'hold') endHold();
      if (mode === 'scrub' && was) play();
      if (mode === 'close') root.style.transform = '';
      bubble();
      mode = 'pinch'; pinch = two();
      return;
    }
    if (pts.size > 2) return;
    mode = 'maybe'; x0 = lx = e.clientX; y0 = ly = e.clientY; t0 = e.timeStamp;
    const z = zone(e.clientX);
    holdT = setTimeout(() => {
      if (mode !== 'maybe') return;
      if (playing()) { mode = 'hold'; video.playbackRate = 2; bubble('2× solange du hältst', true); }
      else if (z && hasFrames()) { mode = 'hold'; holdStep(z); }
    }, 380);
  });

  stage.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (mode === 'pinch' && pts.size === 2) {
      const n = two();
      panX += n.x - pinch.x; panY += n.y - pinch.y;
      zoomAt((zoom * n.d) / pinch.d, n.x, n.y);
      pinch = n;
      return;
    }
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (mode === 'maybe' && Math.hypot(dx, dy) > 9) {
      clearTimeout(holdT);
      if (zoom > 1) mode = 'pan';
      else if (Math.abs(dx) > Math.abs(dy)) {
        mode = 'scrub'; was = playing(); x0 = e.clientX; spin = 0;
        base = was || !hasFrames() ? video.currentTime : idx;
        if (was) video.pause();
      } else mode = dy > 0 ? 'close' : 'none';
    }
    if (mode === 'pan') { panX += e.clientX - lx; panY += e.clientY - ly; applyZoom(); }
    if (mode === 'scrub') {
      const d = e.clientX - x0;
      if (!was && hasFrames()) {                              // Pause: 10 Pixel = 1 Bild
        const n = Math.trunc(d / 10), i = clamp(base + n, 0, count() - 1);
        if (i !== idx) goto(i);
        bubble(`${n < 0 ? '−' : '+'}${Math.abs(n)} ${Math.abs(n) === 1 ? 'Bild' : 'Bilder'}`, true);
      } else {                                                // läuft: Zeit suchen
        const span = Math.min(90, video.duration || 0), t = clamp(base + (d / stage.clientWidth) * span, 0, video.duration || 0);
        if (hasFrames()) { idx = frameAt(t); pos = idx; }
        seek(t); paint();
        const s = Math.round(t - base);
        bubble(`${clock(t)}   ${s < 0 ? '−' : '+'}${Math.abs(s)} s`, true);
      }
    }
    if (mode === 'close') root.style.transform = `translateY(${Math.max(0, dy) * 0.6}px)`;
    lx = e.clientX; ly = e.clientY;
  });

  const endHold = () => { holdStop(); video.playbackRate = rate; bubble(); };
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    clearTimeout(holdT);
    if (mode === 'pinch') { if (zoom < 1.05) resetZoom(); if (!pts.size) mode = null; return; }
    const m = mode; mode = null;
    if (m === 'hold') endHold();
    if (m === 'scrub') { bubble(); if (was) play(); }
    if (m === 'close') {
      root.style.transform = '';
      if (e.type === 'pointerup' && e.clientY - y0 > 110) close();
    }
    if (m === 'maybe' && e.type === 'pointerup' && e.timeStamp - t0 < 380) tap(e.clientX, e.clientY, e.timeStamp);
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  function tap(x, y, t) {
    const z = zone(x);
    const dbl = lastTap && lastTap.z === z && t - lastTap.t < (lastTap.n ? 600 : 300);
    clearTimeout(tapT);
    if (dbl) {
      if (!z) { lastTap = null; if (zoom > 1) resetZoom(); else zoomAt(2.5, x, y); return; }
      const n = (lastTap.n || 0) + 1;                         // weiter tippen = weiter springen
      if (lastTap.from != null) goto(lastTap.from);           // das eine Bild vom ersten Tipp zurücknehmen
      lastTap = { t, z, n };
      seekBy(z * 10); skipFx(z, n * 10);
      return;
    }
    if (!playing() && z && hasFrames()) {                     // Pause: ein Tipp = 1 Bild, ohne Wartezeit
      lastTap = { t, z, from: idx };
      return step(z);
    }
    lastTap = { t, z };
    tapT = setTimeout(() => root.classList.toggle('bare'), 300);
  }
  stage.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || zoom > 1) zoomAt(zoom * Math.exp(-e.deltaY / 200), e.clientX, e.clientY); else step(e.deltaY > 0 ? 1 : -1); }, { passive: false });
}

/* ---------- Bild sichern ---------- */
async function settled() {
  if (!video.paused) pause();
  // warten, bis das angeforderte Bild wirklich steht
  for (let i = 0; i < 60 && (video.seeking || want != null); i++) await new Promise((r) => setTimeout(r, 25));
  // Nach dem Sprung dauert es bei viel Last noch einen Moment, bis das neue Bild auch gezeichnet ist
  if (cur && video.requestVideoFrameCallback) for (let i = 0; i < 40 && cur && (painted == null || frameAt(painted) !== idx); i++) await new Promise((r) => setTimeout(r, 15));
}
async function cutOut() {
  if (!hasFrames()) return;
  await settled();
  if (!cur || !video.videoWidth) return;
  const vw = video.videoWidth, vh = video.videoHeight, w = stage.clientWidth, h = stage.clientHeight, k = Math.min(w / vw, h / vh);
  let area = null;
  if (zoom > 1) {                                             // herangezoomt: sichtbaren Teil vorschlagen
    const X = (p) => clamp((p - panX) / zoom / k + vw / 2, 0, vw), Y = (p) => clamp((p - panY) / zoom / k + vh / 2, 0, vh);
    area = { x: X(-w / 2), y: Y(-h / 2), w: X(w / 2) - X(-w / 2), h: Y(h / 2) - Y(-h / 2) };
  }
  openCrop({
    video, area,
    label: () => `Bild ${num(idx + 1)}`,
    step: async (n) => { goto(idx + n); await settled(); },
    save: (blob, part) => cur?.share(blob, `${cur.item.title.slice(0, 60)} - Bild ${idx + 1}${part ? ' Ausschnitt' : ''}.png`),
  });
}
async function saveFrame() {
  if (!hasFrames()) return;
  await settled();
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!blob) return bubble('Bild konnte nicht gesichert werden');
  cur.share(blob, `${cur.item.title.slice(0, 60)} - Bild ${idx + 1}.png`);
}

/* ---------- Knöpfe ---------- */
$('#play').onclick = toggle;
$('#shot').onclick = saveFrame;
$('#cut').onclick = cutOut;
$('#zoomOut').onclick = resetZoom;
$('#closePlayer').onclick = () => close();
$('#ab').onclick = () => {
  const t = hasFrames() ? start(idx) : video.currentTime;
  if (loop.a == null) { loop.a = t; bubble('Anfang gesetzt'); }
  else if (loop.b == null) {
    if (Math.abs(t - loop.a) < 0.02) return bubble('Erst zum Ende gehen');
    loop = { a: Math.min(loop.a, t), b: Math.max(loop.a, t) }; bubble('Schleife an');
  } else { loop = { a: null, b: null }; bubble('Schleife aus'); }
  paintMarks();
};
/* Aufklapper: beim Öffnen eines Videos sind beide zu */
function fold(btn, box, open) { btn.setAttribute('aria-expanded', String(open)); box.hidden = !open; if (open && box.id === 'frames') sizeWheel(); }
const folds = [[$('#tglFrames'), $('#frames')], [$('#tglTools'), $('#tools')]];
for (const [b, box] of folds) b.onclick = () => { fold(b, box, box.hidden); if (box.id === 'frames' && !box.hidden && playing()) pause(); };

/* ---------- Tempo: tippen = nächste Stufe, halten und wischen = frei wählen ---------- */
const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3], TAPS = [1, 1.5, 2, 0.5, 0.25, 0.1];
const rateText = (v) => String(v).replace('.', ',') + '×';
{
  const b = $('#rate'), pop = $('#speed'), list = $('#speedList');
  let id = null, t, y0 = 0, open = false, before = 1;
  list.append(...RATES.toReversed().map((v) => { const s = document.createElement('span'); s.textContent = rateText(v); return s; }));
  const mark = () => [...list.children].forEach((s, i) => s.classList.toggle('on', RATES[RATES.length - 1 - i] === rate));
  const show = () => {
    if (open || !cur) return;
    open = true; before = rate; bubble();
    const r = b.getBoundingClientRect(), p = root.getBoundingClientRect(), n = RATES.length;
    const h = Math.min(38, (r.top - p.top - 34) / n);          // passt auch im Querformat über die Taste
    for (const s of list.children) s.style.height = h + 'px';
    pop.hidden = false;
    pop.style.top = r.top - p.top - 12 - h * n - 12 + 'px';
    pop.style.left = Math.max(8, Math.min(p.width - 86, r.left - p.left + r.width / 2 - 39)) + 'px';
    b.classList.add('held'); mark();
  };
  const pick = (y) => {
    const r = list.getBoundingClientRect();
    if (y > r.bottom + 6) { if (rate !== before) { rate = before; setRate(); mark(); } return; } // zurück auf der Taste: alles bleibt, wie es war
    const i = clamp(Math.floor((y - r.top) / (r.height / RATES.length)), 0, RATES.length - 1), v = RATES[RATES.length - 1 - i];
    if (v !== rate) { rate = v; setRate(); mark(); }
  };
  b.addEventListener('pointerdown', (e) => {
    if (id != null || (e.pointerType === 'mouse' && e.button)) return;
    id = e.pointerId; b.setPointerCapture(id); y0 = e.clientY;
    t = setTimeout(show, 260);
  });
  b.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    if (!open && y0 - e.clientY > 14) { clearTimeout(t); show(); }
    if (open) pick(e.clientY);
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    clearTimeout(t); id = null;
    if (open) {
      if (e.type === 'pointercancel') { rate = before; setRate(); }
      open = false; pop.hidden = true; b.classList.remove('held');
    } else if (e.type === 'pointerup') { rate = TAPS[(TAPS.indexOf(rate) + 1) % TAPS.length]; setRate(); bubble(rateText(rate)); }
  };
  b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  b.addEventListener('click', (e) => { if (e.detail === 0) { rate = TAPS[(TAPS.indexOf(rate) + 1) % TAPS.length]; setRate(); } }); // Tastatur / VoiceOver
}
function setRate() { video.defaultPlaybackRate = video.playbackRate = rate; const b = $('#rate'); b.textContent = rateText(rate); b.style.fontSize = b.textContent.length > 4 ? '14px' : ''; }
$('#mark').onclick = () => {
  const t = hasFrames() ? start(idx) : video.currentTime, m = cur.item.marks || [];
  const near = m.find((x) => (hasFrames() ? frameAt(x) === idx : Math.abs(x - t) < 0.5));
  cur.item.marks = near != null ? m.filter((x) => x !== near) : [...m, t].sort((a, b) => a - b);
  bubble(near != null ? 'Marke entfernt' : 'Marke gesetzt');
  cur.save({ marks: cur.item.marks }); paintMarks(); paint();
};
const jumpMark = (dir) => {
  const m = cur.item.marks || [], t = hasFrames() ? start(idx) : video.currentTime;
  const to = dir > 0 ? m.find((x) => x > t + 0.001) : m.findLast((x) => x < t - 0.001);
  if (to == null) return bubble(m.length ? 'Keine weitere Marke' : 'Noch keine Marken');
  if (!video.paused) pause();
  if (hasFrames()) goto(frameAt(to)); else seek(to);
};
$('#markNext').onclick = () => jumpMark(1);
$('#markPrev').onclick = () => jumpMark(-1);
$('#pip').onclick = async () => {
  try {
    if (video.webkitSupportsPresentationMode?.('picture-in-picture')) video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
    else if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
  } catch { bubble('Bild-in-Bild geht hier nicht'); }
};
$('#cc').onclick = () => { cur.subsOn = !cur.subsOn; $('#cc').setAttribute('aria-pressed', cur.subsOn); paint(); };

document.addEventListener('keydown', (e) => {
  if (!cur || e.metaKey || e.ctrlKey || e.altKey || cropOpen() || document.querySelector('dialog[open]')) return;
  const k = { ' ': () => !e.target.closest('button') && toggle(), k: toggle, ArrowRight: () => step(1), ArrowLeft: () => step(-1), '.': () => step(1), ',': () => step(-1), l: () => seekBy(10), j: () => seekBy(-10), m: () => $('#mark').click(), s: saveFrame, x: cutOut, Escape: () => close() }[e.key];
  if (k) { if (!(e.key === ' ' && e.target.closest('button'))) e.preventDefault(); k(); }
});
for (const ev of ['play', 'pause', 'ended']) video.addEventListener(ev, paint);
video.addEventListener('ended', () => { if (loop.b != null) return play(); if (hasFrames()) { idx = count() - 1; pos = idx; paint(); } });
video.addEventListener('pause', () => cur && savePos());
new ResizeObserver(() => { sizeWheel(); applyZoom(); }).observe(stage);
new ResizeObserver(sizeWheel).observe(wheel);

/* ---------- Öffnen und Schließen ---------- */
function parseVtt(text) {
  const sec = (s) => s.split(':').reduce((a, b) => a * 60 + parseFloat(b), 0), out = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const m = block.match(/([\d:.]+) --> ([\d:.]+)[^\n]*\n([\s\S]+)/);
    if (!m) continue;
    const el = new DOMParser().parseFromString(m[3].replace(/<[^>]*>/g, ''), 'text/html');
    out.push({ a: sec(m[1]), b: sec(m[2]), text: el.body.textContent.trim() });
  }
  return out;
}
function savePos() {
  if (!cur || !video.duration) return;
  const t = video.currentTime;
  cur.save({ pos: t > video.duration - 3 ? 0 : t });
}
export async function openPlayer({ item, blob, url, subs, save, share, onClose, cover }) {
  const me = ++session;
  const src = url || URL.createObjectURL(blob);
  cur = { item, url: blob ? src : null, times: null, fps: item.fps || 30, cues: subs ? parseVtt(subs) : null, subsOn: !!subs, save, share, onClose };
  loop = { a: null, b: null }; rate = 1; idx = 0; pos = 0; spin = 0; want = null; shown = painted = null;
  setRate(); resetZoom();
  root.hidden = false; root.classList.remove('bare');
  for (const [b, box] of folds) fold(b, box, false);
  root.classList.toggle('audio', item.kind === 'audio');
  document.body.classList.add('locked');
  $('#playerTitle').textContent = item.title;
  $('#cc').hidden = !subs; $('#cc').setAttribute('aria-pressed', 'true');
  $('#stageMsg').hidden = true;
  ax.clearRect(0, 0, 16, 16);
  document.querySelector('.audioArt img')?.remove();
  if (item.kind === 'audio' && cover) {
    const im = new Image(), mine = cur;
    im.crossOrigin = 'anonymous'; im.alt = '';
    im.onload = () => { if (cur === mine) { mine.cover = im; $('.audioArt').append(im); glow(0, true); } };
    im.src = cover;
  }
  $('#pip').hidden = item.kind === 'audio';
  if (url) video.crossOrigin = 'anonymous'; else video.removeAttribute('crossorigin');
  video.src = src; video.load();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: item.title, artist: item.uploader || 'Ladestation' });
    const h = { play, pause, seekbackward: () => seekBy(-10), seekforward: () => seekBy(10) };
    for (const a in h) try { navigator.mediaSession.setActionHandler(a, h[a]); } catch { /* nicht unterstützt */ }
  }
  const ready = new Promise((ok, no) => { video.onloadedmetadata = ok; video.onerror = no; });
  const table = item.kind === 'audio' ? null : (blob ? frameTimes(blobReader(blob), blob.size) : fetchTable(url, item.size)).catch(() => null);
  try { await ready; } catch {
    if (me === session) { $('#stageMsg').hidden = false; $('#stageMsg').textContent = 'Dieses Format kann das Gerät nicht abspielen. Lade das Video über den Link neu, dann wandelt der Helfer es um.'; }
    return;
  }
  const tb = await table;
  if (me !== session) return;
  video.onerror = () => {                                      // Abbruch mitten im Abspielen, z. B. Computer aus
    if (me !== session) return;
    $('#stageMsg').hidden = false;
    $('#stageMsg').textContent = blob ? 'Das Video lässt sich nicht weiter abspielen.' : 'Die Verbindung zum Computer ist abgerissen. Schließe das Video und versuche es noch einmal.';
  };
  if (tb) { cur.times = tb.times; cur.fps = tb.fps; }
  $('#fps').textContent = item.kind === 'audio' ? '' : tb ? `${tb.fps.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')} B/s` : `ca. ${Math.round(cur.fps)} B/s`;
  paintMarks(); sizeWheel();
  if (hasFrames()) goto(frameAt(item.pos || 0)); else seek(item.pos || 0);
  if (video.requestVideoFrameCallback) { video.cancelVideoFrameCallback(frameCb); frameCb = video.requestVideoFrameCallback(onFrame); }
  cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
  play();
}
const fetchTable = (url, size) => frameTimes(urlReader(url), size);
export function close() {
  if (!cur) return;
  savePos(); holdStop();
  const c = cur;
  session++; cur = null;
  video.onerror = null;
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  video.pause(); video.removeAttribute('src'); video.load();
  if (c.url) URL.revokeObjectURL(c.url);
  root.hidden = true; root.style.transform = '';
  document.body.classList.remove('locked');
  c.onClose?.();
}
window.addEventListener('pagehide', savePos);
document.addEventListener('visibilitychange', () => { if (document.hidden) savePos(); });
// Nur für Tests
export const state = () => ({ idx, count: cur && count(), exact: !!cur?.times, zoom, paused: video.paused, t: video.currentTime });
