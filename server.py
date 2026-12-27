# /// script
# requires-python = ">=3.11"
# dependencies = ["yt-dlp[default,deno]", "deno", "imageio-ffmpeg", "segno"]
# ///
"""Ladestation-Helfer: holt Videos mit yt-dlp und liefert sie an die Web-App aus.

Läuft auf deinem eigenen PC oder Mac. Start über start-windows.bat bzw. start-mac.command.
"""
import hmac, ipaddress, json, mimetypes, os, re, secrets, shutil, socket, stat, subprocess, sys
import threading, time, uuid
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

import yt_dlp

VERSION = "1.5.0"
ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
DATA = Path(os.environ.get("BILDFANG_DATA", ROOT))
VIDEOS = DATA / "Videos"
META = DATA / "daten"
PORT = int(os.environ.get("BILDFANG_PORT", "8787"))
ALLOW_PRIVATE = os.environ.get("BILDFANG_TEST") == "1"
for d in (VIDEOS, META):
    d.mkdir(parents=True, exist_ok=True)


# ---------- Einstellungen / Zugangscode ----------
def load_code():
    f = META / "zugang.json"
    try:
        return json.loads(f.read_text("utf-8"))["code"]
    except Exception:
        code = "".join(secrets.choice("0123456789") for _ in range(6))
        f.write_text(json.dumps({"code": code}), "utf-8")
        return code


CODE = load_code()
_fails, _fail_lock = {}, threading.Lock()  # falscher Code -> Zeitpunkt


def code_ok(given):
    """Gibt True, False oder 'locked' zurück. 10 verschiedene falsche Codes sperren 10 Minuten."""
    now = time.time()
    with _fail_lock:
        for k in [k for k, t in _fails.items() if now - t >= 600]:
            del _fails[k]
        if len(_fails) >= 10:
            return "locked"
        if hmac.compare_digest((given or "").encode(), CODE.encode()):
            return True
        if given:
            # derselbe alte Code zählt nur einmal, sonst sperrt sich das eigene iPhone aus
            _fails.setdefault(given[:20], now)
        return False


# ---------- Werkzeuge ----------
def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    # yt-dlp erwartet den Dateinamen "ffmpeg", das Paket liefert einen längeren Namen
    import imageio_ffmpeg
    src = Path(imageio_ffmpeg.get_ffmpeg_exe())
    dst = META / "bin" / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
    if not dst.exists() or dst.stat().st_size != src.stat().st_size:
        dst.parent.mkdir(exist_ok=True)
        shutil.copy2(src, dst)
        dst.chmod(dst.stat().st_mode | stat.S_IEXEC)
    return str(dst)


FFMPEG = find_ffmpeg()
try:
    import deno
    DENO = {"deno": {"path": deno.find_deno_bin()}}
    import yt_dlp_ejs  # noqa: F401  (löst die Rechenaufgaben, die YouTube stellt)
    YOUTUBE_OK = True
except Exception:
    DENO = {"deno": {}}
    YOUTUBE_OK = False


class UserError(Exception):
    pass


def check_url(url):
    url = (url or "").strip()
    m = re.search(r"https?://\S+", url)
    if not m:
        if re.match(r"^[\w-]+(\.[\w-]+)+(/\S*)?$", url):
            url = "https://" + url
        else:
            raise UserError("Das ist kein Link. Er muss mit https:// anfangen.")
    else:
        url = m.group(0)
    host = urlsplit(url).hostname
    if not host:
        raise UserError("In dem Link fehlt die Adresse der Seite.")
    if not ALLOW_PRIVATE:
        try:
            ips = {i[4][0] for i in socket.getaddrinfo(host, None)}
        except OSError:
            raise UserError(f"Die Seite {host} ist nicht erreichbar.")
        if any(not ipaddress.ip_address(i.split("%")[0]).is_global for i in ips):
            raise UserError("Adressen im eigenen Heimnetz werden nicht geladen.")
    return url


