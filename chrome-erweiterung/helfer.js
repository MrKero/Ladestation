// Verbindung zum Helfer der Ladestation
export const DEF = { server: 'http://localhost:8787', code: '', res: 1080, as: 'video', blocked: [] };
export const settings = async () => ({ ...DEF, ...(await chrome.storage.local.get(DEF)) });
export async function api(path, method = 'GET', body) {
  const s = await settings();
  let r, d;
  try { r = await fetch(s.server + path, { method, headers: { 'X-Code': s.code, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) }); }
  catch { throw Object.assign(new Error('Die Ladestation ist nicht erreichbar. Läuft der Helfer?'), { offline: true }); }
  try { d = await r.json(); } catch { throw Object.assign(new Error('Unter dieser Adresse läuft keine Ladestation.'), { offline: true }); }
  if (!r.ok) throw Object.assign(new Error(d.error || 'Fehler ' + r.status), { auth: d.auth });
  return d;
}
// item fehlt: die ganze Seite an yt-dlp geben
export async function send({ item, page, title }) {
  const s = await settings();
  return api('/api/jobs', 'POST', {
    url: item ? item.url : page, title: item ? title : null, via: 'chrome', res: s.res,
    kind: s.as === 'video' && item?.type !== 'audio' ? 'video' : 'audio', audio: s.as === 'm4a' ? 'm4a' : 'mp3',
    ...(item && { referer: page, ua: navigator.userAgent }),
  });
}
