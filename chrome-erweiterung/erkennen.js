// Reine Erkennungslogik, ohne Chrome-Funktionen

// Häufige Werbe- und Messdienste. Eigene Einträge kommen über „Domain ausblenden“ dazu.
export const ADS = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'google-analytics.com', '2mdn.net', 'imasdk.googleapis.com', 'adnxs.com', 'adsrvr.org', 'amazon-adsystem.com', 'smartadserver.com', 'teads.tv', 'fwmrm.net', 'spotxchange.com', 'springserve.com', 'adform.net', 'criteo.com', 'criteo.net', 'moatads.com', 'outbrain.com', 'taboola.com', 'pubmatic.com', 'rubiconproject.com', 'openx.net', 'casalemedia.com', 'yieldlab.net', 'theadex.com', 'flashtalking.com', 'innovid.com', 'adition.com', 'serving-sys.com', 'connatix.com', 'primis.tech', 'vidoomy.com'];
export const matches = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));

const EXT = /\.(m3u8|mpd|mp4|m4v|mov|webm|mkv|mp3|m4a|flac)$/i;
const MIN = 400_000; // kleinere Dateien sind Vorschauen, Töne oder Bruchstücke

// headers: [{name, value}] -> null oder { type: 'hls'|'dash'|'video'|'audio', size }
export function classify(url, headers = [], ads = ADS) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || matches(u.hostname, ads)) return null;
  const get = (n) => headers.find((h) => h.name.toLowerCase() === n)?.value || '';
  const ct = get('content-type').split(';')[0].trim().toLowerCase(), ext = (u.pathname.match(EXT)?.[1] || '').toLowerCase();
  if (/mpegurl/.test(ct) || ext === 'm3u8') return { type: 'hls', size: 0 };
  if (ct === 'application/dash+xml' || ext === 'mpd') return { type: 'dash', size: 0 };
  // Stream-Stücke: gehören zu einer Liste, die schon gefunden wurde
  if (/mp2t|iso\.segment/.test(ct) || /\.(ts|m4s|cmfv|cmfa)$/i.test(u.pathname)) return null;
  const media = /^(video|audio)\//.exec(ct);
  if (!media && !(ext && /octet-stream|^$/.test(ct))) return null;
  const size = +(get('content-range').match(/\/(\d+)$/)?.[1] || get('content-length') || 0);
  if (size && size < MIN) return null;
  return { type: media ? media[1] : /mp3|m4a|flac/.test(ext) ? 'audio' : 'video', size };
}

// Inhalt einer .m3u8 auswerten
export function parseHls(text, url) {
  if (!text.trimStart().startsWith('#EXTM3U')) return null;
  const lines = text.split(/\r?\n/), abs = (p) => { try { return new URL(p, url).href; } catch { return null; } };
  const drm = /#EXT-X-(SESSION-)?KEY:.*(SAMPLE-AES|widevine|fairplay|com\.apple\.streamingkeydelivery|edef8ba9)/i.test(text);
  if (/#EXT-X-STREAM-INF/.test(text)) {
    const children = [], heights = new Set();
    lines.forEach((l, i) => {
      if (l.startsWith('#EXT-X-STREAM-INF')) {
        const r = l.match(/RESOLUTION=(\d+)x(\d+)/);
        if (r) heights.add(Math.min(+r[1], +r[2]));
        const next = lines.slice(i + 1).find((x) => x && !x.startsWith('#'));
        if (next) children.push(abs(next));
      } else if (/^#EXT-X-(MEDIA|I-FRAME-STREAM-INF)/.test(l)) { const m = l.match(/URI="([^"]+)"/); if (m) children.push(abs(m[1])); }
    });
    return { master: true, children: children.filter(Boolean), heights: [...heights].sort((a, b) => b - a), drm };
  }
  const duration = lines.reduce((s, l) => s + (l.startsWith('#EXTINF:') ? parseFloat(l.slice(8)) || 0 : 0), 0);
  return { master: false, children: [], heights: [], duration, live: !/#EXT-X-ENDLIST/.test(text) && !/PLAYLIST-TYPE:\s*VOD/i.test(text), drm };
}
export function parseDash(text) {
  if (!/<MPD[\s>]/.test(text)) return null;
  const heights = [...new Set([...text.matchAll(/\bheight="(\d+)"/g)].map((m) => +m[1]))].sort((a, b) => b - a);
  const d = text.match(/mediaPresentationDuration="PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?"/);
  return { heights, duration: d ? (+d[1] || 0) * 3600 + (+d[2] || 0) * 60 + (+d[3] || 0) : 0, live: /type="dynamic"/.test(text), drm: /<ContentProtection/.test(text), children: [] };
}

// Was im Fenster erscheint: ohne Unterlisten, ohne Dopplungen, das Wahrscheinlichste zuerst
export function visible(items, blocked = []) {
  const kids = new Set(items.flatMap((i) => i.children || [])), streams = items.some((i) => i.type === 'hls' || i.type === 'dash');
  const rank = (i) => (i.type === 'hls' || i.type === 'dash' ? (i.master || i.heights?.length ? 3 : 2) : i.type === 'video' ? 1 : 0);
  return items.filter((i) => !kids.has(i.url) && !matches(new URL(i.url).hostname, blocked) && !(i.duration && i.duration < 3 && !i.live)
      // neben einem Stream sind kleine Einzeldateien fast immer dessen Bruchstücke
      && !(streams && i.size && i.size < 8_000_000 && rank(i) < 2))
    .sort((a, b) => rank(b) - rank(a) || (b.size || 0) - (a.size || 0) || b.at - a.at);
}