def friendly(e):
    s = re.sub(r"\x1b\[[0-9;]*m", "", str(e))
    s = re.sub(r"^ERROR:\s*", "", s)
    low = s.lower()
    if "drm" in low:
        return "Das Video ist mit Kopierschutz (DRM) versehen. Das geht nicht."
    if "unsupported url" in low or "no video" in low:
        return "Auf dieser Seite wurde kein Video gefunden."
    if "not a bot" in low:
        return "Die Seite will gerade eine Anmeldung sehen. Versuche es später noch einmal."
    if "requested format is not available" in low or "only images are available" in low:
        return "Die Seite gibt gerade keine Videodaten heraus. Helfer neu starten, damit er yt-dlp aktualisiert, dann noch einmal versuchen."
    if "private video" in low or "login" in low or "sign in" in low:
        return "Das Video ist nur nach Anmeldung sichtbar und kann nicht geladen werden."
    if "http error 403" in low:
        return "Die Seite hat den Zugriff abgelehnt (403)."
    if "http error 404" in low:
        return "Unter diesem Link gibt es nichts mehr (404)."
    if any(w in low for w in ("timed out", "getaddrinfo", "unable to connect", "resolve")):
        return "Die Seite ist nicht erreichbar."
    return re.split(r"; please report|\(caused by", s)[0].strip()[:240]


def base_opts():
    return {
        "quiet": True, "no_warnings": True, "noprogress": True, "color": "never",
        "ffmpeg_location": FFMPEG, "js_runtimes": DENO, "socket_timeout": 20, "retries": 5,
        "fragment_retries": 10, "concurrent_fragment_downloads": 4, "noplaylist": True,
    }


# ---------- Link prüfen ----------
def short_side(f):
    w, h = f.get("width"), f.get("height")
    return min(w, h) if w and h else h


def analyze(url):
    url = check_url(url)
    with yt_dlp.YoutubeDL({**base_opts(), "extract_flat": "in_playlist", "playlistend": 100,
                           "skip_download": True}) as y:
        info = y.extract_info(url, download=False)
        if info.get("_type") == "playlist":
            entries = [e for e in info.get("entries") or [] if e]
            if len(entries) == 1 and entries[0].get("formats"):
                info = entries[0]
            elif not entries:
                raise UserError("Auf dieser Seite wurde kein Video gefunden.")
            else:
                return {"type": "list", "title": info.get("title") or "Gefundene Videos", "entries": [{
                    "url": e.get("webpage_url") if not e.get("formats") else url,
                    "index": n + 1 if e.get("formats") else None,
                    **({"url": e["url"]} if not e.get("formats") and e.get("url") else {}),
                    "list": e.get("_type") == "playlist" or bool(re.search("Tab|Playlist|Channel", e.get("ie_key") or "")),
                    "title": e.get("title") or f"Video {n + 1}", "duration": e.get("duration"),
                    "thumbnail": e.get("thumbnail") or ((e.get("thumbnails") or [{}])[-1].get("url")),
                } for n, e in enumerate(entries)]}
    formats = info.get("formats") or [info]
    dur = info.get("duration") or 0
    size = lambda f: f.get("filesize") or f.get("filesize_approx") or int((f.get("tbr") or 0) * 125 * dur)
    vids = [f for f in formats if f.get("vcodec") != "none"]
    auds = [f for f in formats if f.get("acodec") not in (None, "none") and f.get("vcodec") == "none"]
    asize = max([size(f) for f in auds], default=0)
    by = {}
    for f in vids:
        s = short_side(f)
        if s:
            by.setdefault(s, []).append(f)
    qualities = []
    for s in sorted(by, reverse=True):
        fs = by[s]
        # Größe des Formats schätzen, das später auch gewählt wird
        want = ("av01",) if s > 1080 else ("avc", "h264")
        top = max((f.get("fps") or 0) for f in fs)
        pick = [f for f in fs if (f.get("fps") or 0) == top]
        pick = [f for f in pick if str(f.get("vcodec")).startswith(want)] or pick
        b = max(pick, key=size)
        total = size(b) + (asize if b.get("acodec") == "none" else 0)
        qualities.append({"res": s, "fps": round(top) or None, "size": total or None})
    subs = info.get("subtitles") or {}
    auto = info.get("automatic_captions") or {}
    names = {k: "manual" for k in subs if k != "live_chat"}
    for k in ("de", "en", "tr", "de-orig", "en-orig", "tr-orig"):
        if k in auto and k not in names:
            names[k] = "auto"
    return {
        "type": "video", "live": bool(info.get("is_live")), "url": url, "title": info.get("title") or "Video",
        "uploader": info.get("uploader") or info.get("channel"), "site": info.get("extractor_key"),
        "duration": info.get("duration"), "thumbnail": info.get("thumbnail"),
        "qualities": qualities, "audio_size": asize or None,
        "has_video": bool(vids),
        "subs": [{"lang": k, "auto": v == "auto"} for k, v in list(names.items())[:40]],
    }


