import { classify, parseHls, parseDash, visible } from './erkennen.js';
import { send, settings } from './helfer.js';

// Chrome beendet dieses Skript ständig, deshalb liegen die Funde im Sitzungsspeicher (nur bis Chrome schließt)
const key = (tab) => 'tab' + tab;
const load = async (tab) => (await chrome.storage.session.get(key(tab)))[key(tab)] || { page: '', items: [] };
let queue = Promise.resolve();
// Änderungen nacheinander ausführen, sonst überschreiben sich gleichzeitige Funde
const change = (tab, fn) => (queue = queue.then(async () => {
  const d = await load(tab);
  if (fn(d) === false) return;
  await chrome.storage.session.set({ [key(tab)]: d });
  await badge(tab, d);
}).catch((e) => console.warn('Ladestation:', e.message)));
async function badge(tab, d) {
  const n = visible(d.items, (await settings()).blocked).length;
  await chrome.action.setBadgeText({ tabId: tab, text: n ? String(Math.min(n, 99)) : '' }).catch(() => {});
}
chrome.action.setBadgeBackgroundColor({ color: '#0c6552' });

chrome.webRequest.onBeforeRequest.addListener((e) => {
  if (e.tabId >= 0) change(e.tabId, (d) => { d.page = e.url; d.items = []; });
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });
// Seiten wie YouTube wechseln das Video, ohne neu zu laden
chrome.tabs.onUpdated.addListener((tab, info) => {
  const bare = (u) => (u || '').split('#')[0];
  if (info.url) change(tab, (d) => { if (bare(d.page) === bare(info.url)) return false; d.page = info.url; d.items = d.items.filter((i) => Date.now() - i.at < 1500); });
});
chrome.tabs.onRemoved.addListener((tab) => chrome.storage.session.remove(key(tab)));

chrome.webRequest.onHeadersReceived.addListener((e) => {
  if (e.tabId < 0 || e.statusCode >= 400 || (e.statusCode >= 300 && e.statusCode < 400) || e.initiator === location.origin) return;
  const c = classify(e.url, e.responseHeaders);
  if (c) found(e.tabId, { url: e.url, ...c, at: Date.now() });
}, { urls: ['http://*/*', 'https://*/*'], types: ['xmlhttprequest', 'media', 'object', 'other', 'sub_frame'] }, ['responseHeaders']);

async function found(tab, item) {
  await change(tab, (d) => {
    if (d.items.some((i) => i.url === item.url)) return false;
    d.items.push(item);
    if (d.items.length > 60) d.items.shift();
  });
  if (item.type !== 'hls' && item.type !== 'dash') return;
  try {
    const r = await fetch(item.url, { credentials: 'include', signal: AbortSignal.timeout(10000) });
    if (!r.ok) return;
    const text = (await r.text()).slice(0, 2_000_000), more = item.type === 'hls' ? parseHls(text, item.url) : parseDash(text);
    await change(tab, (d) => { const i = d.items.find((x) => x.url === item.url); if (!i) return false; if (more) Object.assign(i, more); });
  } catch { /* ohne Zusatzangaben weiter */ }
}

/* Rechtsklick auf einen Link, ein Video oder die Seite */
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'link', title: 'Link an Ladestation senden', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'page', title: 'Video dieser Seite an Ladestation senden', contexts: ['page', 'video'] });
  });
});
chrome.contextMenus.onClicked.addListener(async (m, tab) => {
  let ok = true;
  try { await send({ page: m.menuItemId === 'link' ? m.linkUrl : tab.url }); } catch { ok = false; }
  await chrome.action.setBadgeText({ tabId: tab.id, text: ok ? '✓' : '!' });
  setTimeout(async () => badge(tab.id, await load(tab.id)), 2500);
});
