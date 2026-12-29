import * as store from './store.js';
import { makeZip, readZip } from './zip.js';
import { openPlayer, clock } from './player.js';

const $ = (s) => document.querySelector(s);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e[k] = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-' + name); s.append(u); s.setAttribute('aria-hidden', 'true');
  return s;
}
const bytes = (n) => !n ? '' : n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 3200); }

/* ---------- Einstellungen ---------- */
const DEF = { as: 'video', server: '', code: '', auto: true, clean: false, res: 1080, sort: 'new' };
let cfg = { ...DEF };
// Speichernamen bleiben „bildfang“ (früherer App-Name), damit vorhandene Daten erhalten bleiben
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem('bildfang') || '{}') }; } catch { /* leer */ }
const saveCfg = (p) => { Object.assign(cfg, p); try { localStorage.setItem('bildfang', JSON.stringify(cfg)); } catch { /* egal */ } };

/* ---------- Verbindung ---------- */
let conn = { state: 'wait' };
async function api(path, method = 'GET', body, wait) {
  let r;
  try {
    r = await fetch(cfg.server + path, { method, headers: { 'X-Code': cfg.code, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: wait ? AbortSignal.timeout(wait) : undefined });
  } catch { throw Object.assign(new Error('Der Computer ist nicht erreichbar. Läuft dort die Ladestation?'), { offline: true }); }
  let d = null;
  try { d = await r.json(); } catch { throw Object.assign(new Error('Unter dieser Adresse läuft kein Ladestation-Helfer.'), { offline: true }); }
  if (!r.ok) throw Object.assign(new Error(d.error || 'Fehler ' + r.status), { auth: d.auth });
  return d;
}
const media = (id, extra = '', q = '') => `${cfg.server}/media/${id}${extra}?code=${encodeURIComponent(cfg.code)}${q}`;
let retryT;
async function connect() {
  clearTimeout(retryT);
  try {
    const s = await api('/api/status', 'GET', null, 8000);
    if (s.app !== 'bildfang') throw new Error('');
    conn = { state: 'ok', ...s };
  } catch (e) { conn = { state: 'off', auth: e.auth, msg: e.message }; }
  const c = $('#conn');
  c.dataset.state = conn.state;
  c.lastChild.textContent = conn.state === 'ok' ? conn.name.replace(/-(von|de|of)-.*$/i, '').replace(/-/g, ' ') : conn.auth ? 'Code eingeben' : 'Kein Computer';
  if (conn.state === 'ok') { libFresh = false; poll(true); }
  else if (!conn.auth) retryT = setTimeout(async () => { if (!document.hidden && (await connect())) { pump(); render(); } }, 10000);
  return conn.state === 'ok';
}

/* ---------- Blätter ---------- */
const sheet = $('#sheet');
function openSheet(title, ...kids) {
  sheet.replaceChildren(h('div', { class: 'sheet' }, h('button', { class: 'icon x', 'aria-label': 'Schließen', onclick: () => sheet.close() }, icon('x')), h('h2', {}, title), ...kids));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

function settings(focusCode) {
  const srv = h('input', { type: 'text', id: 'sSrv', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', placeholder: 'leer = diese Adresse', value: cfg.server });
  const code = h('input', { type: 'text', id: 'sCode', inputmode: 'numeric', autocomplete: 'off', maxlength: 7, placeholder: '000 000', value: cfg.code });
  const msg = h('p', { class: 'msg', role: 'status' }, conn.state === 'ok' ? `Verbunden mit ${conn.name}, yt-dlp ${conn.ytdlp}, ${bytes(conn.free)} frei. ${conn.youtube ? 'YouTube-Baustein ist bereit.' : 'YouTube-Baustein fehlt, bitte den Helfer neu starten.'}` : conn.auth && !cfg.code ? 'Der Code steht im Fenster der Ladestation auf deinem Computer.' : conn.msg || '');
  const toggle = (key, t, sub) => h('label', { class: 'sw' }, h('span', {}, t, h('small', {}, sub)), h('input', { type: 'checkbox', role: 'switch', checked: cfg[key], onchange: (e) => saveCfg({ [key]: e.target.checked }) }));
  openSheet('Einstellungen',
    h('form', { style: 'display:grid;gap:12px', onsubmit: async (e) => {
      e.preventDefault();
      let s = srv.value.trim().replace(/\/+$/, '');
      if (s && !/^https?:\/\//.test(s)) s = (/^(\d+\.|localhost)/.test(s) ? 'http://' : 'https://') + s;
      saveCfg({ server: s, code: code.value.replace(/\D/g, '') });
      msg.className = 'msg'; msg.textContent = 'Verbinde …';
      if (await connect()) { sheet.close(); toast('Verbunden mit ' + conn.name); render(); }
      else { msg.className = 'msg bad'; msg.textContent = location.protocol === 'https:' && s.startsWith('http:') ? 'Diese App läuft über https. Dann braucht auch der Computer eine https-Adresse (LIESMICH, Schritt 3).' : conn.msg; }
    } },
    h('div', {}, h('label', { class: 'lab', for: 'sCode' }, 'Zugangscode'), code),
    h('div', {}, h('label', { class: 'lab', for: 'sSrv' }, 'Adresse des Computers'), srv),
    msg, h('button', { class: 'primary' }, 'Verbinden')),
    toggle('auto', 'Automatisch aufs Gerät laden', 'Fertige Videos kommen vom Computer direkt hierher.'),
    toggle('clean', 'Danach am Computer löschen', 'Spart dort Platz. Das Video bleibt auf diesem Gerät.'),
    act(['Alles exportieren', h('small', {}, 'Eine ZIP-Datei als Sicherung, mit Ordnern, Marken und Favoriten')], async () => zipExport(await ready(), (await store.folders()).filter((f) => !f.includes('/'))), 'line'),
    h('p', {}, 'Direkt aus dem Teilen-Menü laden: Die Anleitung für den Kurzbefehl steht in der LIESMICH.'));
  if (focusCode) code.focus();
}

/* ---------- Link suchen ---------- */
const linkMsg = (t, bad) => { const m = $('#linkMsg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
// Leeres Feld: „Einfügen“. Steht etwas drin: „Suchen“ und ein Kreuz zum Leeren
function setLink(v) { $('#link').value = v; linkState(); }
function linkState() { const t = !!$('#link').value.trim(); $('#paste').hidden = t; $('#go').hidden = $('#clear').hidden = !t; }
// Kopierter Text enthält oft mehr als den Link, z. B. „Schau mal: https://…“
const linkIn = (t) => (t || '').match(/https?:\/\/[^\s<>"']+/i)?.[0].replace(/[.,;:!)\]]+$/, '') || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test((t || '').trim()) ? t.trim() : '');
function pasted(text) {
  const l = linkIn(text);
  if (!l) return linkMsg(text?.trim() ? 'In der Zwischenablage ist kein Link.' : 'Die Zwischenablage ist leer. Kopiere zuerst einen Link.', true);
  setLink(l); $('#link').blur(); $('#linkForm').requestSubmit();
}
async function readClipboard() {
  // Safari legt kopierte Links teils nur als Adresse ab, nicht als Text. readText() liefert dann nichts.
  if (navigator.clipboard.read) {
    let found = '';
    for (const it of await navigator.clipboard.read()) for (const t of ['text/uri-list', 'text/plain', 'text/html']) {
      if (!it.types.includes(t)) continue;
      const v = await (await it.getType(t)).text().catch(() => '');
      if (linkIn(v)) return v;
      found ||= v;
    }
    return found;
  }
  return navigator.clipboard.readText();
}
$('#paste').onclick = async () => {
  linkMsg();
  if (navigator.clipboard?.read || navigator.clipboard?.readText) {
    try { return pasted(await readClipboard()); }
    catch { return manual(); }
  }
  // Ohne https gibt es keinen direkten Zugriff. Der ältere Befehl zeigt auf dem iPhone den Knopf „Einsetzen“.
  const f = $('#link');
  f.focus(); f.select(); 
  let ok = false;
  try { ok = document.execCommand('paste'); } catch { /* nicht erlaubt */ }
  setTimeout(() => { if (!ok && !f.value) manual(); }, 50);
};
function manual() {
  $('#link').focus();
  linkMsg(isSecureContext ? 'Tippe auf „Einsetzen“, wenn das iPhone danach fragt. Sonst lange ins Feld tippen.' : 'Tippe lange ins Feld und wähle „Einsetzen“. Mit https-Adresse (LIESMICH, Schritt 3) geht es mit einem Tipp.');
}
// Auch beim Einsetzen von Hand: Link herauslösen und gleich suchen
$('#link').addEventListener('paste', (e) => {
  const d = e.clipboardData, l = linkIn(d?.getData('text/uri-list')) || linkIn(d?.getData('text/plain'));
  if (!l) return;
  e.preventDefault(); pasted(l);
});
$('#link').addEventListener('input', () => { linkMsg(); linkState(); });
$('#link').addEventListener('focus', (e) => e.target.select());
$('#clear').onclick = () => { setLink(''); linkMsg(); $('#link').focus(); };
$('#linkForm').onsubmit = async (e) => {
  e.preventDefault();
  const url = $('#link').value.trim();
  if (!url) return linkMsg('Füge zuerst einen Link ein.', true);
  if (conn.state !== 'ok' && !(await connect())) { if (conn.auth) settings(true); return linkMsg(conn.msg, true); }
  await search(url);
};
async function search(url) {
  $('#go').disabled = true; $('#go').textContent = 'Sucht …'; linkMsg(); linkState();
  try {
    const r = await api('/api/analyze', 'POST', { url });
    if (r.type === 'list') pickList(r); else pickQuality(r);
  } catch (e) { linkMsg(e.message, true); if (e.auth) settings(true); }
  $('#go').disabled = false; $('#go').textContent = 'Suchen';
}
const thumb = (src, dur, seen, kind) => {
  const img = src && h('img', { src, alt: '', loading: 'lazy' });
  if (img) img.onerror = () => img.remove();
  return h('span', { class: 'th' }, icon(kind === 'audio' ? 'note' : 'play'), img, dur ? h('time', {}, clock(dur)) : null, seen ? h('span', { class: 'seen', style: `width:${seen * 100}%` }) : null);
};
function pickList(r) {
  const nested = r.entries.some((x) => x.list), n = r.entries.length;
  const job = (x) => ({ url: x.url, index: x.index, title: x.title, res: cfg.res, folder: dest.value || null, ...(cfg.as === 'video' ? {} : { kind: 'audio', audio: cfg.as }) });
  const kinds = [['video', 'Video', 'bis ' + label(cfg.res)], ['mp3', 'MP3', 'nur Ton'], ['m4a', 'M4A', 'nur Ton']].map(([k, t, sub]) => [k, h('button', { type: 'button', onclick: () => { saveCfg({ as: k }); paint(); } }, h('b', {}, t), h('small', {}, sub))]);
  const all = h('button', { class: 'primary', onclick: async (e) => {
    e.target.disabled = true;
    for (const x of r.entries) if (!(await send(job(x), true))) break;
    sheet.close(); setLink(''); toast('Downloads gestartet');
  } });
  const paint = () => { kinds.forEach(([k, b]) => b.setAttribute('aria-pressed', cfg.as === k)); all.textContent = `Alle ${n} als ${cfg.as === 'video' ? 'Video' : cfg.as.toUpperCase()} laden`; };
  const dest = folderSelect();
  paint();
  openSheet(r.title, h('p', {}, nested ? 'Hier gibt es mehrere Listen. Tippe eine an.' : `${n} Videos gefunden. Tippe eins an oder lade alle.`),
    h('div', { class: 'pick' }, r.entries.map((x) => h('button', { onclick: async () => {
      if (x.index) { await send(job(x)); sheet.close(); } else { sheet.close(); search(x.url); }
    } }, thumb(x.thumbnail, x.duration), h('span', {}, x.title)))),
    !nested && [h('fieldset', { class: 'opts' }, h('legend', {}, 'Laden als'), kinds.map(([, b]) => b)), h('div', {}, h('label', { class: 'lab', for: 'destSel' }, 'Ordner'), dest), all]);
}
// Zielordner für Downloads; vorausgewählt ist der gerade geöffnete
let known = [];
function folderSelect() {
  const s = h('select', { id: 'destSel' }, h('option', { value: '' }, 'Hauptordner'), known.map((f) => h('option', { value: f }, f.split('/').join(' › '))));
  s.value = known.includes(cwd) ? cwd : '';
  return s;
}
const label = (r) => (r >= 2160 ? '4K' : r >= 1440 ? '2K' : r + 'p');
function pickQuality(r) {
  let sel = r.qualities.find((q) => q.res <= cfg.res) || r.qualities.at(-1), audio = r.has_video ? (cfg.as === 'video' ? null : cfg.as) : 'mp3'; // null, 'mp3' oder 'm4a'
  const box = h('fieldset', { class: 'opts' }, h('legend', {}, r.has_video ? 'Video' : 'Format')), abox = h('fieldset', { class: 'opts' }, h('legend', {}, 'Nur Ton'));
  const btns = [];
  const paint = () => btns.forEach(([b, q]) => b.setAttribute('aria-pressed', typeof q === 'string' ? audio === q : !audio && q === sel));
  const add = (q, t, s) => { const b = h('button', { type: 'button', onclick: () => { if (typeof q === 'string') audio = q; else { audio = null; sel = q; } paint(); } }, h('b', {}, t), h('small', {}, s)); btns.push([b, q]); (typeof q === 'string' ? abox : box).append(b); };
  for (const q of r.qualities) add(q, label(q.res), [q.fps && q.fps > 30 ? q.fps + ' B/s' : '', bytes(q.size)].filter(Boolean).join(' · ') || 'Video');
  if (!r.qualities.length && r.has_video) { sel = { res: 2160 }; add(sel, 'Beste', 'Video'); }
  add('mp3', 'MP3', r.duration ? 'ca. ' + bytes(r.duration * 24000) : 'läuft überall');
  add('m4a', 'M4A', bytes(r.audio_size) || 'Original');
  paint();
  let names; try { names = new Intl.DisplayNames('de', { type: 'language' }); } catch { /* egal */ }
  const nice = (l) => { try { return names.of(l.replace(/-orig$/, '')) } catch { return l; } };
  const subs = r.subs.length ? h('select', { id: 'subSel' }, h('option', { value: '' }, 'Keine'), r.subs.map((s) => h('option', { value: s.lang }, nice(s.lang) + (s.auto ? ' (automatisch)' : '')))) : null;
  const name = h('input', { type: 'text', id: 'nm', value: r.title }), dest = folderSelect();
  const limit = r.live ? h('select', { id: 'limSel' }, [10, 30, 60, 120, 240, 480, 720].map((m) => h('option', { value: m, selected: m === 120 }, dur(m)))) : null;
  openSheet(r.title, h('p', {}, [r.uploader, r.site === 'Generic' ? '' : r.site, r.duration && clock(r.duration)].filter(Boolean).join(' · ')),
    r.thumbnail && h('img', { class: 'big-th', src: r.thumbnail, alt: '', onerror: (e) => e.target.remove() }),
    r.live && h('p', {}, 'Dieser Livestream läuft gerade. Die Aufnahme beginnt sofort auf dem Computer, du kannst sie jederzeit beenden.'),
    r.has_video && box, abox, limit && h('div', {}, h('label', { class: 'lab', for: 'limSel' }, 'Höchstens aufnehmen'), limit), subs && !r.live && h('div', {}, h('label', { class: 'lab', for: 'subSel' }, 'Untertitel'), subs),
    h('div', {}, h('label', { class: 'lab', for: 'nm' }, 'Name'), name),
    h('div', {}, h('label', { class: 'lab', for: 'destSel' }, 'Ordner'), dest),
    h('button', { class: 'primary', onclick: async (e) => {
      e.target.disabled = true;
      if (r.has_video) saveCfg({ as: audio || 'video' });
      if (!audio && r.qualities.length) saveCfg({ res: sel.res });
      const ok = await send({ url: r.url, title: name.value.trim() || r.title, kind: audio ? 'audio' : 'video', audio, folder: dest.value || null, res: sel?.res, live: !!r.live, limit: limit ? +limit.value : null, subs: (!r.live && subs?.value) || null, expect: audio ? r.audio_size : sel.size });
      if (ok) { sheet.close(); setLink(''); } else e.target.disabled = false;
    } }, r.live ? 'Aufnahme starten' : 'Herunterladen'));
}
const mine = new Set(); // Aufträge, die von hier gestartet wurden
function adopt(j, msg) { mine.add(j.id); saveMine(); toast(msg); poll(true); }
// Aus einem vorhandenen Video eine Tondatei machen: am Computer, sonst wird das Video dafür hingeschickt
function audioSheet(i, isLocal) {
  const go = async (audio) => {
    sheet.close();
    if (conn.state !== 'ok' && !(await connect())) return toast(conn.msg);
    const there = !isLocal || remote.some((r) => r.id === i.id);
    try {
      if (there) return adopt(await api(`/api/library/${i.id}/convert`, 'POST', { audio, folder: i.folder }), 'Wird umgewandelt');
      const blob = await store.getBlob(i), st = { title: i.title, got: 0, size: blob.size, up: true, ctl: new AbortController() }, key = 'u' + i.id + audio;
      if (moving.has(key)) return;
      moving.set(key, st);
      const q = new URLSearchParams({ audio, title: i.title, folder: i.folder || '', uploader: i.uploader || '' });
      try {
        const j = await new Promise((ok, no) => {
          const x = new XMLHttpRequest();
          x.open('PUT', `${cfg.server}/api/convert?${q}`); x.setRequestHeader('X-Code', cfg.code); x.responseType = 'json';
          x.upload.onprogress = (e) => { st.got = e.loaded; renderBusy(); };
          x.onload = () => (x.status === 200 ? ok(x.response) : no(new Error(x.response?.error || 'Das hat nicht geklappt.')));
          x.onerror = () => no(new Error('Die Verbindung zum Computer ist abgerissen.'));
          x.onabort = () => no(new DOMException('', 'AbortError'));
          st.ctl.signal.addEventListener('abort', () => x.abort());
          x.send(blob);
        });
        adopt(j, 'Wird umgewandelt');
      } finally { moving.delete(key); renderBusy(); }
    } catch (e) { if (e.name !== 'AbortError') toast(e.message); }
  };
  openSheet('Ton als eigene Datei', h('p', {}, 'Das Video bleibt erhalten. Umgewandelt wird auf dem Computer, die Tondatei kommt danach hierher.'), h('div', { class: 'acts' },
    act(['MP3', h('small', {}, 'Läuft überall')], () => go('mp3')), act(['M4A', h('small', {}, 'Meist der Originalton, geht schneller')], () => go('m4a'))));
}
async function send(b, quiet) {
  try { const j = await api('/api/jobs', 'POST', { ...b, via: 'app' }); mine.add(j.id); saveMine(); if (!quiet) toast('Download gestartet'); poll(true); return true; }
  catch (e) { toast(e.message); return false; }
}
try { for (const x of JSON.parse(localStorage.getItem('bildfang-jobs') || '[]')) mine.add(x); } catch { /* leer */ }
const saveMine = () => { try { localStorage.setItem('bildfang-jobs', JSON.stringify([...mine].slice(-200))); } catch { /* egal */ } };

/* ---------- Aufträge am Computer ---------- */
let jobs = [], remote = [], pollT, polling = false, libFresh = false;
async function poll(now) {
  clearTimeout(pollT);
  if (polling) { pollT = setTimeout(poll, 500, true); return; }
  if (conn.state !== 'ok' || (document.hidden && !now)) return;
  polling = true;
  try {
    const before = jobs;
    jobs = await api('/api/jobs');
    const fresh = jobs.some((j) => j.status === 'done' && !before.find((b) => b.id === j.id && b.status === 'done'));
    if (fresh || !libFresh) { remote = await api('/api/library'); libFresh = true; await autoFetch(); render(); }
    const bare = jobs.find((j) => j.note && j.status === 'done' && before.some((b) => b.id === j.id && b.status !== 'done'));
    if (bare) toast(`„${(bare.title || 'Video').slice(0, 40)}“ wurde ${bare.note} geladen`);
    renderBusy();
  } catch (e) { if (e.offline || e.auth) { polling = false; await connect(); return renderBusy(); } }
  finally { polling = false; }
  pollT = setTimeout(poll, jobs.some((j) => !j.finished && j.status !== 'cancelled') ? 900 : 6000);
}
async function autoFetch() {
  if (!cfg.auto) return;
  const here = new Set((await store.items()).map((i) => i.id));
  for (const r of remote.slice().reverse()) {
    // eigene Aufträge und solche aus dem Kurzbefehl, jeweils nur einmal
    const wanted = mine.has(r.id) || (r.via !== 'app' && Date.now() - r.added < 2 * 86400e3 && !mine.has('x' + r.id));
    if (!wanted || here.has(r.id)) continue;
    mine.delete(r.id); mine.add('x' + r.id); saveMine();
    await fetchToDevice(r);
  }
}

/* ---------- Übertragung aufs Gerät: in Stücken, setzt nach Abbruch fort ---------- */
const CHUNK = 8 * 1024 * 1024;
const moving = new Map(); let active = null;
async function fetchToDevice(r) {
  if (await store.getItem(r.id)) return;
  if (r.folder) await store.addFolder(r.folder);
  await store.putItem({ id: r.id, title: r.title, kind: r.kind, size: r.size, duration: r.duration, width: r.width, height: r.height, fps: r.fps, uploader: r.uploader, source: r.source, added: Date.now(), folder: r.folder || null, mime: r.kind === 'audio' ? (/\.mp3$/i.test(r.file) ? 'audio/mpeg' : 'audio/mp4') : 'video/mp4', state: 'loading', hasThumb: r.thumb, hasSubs: !!r.subs });
  pump();
}
let lock;
async function pump() {
  if (active || conn.state !== 'ok') return;
  const it = (await store.items()).filter((i) => i.state === 'loading').sort((a, b) => a.added - b.added)[0];
  if (active) return;
  if (!it) { lock?.release().catch(() => {}); lock = null; return; }
  active = it.id;
  if (!lock) lock = await navigator.wakeLock?.request('screen').catch(() => null);
  const st = { title: it.title, got: 0, size: it.size, ctl: new AbortController() };
  moving.set(it.id, st);
  let next = 0;
  try {
    let n = await store.countParts(it.id);
    for (; n * CHUNK < it.size; n++) {
      const from = n * CHUNK, to = Math.min(it.size, from + CHUNK) - 1;
      st.got = from; renderBusy();
      const res = await fetch(media(it.id), { headers: { Range: `bytes=${from}-${to}` }, signal: st.ctl.signal });
      if (res.status !== 206) throw Object.assign(new Error('Das Video liegt nicht mehr auf dem Computer.'), { gone: res.status === 404 });
      const buf = await res.arrayBuffer();
      if (buf.byteLength !== to - from + 1) throw new Error('Unvollständig übertragen');
      await store.putPart(it.id, n, new Blob([buf]));
    }
    const patch = { state: 'ready', added: Date.now() };
    if (it.hasThumb) patch.thumb = await fetch(media(it.id, '/thumb')).then((x) => (x.ok ? x.blob() : null)).catch(() => null);
    if (it.hasSubs) patch.subs = await fetch(media(it.id, '/subs')).then((x) => (x.ok ? x.text() : null)).catch(() => null);
    await store.patchItem(it.id, patch);
    if (cfg.clean) { await api('/api/library/' + it.id, 'DELETE').catch(() => {}); remote = remote.filter((r) => r.id !== it.id); }
    toast(`„${it.title.slice(0, 40)}“ ist auf dem Gerät`);
    navigator.storage?.persist?.().catch(() => {});
  } catch (e) {
    if (st.cancel || e.gone) { await store.removeItem(it.id); if (e.gone) toast(e.message); }
    else if (e.name === 'QuotaExceededError' || /quota/i.test(e.message || '')) { await store.removeItem(it.id); toast('Zu wenig Speicherplatz auf diesem Gerät.'); }
    else next = 4000; // Verbindung weg: gleich noch einmal ab derselben Stelle
  }
  moving.delete(it.id); active = null;
  render(); renderBusy();
  setTimeout(async () => { if (!next || (await connect())) pump(); }, next);
}

const STATUS = { waiting: 'Wartet', loading: 'Computer lädt', finishing: 'Wird fertig gemacht', converting: 'Wird umgewandelt', live: 'Nimmt auf', error: 'Fehler' };
const dur = (min) => (min < 60 ? `${min} Min.` : `${String(min / 60).replace('.', ',')} Std.`);
const hidden = new Set(), busyRows = new Map();
function renderBusy() {
  // Zeilen bleiben stehen und werden nur aktualisiert, sonst geht ein Tipp auf „Abbrechen“ ins Leere
  const rows = [];
  const jobRow = (key, t, s, p, bad, stop, finish) => {
    let e = busyRows.get(key);
    if (!e) {
      const b = h('b', {}), sm = h('small', {}), i = h('i', {}), bar = h('div', { class: 'bar' }, i), btn = h('button', { class: 'icon' }, icon('x')), done = h('button', { class: 'btn stop' }, 'Aufnahme beenden');
      busyRows.set(key, e = { row: h('div', { class: 'job' }, b, sm, btn, bar, done), b, sm, i, bar, btn, done });
    }
    e.b.textContent = t; e.sm.textContent = s;
    e.row.classList.toggle('bad', !!bad);
    e.bar.hidden = p == null; e.i.style.transform = `scaleX(${p || 0})`;
    e.btn.setAttribute('aria-label', bad ? 'Ausblenden' : 'Abbrechen'); e.btn.onclick = stop;
    e.done.hidden = !finish; e.done.onclick = finish || null;
    e.row.classList.toggle('rec', !!finish);
    rows.push([key, e.row]);
  };
  for (const j of jobs) {
    if (['done', 'cancelled'].includes(j.status) || hidden.has(j.id)) continue;
    const err = j.status === 'error', live = j.status === 'live', p = Math.round((j.progress || 0) * 100);
    const info = err ? j.error : live ? [j.stop ? 'Wird beendet' : 'Nimmt auf', clock(j.recorded), bytes(j.bytes), `höchstens ${dur(j.limit)}`].filter(Boolean).join(' · ')
      : [STATUS[j.status], j.status === 'waiting' ? '' : p + ' %', j.status === 'loading' && j.speed ? bytes(j.speed) + '/s' : ''].filter(Boolean).join(' · ');
    const drop = async () => { if (err) hidden.add(j.id); await api('/api/jobs/' + j.id, 'DELETE').catch((e) => toast(e.message)); poll(true); };
    jobRow('j' + j.id, j.title || j.url || 'Datei', info, err || live ? null : j.progress, err,
      live ? () => confirmSheet('Aufnahme verwerfen?', 'Das bisher Aufgenommene wird gelöscht. Zum Behalten „Aufnahme beenden“ wählen.', 'Verwerfen', drop) : drop,
      live && !j.stop ? async () => { await api(`/api/jobs/${j.id}/stop`, 'POST').catch((e) => toast(e.message)); poll(true); } : null);
  }
  for (const [id, m] of moving) jobRow('m' + id, m.title, `${m.up ? 'Geht an den Computer' : 'Kommt aufs Gerät'} · ${Math.round((m.got / m.size) * 100)} % von ${bytes(m.size)}`, m.got / m.size, false, () => { m.cancel = true; m.ctl.abort(); });
  const box = $('#busy'), keep = new Set(rows.map(([k]) => k));
  for (const [k, e] of busyRows) if (!keep.has(k)) { e.row.remove(); busyRows.delete(k); }
  rows.forEach(([, el], n) => { if (box.children[n] !== el) box.insertBefore(el, box.children[n] || null); });
  box.hidden = !rows.length;
}

/* ---------- Mediathek ---------- */
let tab = 'local', view = 'folders', cwd = '', sel = null, thumbs = new Map(); // sel: Set aus "i:<id>" und "f:<Pfad>" oder null
const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const join = (...p) => p.filter(Boolean).join('/');
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const thumbUrl = (it) => { if (!it.thumb) return null; if (!thumbs.has(it.id)) thumbs.set(it.id, URL.createObjectURL(it.thumb)); return thumbs.get(it.id); };
const setTab = (t) => { tab = t; sel = null; $('#tabLocal').setAttribute('aria-pressed', t === 'local'); $('#tabRemote').setAttribute('aria-pressed', t !== 'local'); render(); };
const goTo = (p) => { cwd = p; sel = null; view = 'folders'; closeSearch(); render(); };
$('#tabLocal').onclick = () => setTab('local');
$('#tabRemote').onclick = async () => { setTab('remote'); if (conn.state === 'ok') { remote = await api('/api/library').catch(() => remote); render(); } };
$('#search').oninput = () => render();
function closeSearch() { $('#search').value = ''; $('#findRow').hidden = true; $('#find').setAttribute('aria-expanded', 'false'); }
$('#find').onclick = () => {
  if (!$('#findRow').hidden) { closeSearch(); return render(); }
  $('#findRow').hidden = false; $('#find').setAttribute('aria-expanded', 'true'); $('#search').focus();
};
$('#findClose').onclick = () => { closeSearch(); render(); };
$('#sort').value = cfg.sort;
$('#sort').onchange = (e) => { saveCfg({ sort: e.target.value }); render(); };
$('#pickMode').onclick = () => { sel = sel ? null : new Set(); render(); };
const isPlain = () => view === 'folders' && !$('#search').value.trim();
let renderNo = 0, shownKeys = [];
async function render() {
  const me = ++renderNo;
  const local = (await store.items()).filter((i) => i.state !== 'loading');
  const folders = await store.folders();
  if (me !== renderNo) return;
  known = folders;
  if (cwd && !folders.includes(cwd)) { cwd = ''; sel = null; }
  const isL = tab === 'local', src = isL ? local : conn.state === 'ok' ? remote : [], here = new Set(local.map((i) => i.id));
  const q = $('#search').value.trim().toLowerCase();
  $('#add').hidden = !isL;
  $('#pickMode').hidden = !isL || (!local.length && !folders.length);
  $('#pickMode').setAttribute('aria-pressed', String(!!sel));
  $('#pickMode').setAttribute('aria-label', sel ? 'Auswahl beenden' : 'Auswählen');
  $('#chips').hidden = !isL; $('#where').hidden = isL;
  $('#where').textContent = conn.state === 'ok' ? `Geladen auf ${conn.name}` : 'Computer';
  $('#chips').replaceChildren(...(isL ? [['folders', 'Ordner'], ['all', 'Alle'], ['fav', icon('star'), 'Favoriten']] : []).map(([k, t, aria]) => h('button', { 'aria-pressed': String(view === k), 'aria-label': aria, onclick: () => { if (k === 'folders' && view === k) return goTo(''); view = k; sel = null; render(); } }, t)));
  // Pfadleiste: jeder Teil führt zu diesem Ordner
  const crumbs = isL && view === 'folders' && cwd ? cwd.split('/').map((n, k, a) => [n, a.slice(0, k + 1).join('/')]) : [];
  $('#path').hidden = !crumbs.length;
  $('#path').replaceChildren(...(crumbs.length ? [h('button', { onclick: () => goTo('') }, 'Hauptordner'), ...crumbs.flatMap(([n, p], k) => [h('span', { 'aria-hidden': 'true' }, '›'), h('button', { 'aria-current': k === crumbs.length - 1 ? 'page' : null, onclick: () => goTo(p) }, n)])] : []));

  const by = { new: (a, b) => b.added - a.added, name: (a, b) => a.title.localeCompare(b.title, 'de', { numeric: true }), size: (a, b) => b.size - a.size, long: (a, b) => (b.duration || 0) - (a.duration || 0) }[cfg.sort];
  const inView = (i) => !isL || (view === 'all' ? true : view === 'fav' ? i.fav : q ? store.inside(i.folder || '', cwd) : (i.folder || '') === cwd);
  const list = src.filter((i) => inView(i) && (!q || (i.title + ' ' + (i.uploader || '')).toLowerCase().includes(q))).sort(by);
  const dirs = !isL || view !== 'folders' ? [] : folders.filter((f) => (q ? f !== cwd && store.inside(f, cwd) && base(f).toLowerCase().includes(q) : store.parentOf(f) === cwd));
  shownKeys = [...dirs.map((f) => 'f:' + f), ...list.map((i) => 'i:' + i.id)];
  if (sel) for (const k of sel) if (!shownKeys.includes(k)) sel.delete(k);

  const row = (key, open, menu, name, ...inner) => {
    const on = sel?.has(key);
    return h('li', { class: on ? 'on' : null },
      h('button', { class: 'row', 'aria-pressed': sel ? String(!!on) : null, onclick: () => { if (!sel) return open(); if (on) sel.delete(key); else sel.add(key); render(); } }, sel && isL ? h('i', { class: 'tick' }) : null, ...inner),
      sel ? null : h('button', { class: 'icon', 'aria-label': `Optionen für ${name}`, onclick: menu }, icon('more')));
  };
  $('#list').replaceChildren(
    ...dirs.map((f) => {
      const n = local.filter((i) => store.inside(i.folder || '', f)).length, subs = folders.filter((x) => store.parentOf(x) === f).length;
      return row('f:' + f, () => goTo(f), () => folderMenu(f), base(f), h('span', { class: 'dir' }, icon('folder')),
        h('span', { class: 'meta' }, h('b', {}, base(f)), h('small', {}, [subs ? count(subs, 'Ordner', 'Ordner') : '', n || !subs ? count(n, 'Datei', 'Dateien') : ''].filter(Boolean).join(' · '))));
    }),
    ...list.map((i) => row('i:' + i.id, () => (isL ? playLocal(i) : playRemote(i)), () => (isL ? localMenu(i) : remoteMenu(i, here.has(i.id))), i.title,
      thumb(isL ? thumbUrl(i) : i.thumb ? media(i.id, '/thumb') : null, i.duration, isL && i.pos && i.duration ? i.pos / i.duration : 0, i.kind),
      h('span', { class: 'meta' }, h('b', {}, i.title), h('small', {}, i.fav && isL ? icon('star') : null, [i.kind === 'audio' ? (isL ? extOf(i) : i.file.slice(i.file.lastIndexOf('.'))).slice(1).toUpperCase() : i.width ? label(Math.min(i.width, i.height)) : '', bytes(i.size), isL && i.folder && !isPlain() ? base(i.folder) : '', !isL && here.has(i.id) ? 'auch hier' : ''].filter(Boolean).join(' · '))))));

  const bar = $('#selBar');
  bar.hidden = !sel;
  document.body.classList.toggle('selecting', !!sel);
  if (sel) {
    $('#selNo').textContent = sel.size ? `${sel.size} ausgewählt` : 'Tippe Dateien oder Ordner an';
    $('#selAll').textContent = sel.size && sel.size === shownKeys.length ? 'Keine' : 'Alle';
    for (const b of ['#selMove', '#selExport', '#selDelete']) $(b).disabled = !sel.size;
  }
  const em = $('#empty'), none = !list.length && !dirs.length;
  em.hidden = !none;
  if (none) em.replaceChildren(...(q ? [h('b', {}, 'Nichts gefunden'), 'Ändere die Suche.'] : isL ? (view === 'fav' ? [h('b', {}, 'Noch keine Favoriten'), 'Du findest sie über die drei Punkte an einer Datei.'] : cwd ? [h('b', {}, 'Dieser Ordner ist leer'), 'Importiere etwas oder verschiebe Dateien hierher.'] : [h('b', {}, 'Noch keine Videos'), 'Füge oben einen Link ein oder importiere Dateien.']) : conn.state === 'ok' ? [h('b', {}, 'Auf dem Computer liegt nichts'), 'Hier erscheint alles, was die Ladestation auf den Computer geladen hat.'] : [h('b', {}, 'Kein Computer verbunden'), 'Starte dort die Ladestation und tippe oben auf die Anzeige.']));
  const sum = (l) => `${count(l.length, 'Datei', 'Dateien')}, ${bytes(l.reduce((n, i) => n + (i.size || 0), 0))}`;
  if (!isL) { $('#space').textContent = src.length ? `${sum(src)} auf dem Computer, noch ${bytes(conn.free)} frei` : ''; return; }
  const e = await navigator.storage?.estimate?.().catch(() => null);
  if (me !== renderNo) return;
  $('#space').textContent = local.length ? `${sum(local)}${e?.quota ? `, noch ${bytes(e.quota - e.usage)} für die App frei` : ''}` : '';
}
/* ---------- Auswahl ---------- */
$('#selDone').onclick = () => { sel = null; render(); };
$('#selAll').onclick = () => { sel = sel.size === shownKeys.length ? new Set() : new Set(shownKeys); render(); };
async function picked() {
  const of = (c) => [...sel].filter((k) => k[0] === c).map((k) => k.slice(2)), all = of('f'), marked = of('i');
  // was schon in einem gewählten Ordner liegt, wandert mit ihm und zählt nicht doppelt
  const dirs = all.filter((d) => !all.some((x) => x !== d && store.inside(d, x)));
  const ids = (await store.items()).filter((i) => marked.includes(i.id) && !dirs.some((d) => store.inside(i.folder || '', d))).map((i) => i.id);
  return [ids, dirs];
}
$('#selMove').onclick = async () => moveSheet(...(await picked()));
$('#selExport').onclick = async () => exportSheet(...(await picked()));
$('#selDelete').onclick = async () => deleteSheet(...(await picked()));

async function playLocal(i) {
  try {
    const [blob, item] = [await store.getBlob(i), await store.getItem(i.id)];
    openPlayer({ item, blob, subs: item.subs, save: (p) => store.patchItem(i.id, p), share, cover: thumbUrl(item), onClose: () => setTimeout(render, 60) });
  } catch (e) { toast(e.message); }
}
async function playRemote(r) {
  const subs = r.subs ? await fetch(media(r.id, '/subs')).then((x) => (x.ok ? x.text() : null)).catch(() => null) : null;
  openPlayer({ item: { ...r }, url: media(r.id), subs, save: (p) => Object.assign(r, p), share, cover: r.thumb ? media(r.id, '/thumb') : null });
}

/* ---------- Export ---------- */
const cleanName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 100).trim();
const EXT = { mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp', mkv: 'video/x-matroska', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
const extOf = (i) => '.' + (i.ext || Object.keys(EXT).find((k) => EXT[k] === i.mime) || (i.kind === 'audio' ? 'm4a' : 'mp4'));
const nameOf = (i) => (cleanName(i.title) || 'Video') + extOf(i);
const share = (blob, name) => shareFiles([new File([blob], (cleanName(name.replace(/\.\w+$/, '')) || 'Ladestation') + name.match(/\.\w+$/)[0], { type: blob.type })]);
async function shareFiles(files) {
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return; }
    catch (e) {
      if (e.name === 'AbortError') return;
      if (e.name === 'NotAllowedError') return openSheet('Bereit zum Sichern', h('p', {}, files.length === 1 ? `${files[0].name}, ${bytes(files[0].size)}` : `${files.length} Dateien`), h('button', { class: 'primary', onclick: () => navigator.share({ files }).then(() => sheet.close(), () => {}) }, 'Sichern oder teilen'));
    }
  }
  for (const f of files) {
    const u = URL.createObjectURL(f), a = h('a', { href: u, download: f.name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 120000);
    if (files.length > 1) await new Promise((r) => setTimeout(r, 400));
  }
  toast('In „Downloads“ gesichert');
}
const act = (t, fn, cls) => h('button', { class: cls, onclick: fn }, t);
const ready = async () => (await store.items()).filter((i) => i.state !== 'loading');
// Auswahl auflösen: einzelne Dateien plus alles in den gewählten Ordnern
async function resolve(ids, dirs) { return (await ready()).filter((i) => ids.includes(i.id) || dirs.some((d) => store.inside(i.folder || '', d))); }

async function exportSheet(ids, dirs, title) {
  const its = await resolve(ids, dirs), size = its.reduce((s, i) => s + i.size, 0);
  if (its.length === 1 && !dirs.length) return share(await store.getBlob(its[0]), nameOf(its[0]));
  const single = async () => { sheet.close(); const fs = []; for (const i of its) fs.push(new File([await store.getBlob(i)], nameOf(i), { type: i.mime })); shareFiles(fs); };
  openSheet(title || 'Exportieren', h('p', {}, `${count(its.length, 'Datei', 'Dateien')}, ${bytes(size) || 'leer'}`), h('div', { class: 'acts' },
    act(['Als eine ZIP-Datei', h('small', {}, 'Behält Ordner, Marken und Favoriten. Lässt sich hier wieder importieren.')], () => zipExport(its, dirs)),
    its.length > 0 && its.length <= 100 && act(['Als einzelne Dateien', h('small', {}, 'Zum Beispiel für die Fotos-App. Ohne Ordner.')], single)));
}
async function zipExport(its, dirs) {
  const ctl = new AbortController(), bar = h('i', { style: 'transform:scaleX(0)' });
  openSheet('ZIP wird erstellt', h('div', { class: 'bar' }, bar), act('Abbrechen', () => sheet.close()));
  const onClose = () => ctl.abort();
  sheet.addEventListener('close', onClose, { once: true });
  try {
    // Pfade beginnen beim gewählten Ordner, nicht beim Hauptordner
    const strip = (folder) => { const d = dirs.filter((x) => store.inside(folder || '', x)).sort((a, b) => a.length - b.length)[0]; return d ? join(folder.slice(store.parentOf(d) ? store.parentOf(d).length + 1 : 0)) : dirs.length || view === 'folders' ? '' : folder || ''; };
    const used = new Set(), files = [], meta = [];
    for (const f of (await store.folders()).filter((x) => dirs.some((d) => store.inside(x, d)))) files.push({ path: strip(f) + '/' });
    for (const i of its) {
      const e = extOf(i), stem = join(strip(i.folder), cleanName(i.title) || 'Video');
      let p = stem + e;
      for (let n = 2; used.has(p.toLowerCase()); n++) p = `${stem} (${n})${e}`;
      used.add(p.toLowerCase());
      files.push({ path: p, blob: await store.getBlob(i), date: i.added });
      const { id, title, uploader, source, added, fps, fav, marks, pos, subs } = i;
      meta.push({ path: p, id, title, uploader, source, added, fps, fav, marks, pos, subs });
    }
    files.push({ path: 'ladestation.json', blob: new Blob([JSON.stringify({ app: 'bildfang', version: 1, files: meta })]) });
    const zip = await makeZip(files, (p) => { bar.style.transform = `scaleX(${p})`; }, ctl.signal);
    sheet.removeEventListener('close', onClose); if (bar.isConnected) sheet.close();
    const day = new Date().toLocaleDateString('sv-SE');
    await shareFiles([new File([zip], (dirs.length === 1 && its.every((i) => store.inside(i.folder || '', dirs[0])) ? cleanName(base(dirs[0])) : 'Ladestation') + ` ${day}.zip`, { type: 'application/zip' })]);
  } catch (e) {
    sheet.removeEventListener('close', onClose);
    if (e.name === 'AbortError') return;
    if (bar.isConnected) sheet.close();
    toast(e.message);
  }
}

/* ---------- Umbenennen, Verschieben, Löschen ---------- */
function localMenu(i) {
  openSheet(i.title, h('div', { class: 'acts' },
    act('Exportieren', async () => { sheet.close(); share(await store.getBlob(i), nameOf(i)); }),
    act('Umbenennen', () => ask('Umbenennen', 'Name', i.title, async (v) => { if (v) await store.patchItem(i.id, { title: v }); })),
    act('Verschieben', () => moveSheet([i.id], [])),
    i.kind !== 'audio' && act('MP3 daraus machen', () => audioSheet(i, true)),
    act(i.fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten', async () => { await store.patchItem(i.id, { fav: !i.fav }); sheet.close(); render(); }),
    i.source && act('Ursprungslink kopieren', () => { sheet.close(); (navigator.clipboard?.writeText(i.source) ?? Promise.reject()).then(() => toast('Link kopiert'), () => toast(i.source)); }),
    act('Löschen', () => deleteSheet([i.id], []), 'bad')));
}
function folderMenu(f) {
  openSheet(base(f), h('div', { class: 'acts' },
    act('Exportieren', () => exportSheet([], [f], base(f))),
    act('Umbenennen', () => ask('Ordner umbenennen', 'Name', base(f), async (v) => {
      const n = cleanName(v), to = join(store.parentOf(f), n);
      if (!n || to === f) return;
      if (known.includes(to)) return toast(`„${n}“ gibt es hier schon.`);
      await store.moveFolder(f, to);
    })),
    act('Verschieben', () => moveSheet([], [f])),
    act('Ordner auflösen, Inhalt behalten', async () => { sheet.close(); await store.dissolveFolder(f); render(); }),
    act('Löschen', () => deleteSheet([], [f]), 'bad')));
}
function remoteMenu(r, here) {
  openSheet(r.title, h('div', { class: 'acts' },
    !here && act('Auf dieses Gerät laden', async () => { sheet.close(); await fetchToDevice(r); }),
    r.kind !== 'audio' && act('MP3 daraus machen', () => audioSheet(r, false)),
    act('Vom Computer löschen', () => confirmSheet('Vom Computer löschen?', r.title + ' wird dort endgültig gelöscht.', 'Löschen', async () => { try { await api('/api/library/' + r.id, 'DELETE'); remote = remote.filter((x) => x.id !== r.id); } catch (e) { toast(e.message); } render(); }), 'bad')));
}
const confirmSheet = (t, sub, yes, fn) => openSheet(t, h('p', {}, sub), h('button', { class: 'primary', style: 'background:var(--bad)', onclick: () => { sheet.close(); fn(); } }, yes));
function ask(t, lab, val, fn) {
  const inp = h('input', { type: 'text', id: 'ask', value: val || '', autocomplete: 'off' });
  openSheet(t, h('form', { style: 'display:grid;gap:12px', onsubmit: async (e) => { e.preventDefault(); sheet.close(); await fn(inp.value.trim()); render(); } }, h('div', {}, h('label', { class: 'lab', for: 'ask' }, lab), inp), h('button', { class: 'primary' }, 'Sichern')));
  inp.focus(); inp.select();
}
function newFolder(parent, then) {
  ask(parent ? `Neuer Ordner in „${base(parent)}“` : 'Neuer Ordner', 'Name', '', async (v) => {
    const n = cleanName(v), p = join(parent, n);
    if (!n) return;
    if (known.includes(p) && !then) return toast(`„${n}“ gibt es hier schon.`);
    await store.addFolder(p);
    if (then) await then(p);
  });
}
async function moveSheet(ids, dirs) {
  const all = await store.folders(), its = (await ready()).filter((i) => ids.includes(i.id));
  // ein Ordner kann nicht in sich selbst liegen
  const ok = (t) => !dirs.some((d) => t && store.inside(t, d));
  const same = (t) => its.every((i) => (i.folder || '') === t) && dirs.every((d) => store.parentOf(d) === t);
  const to = async (t) => {
    if (sheet.open) sheet.close();
    const clash = dirs.find((d) => store.parentOf(d) !== t && all.includes(join(t, base(d))));
    const twin = dirs.find((d, n) => dirs.some((x, m) => m < n && base(x) === base(d)));
    if (clash || twin) return toast(`Dort gibt es schon einen Ordner „${base(clash || twin)}“.`);
    for (const d of dirs) if (store.parentOf(d) !== t) await store.moveFolder(d, join(t, base(d)));
    for (const i of its) await store.patchItem(i.id, { folder: t || null });
    sel = null; toast(`Verschoben nach „${t ? base(t) : 'Hauptordner'}“`); render();
  };
  const entry = (t, name, depth) => h('button', { style: `padding-left:${depth * 22}px`, disabled: same(t), onclick: () => to(t) }, icon('folder'), h('span', {}, name, same(t) ? h('small', {}, 'liegt schon hier') : null));
  openSheet('Verschieben nach', h('div', { class: 'pick tree' }, entry('', 'Hauptordner', 0), all.filter(ok).map((f) => entry(f, base(f), f.split('/').length))),
    h('button', { class: 'primary', onclick: () => newFolder('', to) }, 'In neuen Ordner'));
}
async function deleteSheet(ids, dirs) {
  const its = await resolve(ids, dirs);
  const what = [dirs.length && count(dirs.length, 'Ordner', 'Ordner'), (its.length || !dirs.length) && count(its.length, 'Datei', 'Dateien')].filter(Boolean).join(' und ');
  confirmSheet(`${what} löschen?`, its.length === 1 && !dirs.length ? `„${its[0].title}“ wird von diesem Gerät gelöscht.` : 'Wird von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.', 'Löschen', async () => {
    for (const i of its) { await store.removeItem(i.id); const u = thumbs.get(i.id); if (u) { URL.revokeObjectURL(u); thumbs.delete(i.id); } }
    for (const d of dirs) await store.deleteFolder(d);
    sel = null; render();
  });
}

/* ---------- Import: Dateien, ganze Ordner und ZIP ---------- */
function poster(file) {
  return new Promise((ok) => {
    const v = document.createElement('video'), u = URL.createObjectURL(file), out = { duration: null };
    const end = () => { clearTimeout(t); v.onerror = v.onseeked = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); ok(out); };
    const t = setTimeout(end, 8000);
    v.muted = v.playsInline = true; v.preload = 'auto';
    v.onloadedmetadata = () => { Object.assign(out, { duration: Number.isFinite(v.duration) ? v.duration : null, width: v.videoWidth || null, height: v.videoHeight || null }); if (!v.videoWidth) return end(); v.currentTime = Math.min(1, v.duration / 3 || 0.1); };
    v.onseeked = () => {
      const c = document.createElement('canvas'), k = Math.min(1, 480 / v.videoWidth);
      c.width = v.videoWidth * k; c.height = v.videoHeight * k;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => { out.thumb = b; end(); }, 'image/jpeg', 0.8);
    };
    v.onerror = end;
    v.src = u; v.load();
  });
}
const extIn = (n) => (n.match(/\.(\w{2,4})$/)?.[1] || '').toLowerCase();
const cleanPath = (p) => p.split('/').map(cleanName).filter(Boolean).join('/');
const newId = () => 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
async function importOne(blob, name, folder, extra) {
  const ext = extIn(name), mime = EXT[ext] || blob.type, id = extra?.id || newId(), audio = mime.startsWith('audio');
  const m = await poster(blob);
  try {
    await store.putPart(id, 0, blob);
    if (folder) await store.addFolder(folder);
    await store.putItem({ title: name.replace(/\.\w{2,4}$/, ''), added: Date.now(), ...m, ...extra, id, kind: audio ? 'audio' : 'video', size: blob.size, mime: mime || 'video/mp4', ext: ext in EXT ? ext : null, folder: folder || null, state: 'ready' });
  } catch (e) { await store.removeItem(id).catch(() => {}); throw e; }
}
const usable = (name, type) => extIn(name) in EXT || /^(video|audio)\//.test(type || '');
async function importAll(files) {
  const root = tab === 'local' && view === 'folders' ? cwd : '', have = new Set((await store.items()).map((i) => i.id));
  if (tab !== 'local') setTab('local');
  let ok = 0, dup = 0, skip = 0, fail = '';
  const st = h('p', {}, 'Einen Moment …'), bar = h('i', { style: 'transform:scaleX(0)' });
  let stop = false;
  openSheet('Import läuft', st, h('div', { class: 'bar' }, bar), act('Abbrechen', () => sheet.close()));
  const onClose = () => { stop = true; };
  sheet.addEventListener('close', onClose, { once: true });
  const one = async (get, name, folder, extra) => {
    st.textContent = name;
    try { await importOne(await get(), name, folder, extra); ok++; }
    catch (e) { if (/quota/i.test(e?.name + e?.message)) { stop = true; fail = 'Zu wenig Speicherplatz auf diesem Gerät.'; } else fail = e.message || 'Ein Fehler ist aufgetreten.'; }
  };
  for (const [n, f] of files.entries()) {
    if (stop) break;
    bar.style.transform = `scaleX(${n / files.length})`;
    if (extIn(f.name) !== 'zip') {
      const rel = f.webkitRelativePath ? store.parentOf(f.webkitRelativePath) : '';
      if (!usable(f.name, f.type)) { if (!f.name.startsWith('.')) skip++; continue; }
      await one(() => f, f.name, join(root, cleanPath(rel)));
      continue;
    }
    try {
      const entries = (await readZip(f)).filter((e) => !/(^|\/)(__MACOSX\/|\.)/.test(e.path)), info = new Map();
      const js = entries.find((e) => e.path === 'ladestation.json' || e.path === 'bildfang.json');
      if (js) { try { const d = JSON.parse(await (await js.blob()).text()); if (d.app === 'bildfang') for (const x of d.files) info.set(x.path, x); } catch { /* ohne Zusatzinfos weiter */ } }
      for (const e of entries) if (e.dir) { const p = cleanPath(e.path); if (p) await store.addFolder(join(root, p)); }
      const vids = entries.filter((e) => !e.dir && e !== js);
      for (const [k, e] of vids.entries()) {
        if (stop) break;
        bar.style.transform = `scaleX(${(n + k / vids.length) / files.length})`;
        if (!usable(e.path)) { skip++; continue; }
        const x = info.get(e.path);
        if (x?.id && have.has(x.id)) { dup++; continue; }
        // nur bekannte Felder mit passendem Typ übernehmen
        const extra = x && { ...(/^[0-9a-z]{6,30}$/.test(x.id) && { id: x.id }), ...(typeof x.title === 'string' && { title: x.title.slice(0, 300) }), ...(typeof x.uploader === 'string' && { uploader: x.uploader }), ...(/^https?:/.test(x.source) && { source: x.source }), ...(Number.isFinite(x.added) && { added: x.added }), ...(x.fps > 0 && { fps: +x.fps }), fav: !!x.fav, marks: Array.isArray(x.marks) ? x.marks.filter(Number.isFinite) : [], pos: +x.pos || 0, ...(typeof x.subs === 'string' && { subs: x.subs }) };
        await one(() => e.blob(EXT[extIn(e.path)]), base(e.path), join(root, cleanPath(store.parentOf(e.path))), extra);
        if (extra?.id) have.add(extra.id);
      }
    } catch (e) { fail = e.message; }
  }
  sheet.removeEventListener('close', onClose);
  navigator.storage?.persist?.().catch(() => {});
  await render();
  const msg = [`${count(ok, 'Datei', 'Dateien')} importiert`, dup && `${dup} schon vorhanden`, skip && `${skip} übersprungen (kein Video oder Ton)`].filter(Boolean).join(', ');
  if (fail) openSheet('Nicht alles wurde importiert', h('p', {}, msg + '.'), h('p', {}, fail)); else { if (sheet.open && bar.isConnected) sheet.close(); toast(msg); }
}
for (const id of ['#importFile', '#importDir']) $(id).onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importAll(f); };
$('#add').onclick = () => openSheet('Hinzufügen', h('p', {}, cwd && view === 'folders' ? `Ziel: ${cwd.split('/').join(' › ')}` : 'Ziel: Hauptordner'), h('div', { class: 'acts' },
  act(['Neuer Ordner', h('small', {}, 'Hier in diesem Ordner anlegen')], () => newFolder(view === 'folders' ? cwd : '')),
  act(['Dateien oder ZIP importieren', h('small', {}, 'Videos, MP3 und andere Tondateien. Ordner in einer ZIP bleiben erhalten.')], () => { sheet.close(); $('#importFile').click(); }),
  'webkitdirectory' in HTMLInputElement.prototype && act(['Ganzen Ordner importieren', h('small', {}, 'Mit allen Unterordnern')], () => { sheet.close(); $('#importDir').click(); })));

/* ---------- Start ---------- */
$('#openSettings').onclick = () => settings();
$('#conn').onclick = () => settings(!!conn.auth);
document.addEventListener('visibilitychange', async () => { if (!document.hidden) { lock = null; if (await connect()) pump(); } });
if ('serviceWorker' in navigator) {
  // Neue Version geladen: selbst neu starten, aber nur, wenn gerade nichts läuft
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    const idle = () => !sheet.open && !sel && !moving.size && !$('#link').value && !document.body.classList.contains('locked');
    const t = setInterval(() => { if (idle()) { clearInterval(t); location.reload(); } }, 500);
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
(async () => {
  render();
  const shared = new URLSearchParams(location.search), u = shared.get('url') || shared.get('text');
  if (await connect()) { pump(); if (u) { setLink(u); history.replaceState(null, '', './'); search(u); } }
  else if (conn.auth && !cfg.code) settings(true);
})();
// iOS lässt die Seite nach dem Schließen der Tastatur manchmal verschoben stehen
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('input,select')) window.scrollTo(0, window.scrollY); }, 60));
linkState();