# ---------- Aufträge ----------
jobs, jobs_lock = {}, threading.Lock()
pool = ThreadPoolExecutor(max_workers=2)


class Cancelled(Exception):
    pass


def probe(path):
    out = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True).stderr.decode("utf-8", "replace")
    v = re.search(r"Stream #.*?Video: (\w+)(?:.*?, )(\d{2,5})x(\d{2,5})(.*)", out)
    a = re.search(r"Stream #.*?Audio: (\w+)", out)
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", out)
    fps = re.search(r"([\d.]+) fps", v.group(4)) if v else None
    return {
        "vcodec": v.group(1) if v else None, "width": int(v.group(2)) if v else None,
        "height": int(v.group(3)) if v else None, "fps": float(fps.group(1)) if fps else None,
        "acodec": a.group(1) if a else None, "pix10": bool(v and "10le" in v.group(0)),
        "duration": int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]) if d else None,
    }


def run_ffmpeg(job, args, duration):
    p = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args[:-1],
                          "-progress", "pipe:1", args[-1]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    tail = []
    for raw in p.stdout:
        line = raw.decode("utf-8", "replace").strip()
        if job["cancel"]:
            p.kill()
            p.wait()
            raise Cancelled()
        m = re.match(r"out_time_us=(\d+)", line)
        if m and duration:
            job["progress"] = min(1, int(m[1]) / 1e6 / duration)
        elif "=" not in line:
            tail.append(line)
    if p.wait():
        raise UserError("Umwandeln fehlgeschlagen: " + " ".join(tail)[-200:])


def make_compatible(job, src, dst):
    """MP4 daraus machen, das iPhone und Mac abspielen und das Bild für Bild lesbar ist."""
    i = probe(src)
    v, a = i["vcodec"], i["acodec"]
    args = ["-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn"]
    keep = v in ("hevc", "av1") or (v == "h264" and not i["pix10"])
    if keep:
        args += ["-c:v", "copy"] + (["-tag:v", "hvc1"] if v == "hevc" else [])
    else:
        args += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
                 "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-fps_mode", "passthrough"]
    args += ["-c:a", "copy"] if a in ("aac", "mp3", "ac3", "eac3", "alac") else ["-c:a", "aac", "-b:a", "192k"]
    args += ["-movflags", "+faststart", str(dst)]
    job["status"] = "finishing" if keep else "converting"
    job["progress"] = 0
    run_ffmpeg(job, args, i["duration"])
    return probe(dst)


def safe_name(title):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]', " ", title)
    return re.sub(r"\s+", " ", s).strip(" .")[:110] or "Video"


def pick_format(audio, res):
    if audio:
        return {"format": "ba/b", "format_sort": ["lang", "acodec:aac"]}
    return {"format": "bv*+ba/b", "merge_output_format": "mp4/mkv",
            "format_sort": ["lang", f"res:{res}", "fps", "vcodec:" + ("av01" if res > 1080 else "h264"), "acodec:aac"]}


def job_opts(job):
    """Grundeinstellungen eines Auftrags; bei Funden der Chrome-Erweiterung mit der Seite als Absender."""
    opts = base_opts()
    if job.get("referer"):
        u = urlsplit(job["referer"])
        opts["http_headers"] = {"Referer": job["referer"], "Origin": f"{u.scheme}://{u.netloc}",
                                **({"User-Agent": job["ua"]} if job.get("ua") else {})}
    # Pro Auftrag genau ein Video, auch wenn der Link zu einer Liste führt
    opts["playlist_items"] = str(int(job.get("index") or 1))
    if job.get("index"):
        opts["noplaylist"] = False
    return opts


def first(info):
    if info.get("_type") == "playlist":
        return next((e for e in info.get("entries") or [] if e), None) or {}
    return info


