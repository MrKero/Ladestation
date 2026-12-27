import { visible } from './erkennen.js';
import { api, send, settings } from './helfer.js';
const $ = (s) => document.querySelector(s);
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k.filter((x) => x != null)); return e; };
const size = (n) => (!n ? '' : n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
const clock = (t) => { t = Math.round(t || 0); const h = Math.floor(t / 3600), p = (n) => String(n).padStart(2, '0'); return (h ? h + ':' + p(Math.floor(t / 60) % 60) : Math.floor(t / 60)) + ':' + p(t % 60); };
const say = (t, bad) => { $('#msg').hidden = !t; $('#msg').textContent = t || ''; $('#msg').className = bad ? 'bad' : ''; };

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
let cfg = await settings();

async function connect() {
  try { const s = await api('/api/status'); document.body.className = 'ok'; $('#state').textContent = s.name; return true; }
  catch (e) { document.body.className = 'off'; $('#state').textContent = e.auth ? 'Code eingeben' : 'Nicht verbunden'; if (cfg.code || !e.auth) say(e.message, true); openSetup(true); return false; }
}
function openSetup(on) { $('#setup').hidden = !on; $('#gear').setAttribute('aria-expanded', on); }
$('#gear').onclick = () => openSetup($('#setup').hidden);
$('#code').value = cfg.code; $('#server').value = cfg.server;
$('#setup').onsubmit = async (e) => {
  e.preventDefault(); say('Verbinde …');
  let s = $('#server').value.trim().replace(/\/+$/, '') || 'http://localhost:8787';
  if (!/^https?:\/\//.test(s)) s = (/\.ts\.net$/.test(s) ? 'https://' : 'http://') + s;
  await chrome.storage.local.set({ server: s, code: $('#code').value.replace(/\D/g, '') });
  cfg = await settings();
  if (await connect()) { say(''); openSetup(false); poll(); }
};
for (const k of ['as', 'res']) { $('#' + k).value = cfg[k]; $('#' + k).onchange = async (e) => { await chrome.storage.local.set({ [k]: k === 'res' ? +e.target.value : e.target.value }); cfg = await settings(); $('#resBox').style.visibility = cfg.as === 'video' ? '' : 'hidden'; }; }
$('#resBox').style.visibility = cfg.as === 'video' ? '' : 'hidden';

async function go(btn, what) {
  btn.disabled = true;
  try { await send(what); say('An die Ladestation geschickt.'); poll(); setTimeout(() => { btn.disabled = false; }, 1500); }
  catch (e) { say(e.message, true); btn.disabled = false; if (e.auth || e.offline) connect(); }
}
const web = /^https?:/.test(tab?.url || '');
$('#page').disabled = !web;
$('#pageUrl').textContent = web ? new URL(tab.url).hostname.replace(/^www\./, '') : 'Hier gibt es nichts zu laden';
$('#page').onclick = (e) => go(e.currentTarget, { page: tab.url });

const NAMES = { hls: 'Stream', dash: 'Stream', video: 'Videodatei', audio: 'Tondatei' };
async function list() {
  const k = 'tab' + tab?.id, d = (await chrome.storage.session.get(k))[k], items = visible(d?.items || [], cfg.blocked).slice(0, 12);
  $('#hits').hidden = !items.length;
  $('#list').replaceChildren(...items.map((i) => {
    const u = new URL(i.url), res = i.heights?.[0], info = [i.live && !i.master ? 'Live' : '', res ? 'bis ' + (res >= 2160 ? '4K' : res + 'p') : '', i.duration && !i.live ? clock(i.duration) : '', size(i.size), u.hostname.replace(/^www\./, '')].filter(Boolean).join(' · ');
    const b = el('button', { className: 'card', title: i.url }, el('b', {}, i.drm ? 'Kopiergeschützt' : `${NAMES[i.type]}: ${decodeURIComponent(u.pathname.split('/').pop() || u.hostname)}`), el('small', {}, i.drm ? 'Kann nicht geladen werden' : info));
    b.disabled = !!i.drm;
    b.onclick = () => go(b, { item: i, page: tab.url, title: tab.title });
    return el('li', {}, b, el('button', { className: 'hide', title: u.hostname + ' künftig ausblenden', ariaLabel: u.hostname + ' künftig ausblenden', onclick: () => block([...new Set([...cfg.blocked, u.hostname])]) }, '–'));
  }));
}
async function block(next) { await chrome.storage.local.set({ blocked: next }); cfg = await settings(); list(); showBlocked(); }
function showBlocked() {
  $('#blockedBox').hidden = !cfg.blocked.length;
  $('#blocked').replaceChildren(...cfg.blocked.map((d) => el('li', {}, d, el('button', { type: 'button', onclick: () => block(cfg.blocked.filter((x) => x !== d)) }, 'Wieder zeigen'))));
}
chrome.storage.session.onChanged.addListener(list);

const STATE = { waiting: 'Wartet', loading: 'Lädt', finishing: 'Wird fertig gemacht', converting: 'Wird umgewandelt', live: 'Nimmt auf', done: 'Fertig, kommt aufs iPhone', cancelled: 'Abgebrochen' };
let timer;
async function poll() {
  clearTimeout(timer);
  let jobs;
  try { jobs = (await api('/api/jobs')).slice(0, 4); } catch { return; }
  $('#jobsHead').hidden = !jobs.length;
  $('#jobs').replaceChildren(...jobs.map((j) => {
    const live = j.status === 'live', run = !j.finished && j.status !== 'cancelled';
    const act = (path, method) => async () => { await api(path, method).catch((e) => say(e.message, true)); poll(); };
    return el('li', {}, el('b', {}, j.title || j.url), el('small', { className: j.status === 'error' ? 'bad' : '' }, j.status === 'error' ? j.error : STATE[j.status] + (live ? ` · ${clock(j.recorded)} · ${size(j.bytes)}` : ['loading', 'converting', 'finishing'].includes(j.status) ? ` · ${Math.round((j.progress || 0) * 100)} %` : '')),
      run ? el('button', { onclick: live ? act(`/api/jobs/${j.id}/stop`, 'POST') : act('/api/jobs/' + j.id, 'DELETE') }, live ? (j.stop ? 'Endet …' : 'Beenden') : 'Abbrechen') : null);
  }));
  timer = setTimeout(poll, 1200);
}
showBlocked(); list();
if (await connect()) poll();