def download(job, work, audio):
    """Fertiges Video holen. Gibt (Datei, Infos) zurück."""
    parts = {}

    def hook(d):
        if job["cancel"]:
            raise Cancelled()
        if d["status"] not in ("downloading", "finished"):
            return
        fid = (d.get("info_dict") or {}).get("format_id")
        total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
        parts[fid] = (d.get("downloaded_bytes") or 0, total)
        done, allb = sum(p[0] for p in parts.values()), sum(p[1] for p in parts.values())
        # Bild und Ton kommen nacheinander: erwartete Gesamtgröße mitrechnen
        allb = max(allb, job.get("expect") or 0, done)
        fi, fn = d.get("fragment_index"), d.get("fragment_count")
        job["progress"] = done / allb if allb and not (fn and not total) else (fi or 0) / fn if fn else 0
        job["bytes"], job["total"] = done, allb
        job["speed"], job["eta"] = d.get("speed"), d.get("eta")

    opts = {**job_opts(job), **pick_format(audio, job["res"]), "outtmpl": str(work / "roh.%(ext)s"),
            "progress_hooks": [hook], "writethumbnail": True, "windowsfilenames": True}
    if job.get("subs") and not audio:
        opts.update(writesubtitles=True, writeautomaticsub=True, subtitleslangs=[re.escape(job["subs"])],
                    subtitlesformat="vtt/srt/best", ignoreerrors=False)

    def fetch(o):
        with yt_dlp.YoutubeDL(o) as y:
            return y.extract_info(job["url"], download=True)

    try:
        info = fetch(opts)
    except yt_dlp.utils.DownloadError as e:
        # Untertitel sind Beiwerk: fehlen sie, das Video trotzdem laden
        if job["cancel"] or not opts.get("writesubtitles") or "subtitle" not in str(e).lower():
            raise
        opts.update(writesubtitles=False, writeautomaticsub=False)
        job["note"] = "ohne Untertitel"
        info = fetch(opts)
    media = [f for f in work.iterdir() if f.stem == "roh" and f.suffix.lower() not in
             (".jpg", ".jpeg", ".png", ".webp", ".vtt", ".srt", ".part", ".ytdl", ".image")]
    if not media:
        raise UserError("Es wurde keine Videodatei gefunden.")
    return max(media, key=lambda f: f.stat().st_size), first(info)


def record_live(job, work, audio):
    """Livestream mitschneiden, bis jemand stoppt, das Limit erreicht ist oder der Stream endet."""
    fmt = {**pick_format(audio, job["res"])}
    if not audio:
        fmt["format"] = "b[protocol*=m3u8]/bv*[protocol*=m3u8]+ba[protocol*=m3u8]/bv*+ba/b"
    with yt_dlp.YoutubeDL({**job_opts(job), **fmt, "skip_download": True}) as y:
        info = first(y.extract_info(job["url"], download=False))
        inputs = []
        for f in info.get("requested_formats") or [info]:
            head = dict(f.get("http_headers") or {})
            cookie = y.cookiejar.get_cookie_header(f["url"])
            if cookie:
                head["Cookie"] = cookie
            inputs += ["-headers", "".join(f"{k}: {v}\r\n" for k, v in head.items()), "-i", f["url"]]
    if not inputs:
        raise UserError("Es wurde kein Livestream gefunden.")
    two = len(info.get("requested_formats") or []) > 1
    out = work / "roh.mkv"  # MKV bleibt auch nach einem Abbruch lesbar
    maps = ["-map", "0:a:0", "-vn"] if audio else ["-map", "0:v:0", "-map", ("1" if two else "0") + ":a:0?"]
    # stdin bleibt offen: Mit "q" beendet FFmpeg die Aufnahme sauber
    p = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *inputs, *maps, "-c", "copy",
                          "-t", str(job["limit"] * 60), "-flush_packets", "1", "-progress", "pipe:1", str(out)],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    job.update(status="live", live=True, recorded=0, bytes=0)
    tail, moved = [], [time.time()]

    def read():
        for raw in p.stdout:
            line = raw.decode("utf-8", "replace").strip()
            m = re.match(r"out_time_us=(\d+)", line)
            if m:
                sec = int(m[1]) / 1e6
                if sec > job["recorded"]:
                    job["recorded"], moved[0] = sec, time.time()
            elif "=" not in line:
                tail.append(line)

    t = threading.Thread(target=read, daemon=True)
    t.start()
    asked = None
    while p.poll() is None:
        time.sleep(0.3)
        if out.exists():
            job["bytes"] = out.stat().st_size
        if job["cancel"]:
            p.kill()
            p.wait()
            raise Cancelled()
        stalled = time.time() - moved[0] > 60
        full = shutil.disk_usage(work).free < 1_000_000_000
        if asked is None and (job["stop"] or stalled or full):
            asked = time.time()
            if full:
                job["note"] = "nur bis die Festplatte voll war"
            try:
                p.stdin.write(b"q")
                p.stdin.flush()
            except OSError:
                pass
        elif asked and time.time() - asked > 12:
            p.kill()
    t.join(3)
    if not out.exists() or out.stat().st_size < 2000 or not job["recorded"]:
        raise UserError("Der Livestream ließ sich nicht aufnehmen. " + " ".join(tail)[-160:])
    try:
        info["thumbnail"] and _thumb(info["thumbnail"], work)
    except Exception:
        pass
    return out, info


def _thumb(url, work):
    with yt_dlp.YoutubeDL(base_opts()) as y:
        (work / "roh.jpg").write_bytes(y.urlopen(check_url(url)).read(5_000_000))


def make_audio(job, src, out, cover, title, artist):
    i, mp3 = probe(src), out.suffix == ".mp3"
    if not i["acodec"]:
        raise UserError("Dieses Video hat keinen Ton.")
    job.update(status="converting" if mp3 and i["acodec"] != "mp3" else "finishing", progress=0)
    tags = ["-map_metadata", "-1", "-metadata", f"title={title}", "-metadata", f"artist={artist or ''}"]
    if mp3:
        # Titelbild, Name und Interpret stehen in der Datei und erscheinen in Musik-Apps
        args = ["-i", str(src), *(["-i", str(cover)] if cover else []), "-map", "0:a:0",
                *(["-map", "1:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"] if cover else ["-vn"]),
                *(["-c:a", "copy"] if i["acodec"] == "mp3" else ["-c:a", "libmp3lame", "-q:a", "2"]),
                *tags, "-id3v2_version", "3", str(out)]
    else:
        args = ["-i", str(src), "-map", "0:a:0", "-vn",
                *(["-c:a", "copy"] if i["acodec"] == "aac" else ["-c:a", "aac", "-b:a", "192k"]),
                *tags, "-movflags", "+faststart", str(out)]
    run_ffmpeg(job, args, i["duration"])
    return {**probe(out), "width": None, "height": None, "fps": None, "vcodec": None}


def is_live(job):
    with yt_dlp.YoutubeDL({**job_opts(job), "skip_download": True}) as y:
        return bool(first(y.extract_info(job["url"], download=False)).get("is_live"))


def run_job(job):
    work, handed_over = META / "tmp" / job["id"], False
    try:
        if job["cancel"]:
            raise Cancelled()
        work.mkdir(parents=True, exist_ok=True)
        job["status"] = "loading"
        # Die App weiß schon, ob es ein Livestream ist; Erweiterung und Kurzbefehl nicht
        if not job["source"] and job["live"] is None and is_live(job):
            job["live"] = handed_over = True
            # eigener Faden, damit lange Aufnahmen keine Downloads blockieren
            threading.Thread(target=run_job, args=(job,), daemon=True).start()
            return
        vid, audio = job["id"], job["kind"] == "audio"
        tdst = META / f"{vid}.jpg"
        if job["source"]:
            info, src = {"uploader": job["uploader"]}, Path(job["source"])
            old = META / f"{job['from']}.jpg"
            if job["from"] and old.exists():
                shutil.copy(old, tdst)
        elif job["live"]:
            src, info = record_live(job, work, audio)
        else:
            src, info = download(job, work, audio)
        title = job.get("title") or info.get("title") or "Video"
        ext = "." + job["audio"] if audio else ".mp4"
        out = work / ("fertig" + ext)
        thumb = next((f for f in work.iterdir() if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".image")), None)
        if thumb:
            subprocess.run([FFMPEG, "-loglevel", "error", "-y", "-i", str(thumb), "-vf", "scale=640:-2",
                            "-frames:v", "1", str(tdst)], capture_output=True)
        artist = info.get("artist") or info.get("uploader") or info.get("channel")
        if audio:
            meta = make_audio(job, src, out, tdst if tdst.exists() else None, title, artist)
        else:
            meta = make_compatible(job, src, out)
        if not tdst.exists() and not audio:
            subprocess.run([FFMPEG, "-loglevel", "error", "-y", "-ss", str((meta["duration"] or 0) * 0.1), "-i", str(out),
                            "-vf", "scale=640:-2", "-frames:v", "1", str(tdst)], capture_output=True)
        sub = next((f for f in work.iterdir() if f.suffix.lower() in (".vtt", ".srt")), None)
        if sub:
            subprocess.run([FFMPEG, "-loglevel", "error", "-y", "-i", str(sub), str(META / f"{vid}.vtt")], capture_output=True)
        if job["cancel"]:
            raise Cancelled()
        final = VIDEOS / f"{safe_name(title)} [{vid}]{ext}"
        shutil.move(str(out), final)
        rec = {"id": vid, "file": final.name, "title": title, "kind": job["kind"], "folder": job["folder"], "via": job["via"],
               "source": job.get("referer") or job["url"],
               "uploader": info.get("uploader") or info.get("channel"), "added": int(time.time() * 1000),
               "size": final.stat().st_size, "duration": meta["duration"], "width": meta["width"],
               "height": meta["height"], "fps": meta["fps"], "vcodec": meta["vcodec"],
               "thumb": tdst.exists(), "subs": (META / f"{vid}.vtt").exists() and (job.get("subs") or True) or None}
        (META / f"{vid}.json").write_text(json.dumps(rec, ensure_ascii=False), "utf-8")
        job.update(status="done", progress=1)
    except Exception as e:
        for x in ("jpg", "vtt"):
            (META / f"{job['id']}.{x}").unlink(missing_ok=True)
        if job["cancel"]:
            job["status"] = "cancelled"
        else:
            job.update(status="error", error=str(e) if isinstance(e, UserError) else friendly(e))
            print("  Fehler:", job["error"], flush=True)
    finally:
        if not handed_over:
            job["finished"] = time.time()
            shutil.rmtree(work, ignore_errors=True)


def add_job(b, source=None, jid=None):
    """source: Pfad einer vorhandenen Datei, die nur umgewandelt wird."""
    ref = str(b.get("referer") or "")[:2000]
    job = {"id": jid or uuid.uuid4().hex[:10], "url": b.get("url") if source else check_url(b.get("url")),
           "title": str(b.get("title") or "")[:200] or None,
           "kind": "audio" if b.get("kind") == "audio" else "video", "audio": "mp3" if b.get("audio") == "mp3" else "m4a",
           "folder": str(b.get("folder") or "")[:300] or None, "res": int(b.get("res") or 1080),
           "subs": str(b["subs"])[:20] if b.get("subs") else None, "index": b.get("index"),
           "expect": b.get("expect"), "via": str(b.get("via") or "")[:12],
           "referer": ref if re.match(r"https?://[^\s]+$", ref) else None,
           "ua": re.sub(r"[\r\n]", "", str(b.get("ua") or ""))[:400] or None,
           "live": bool(b.get("live")) if "live" in b or b.get("via") == "app" else None,
           "limit": max(1, min(720, int(b.get("limit") or 120))), "stop": False,
           "source": str(source) if source else None, "from": b.get("from"), "uploader": b.get("uploader"),
           "status": "waiting", "progress": 0, "cancel": False, "created": time.time()}
    with jobs_lock:
        jobs[job["id"]] = job
    if job["live"]:
        threading.Thread(target=run_job, args=(job,), daemon=True).start()
    else:
        pool.submit(run_job, job)
    return job


def public(job):
    return {k: v for k, v in job.items() if k not in ("source", "ua")}


def library():
    out = []
    for f in META.glob("*.json"):
        if f.name == "zugang.json":
            continue
        try:
            r = json.loads(f.read_text("utf-8"))
        except Exception:
            continue
        if (VIDEOS / r["file"]).exists():
            out.append(r)
    return sorted(out, key=lambda r: -r["added"])


def record(vid):
    if not re.fullmatch(r"[0-9a-f]{10}", vid or ""):
        return None
    f = META / f"{vid}.json"
    if not f.exists():
        return None
    r = json.loads(f.read_text("utf-8"))
    return r if (VIDEOS / r["file"]).exists() else None


# ---------- Webserver ----------
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")  # Windows kann beides in der Registry verstellt haben


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60

    def log_message(self, *a):
        pass

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")

    def js(self, obj, status=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(b)

    def authed(self, q):
        ok = code_ok(self.headers.get("X-Code") or q.get("code", [""])[0])
        if ok is True:
            return True
        self.js({"error": "Zu viele falsche Versuche. Warte 10 Minuten." if ok == "locked" else "Der Code stimmt nicht.",
                 "auth": True}, 429 if ok == "locked" else 401)
        return False

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 100_000:
            self.close_connection = True
            raise UserError("Anfrage zu groß.")
        d = json.loads(self.rfile.read(n) or b"{}")
        return d if isinstance(d, dict) else {}

    def send_file(self, path, ctype, cache="no-cache", download=None):
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
        if m and (m[1] or m[2]):
            if m[1]:
                start, end = int(m[1]), min(int(m[2]) if m[2] else size - 1, size - 1)
            else:
                start = max(0, size - int(m[2]))
            if start > end:
                self.send_response(416)
                self.cors()
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            status = 206
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", cache)
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if download:
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{quote(download)}")
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                chunk = f.read(min(1 << 18, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)

    def route(self, method):
        u = urlsplit(self.path)
        q, p = parse_qs(u.query), unquote(u.path)
        try:
            if p.startswith("/api/") or p.startswith("/media/"):
                # Der Text wird immer gelesen, damit die Verbindung sauber bleibt
                b = self.body() if method == "POST" else {}
                if not self.authed(q):
                    self.close_connection = self.close_connection or method == "PUT"
                    return
                return self.api(method, p, q, b)
            if method in ("GET", "HEAD"):
                f = (APP / (p.lstrip("/") or "index.html")).resolve()
                if f.is_file() and f.is_relative_to(APP):
                    return self.send_file(f, mimetypes.guess_type(f.name)[0] or "application/octet-stream")
            self.js({"error": "Nicht gefunden"}, 404)
        except UserError as e:
            self.js({"error": str(e)}, 400)
        except yt_dlp.utils.YoutubeDLError as e:
            self.js({"error": friendly(e)}, 422)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError):
            self.close_connection = True
        except (ValueError, json.JSONDecodeError):
            self.js({"error": "Ungültige Anfrage."}, 400)
        except Exception as e:
            print("  Interner Fehler:", repr(e), flush=True)
            self.close_connection = True
            try:
                self.js({"error": "Im Helfer ist etwas schiefgelaufen."}, 500)
            except OSError:
                pass

    def api(self, method, p, q, b):
        if p == "/api/status":
            return self.js({"app": "bildfang",  # interner Name, bleibt für ältere App-Versionen
                             "version": VERSION, "ytdlp": yt_dlp.version.__version__,
                            "youtube": YOUTUBE_OK, "name": re.sub(r"[.-](local|fritz[.-]box|home|lan)$", "", socket.gethostname()),
                            "free": shutil.disk_usage(VIDEOS).free})
        if p == "/api/analyze" and method == "POST":
            return self.js(analyze(b.get("url")))
        if p == "/api/jobs" and method == "POST":
            return self.js(public(add_job(b)))
        if p == "/api/jobs":
            with jobs_lock:
                for k in [k for k, j in jobs.items() if j.get("finished") and time.time() - j["finished"] > 86400]:
                    del jobs[k]
                return self.js(sorted((public(j) for j in jobs.values()), key=lambda j: -j["created"]))
        m = re.fullmatch(r"/api/jobs/([0-9a-f]{10})", p)
        if m and method == "DELETE":
            j = jobs.get(m[1])
            if j and not j.get("finished"):
                j["cancel"] = True
                if j["status"] == "waiting":
                    j["status"] = "cancelled"
            else:
                jobs.pop(m[1], None)
            return self.js({"ok": True})
        m = re.fullmatch(r"/api/jobs/([0-9a-f]{10})/stop", p)
        if m and method == "POST":
            if m[1] in jobs:
                jobs[m[1]]["stop"] = True
            return self.js({"ok": True})
        m = re.fullmatch(r"/api/library/([0-9a-f]{10})/convert", p)
        r = record(m[1]) if m and method == "POST" else None
        if r:
            return self.js(public(add_job({"kind": "audio", "audio": b.get("audio"), "title": r["title"], "url": r.get("source"),
                                           "folder": b.get("folder") or r.get("folder"), "uploader": r.get("uploader"),
                                           "from": r["id"], "via": "app"}, VIDEOS / r["file"])))
        if p == "/api/convert" and method == "PUT":
            return self.convert_upload(q)
        if p == "/api/library":
            return self.js(library())
        m = re.fullmatch(r"/api/library/([0-9a-f]{10})", p)
        if m and method == "DELETE":
            r = record(m[1])
            if r:
                (VIDEOS / r["file"]).unlink()
                for e in ("json", "jpg", "vtt"):
                    (META / f"{m[1]}.{e}").unlink(missing_ok=True)
            return self.js({"ok": True})
        m = re.fullmatch(r"/media/([0-9a-f]{10})(/thumb|/subs)?", p)
        r = record(m[1]) if m else None
        if r and method in ("GET", "HEAD"):
            if m[2]:
                f = META / f"{r['id']}.{'jpg' if m[2] == '/thumb' else 'vtt'}"
                if f.exists():
                    return self.send_file(f, "image/jpeg" if m[2] == "/thumb" else "text/vtt; charset=utf-8", "max-age=86400")
            else:
                return self.send_file(VIDEOS / r["file"], {".mp3": "audio/mpeg", ".m4a": "audio/mp4"}.get(Path(r["file"]).suffix, "video/mp4"),
                                      download=r["file"] if "download" in q else None)
        self.js({"error": "Nicht gefunden"}, 404)

    def convert_upload(self, q):
        """Datei vom iPhone annehmen und nur den Ton zurückgeben."""
        size, get = int(self.headers.get("Content-Length") or 0), lambda k: q.get(k, [""])[0]
        self.close_connection = True
        if size <= 0:
            raise UserError("Die Datei ist leer.")
        if size + 1_000_000_000 > shutil.disk_usage(META).free:
            raise UserError("Auf dem Computer ist zu wenig Platz.")
        jid = uuid.uuid4().hex[:10]
        work = META / "tmp" / jid
        work.mkdir(parents=True, exist_ok=True)
        try:
            left = size
            with open(work / "hochgeladen.bin", "wb") as f:
                while left:
                    chunk = self.rfile.read(min(1 << 20, left))
                    if not chunk:
                        raise UserError("Die Übertragung ist abgebrochen.")
                    f.write(chunk)
                    left -= len(chunk)
        except BaseException:
            shutil.rmtree(work, ignore_errors=True)
            raise
        self.js(public(add_job({"kind": "audio", "audio": get("audio"), "title": get("title"), "folder": get("folder"),
                                "uploader": get("uploader"), "via": "app"}, work / "hochgeladen.bin", jid)))

    def do_PUT(self): self.route("PUT")
    def do_GET(self): self.route("GET")
    def do_HEAD(self): self.route("HEAD")
    def do_POST(self): self.route("POST")
    def do_DELETE(self): self.route("DELETE")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
        self.send_header("Access-Control-Allow-Headers", "X-Code, Content-Type, Range")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        self.end_headers()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # Unter Windows würde sonst ein zweiter Start denselben Port still mitbenutzen
    allow_reuse_address = os.name != "nt"

    def handle_error(self, request, client_address):
        pass


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def tailscale():
    exe = shutil.which("tailscale")
    for c in (r"C:\Program Files\Tailscale\tailscale.exe", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"):
        if not exe and Path(c).exists():
            exe = c
    return exe


def tailscale_url():
    """https-Adresse, falls 'tailscale serve' schon auf die Ladestation zeigt."""
    exe = tailscale()
    if not exe:
        return None
    try:
        run = lambda *a: subprocess.run([exe, *a], capture_output=True, timeout=6).stdout.decode("utf-8", "replace")
        if f":{PORT}" not in run("serve", "status"):
            return None
        return "https://" + json.loads(run("status", "--json"))["Self"]["DNSName"].rstrip(".")
    except Exception:
        return None


def setup_tailscale():
    exe = tailscale()
    if not exe:
        print("\nTailscale ist noch nicht installiert: https://tailscale.com/download\n"
              "Installieren, anmelden, dann dieses Skript noch einmal starten.")
        return
    print("Richte die https-Adresse ein. Falls ein Link erscheint: öffnen und HTTPS erlauben.\n")
    subprocess.run([exe, "serve", "--bg", str(PORT)])
    url = tailscale_url()
    print(f"\nFertig. Deine Adresse: {url}" if url else "\nNoch nicht aktiv. Bitte die Meldung oben beachten.")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if "--tailscale" in sys.argv:
        return setup_tailscale()
    shutil.rmtree(META / "tmp", ignore_errors=True)
    try:
        srv = Server(("0.0.0.0", PORT), Handler)
    except OSError:
        print(f"Port {PORT} ist belegt. Läuft die Ladestation schon in einem anderen Fenster?")
        return
    secure = tailscale_url()
    url = secure or f"http://{lan_ip()}:{PORT}"
    print(f"\n  LADESTATION {VERSION}  ·  yt-dlp {yt_dlp.version.__version__}\n")
    try:
        import segno
        segno.make(url).terminal(compact=True)
    except Exception:
        pass
    print(f"\n  Adresse fürs iPhone:  {url}\n  Zugangscode:          {CODE[:3]} {CODE[3:]}\n")
    if not secure:
        print("  Gilt nur im eigenen WLAN. Für Offline-Nutzung und unterwegs: siehe LIESMICH, Schritt 3.\n")
    print("  Fenster offen lassen. Beenden mit Strg+C.\n", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        for j in jobs.values():
            j["cancel"] = True


if __name__ == "__main__":
    main()
