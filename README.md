# Ladestation

Videos per Link laden, auf dem iPhone sammeln und Bild für Bild ansehen. Eine Web-App für den privaten Gebrauch, ohne Werbung, ohne Konto und ohne fremde Server.

![Mediathek, Player mit Bildrad und Ausschneiden](docs/vorschau.png)

## Was sie kann

**Laden**

- Videos von allen Seiten, die [yt-dlp](https://github.com/yt-dlp/yt-dlp) unterstützt, bis 4K
- nur Ton als MP3 oder M4A
- Untertitel und ganze Playlists (bis 100 Videos)
- laufende Livestreams aufnehmen, bis zu 12 Stunden
- Chrome-Erweiterung, die Videos beim Abspielen erkennt und an die Ladestation schickt
- nachträglich eine MP3 aus jedem Video machen
- automatische Umwandlung, falls das iPhone ein Format nicht abspielen kann

**Ansehen**

- exakt Bild für Bild, auch bei schwankender Bildrate
- Bildrad, Wischgesten, Zoom bis 12×, Tempo von 0,1× bis 3× per Halten und Wischen
- Doppeltippen springt 10 Sekunden vor oder zurück
- Marken, A–B-Schleife, Untertitel und Bild-in-Bild
- Bilder sichern oder einen Ausschnitt herausschneiden, in Originalauflösung

**Ordnen**

- verschachtelte Ordner, Favoriten, Suche und Sortierung
- umbenennen, verschieben und löschen, auch mehrere auf einmal
- Dateien, ganze Ordner und ZIP-Archive importieren und exportieren

## So funktioniert sie

```
iPhone (Web-App)  ⇄  dein PC oder Mac (Helfer mit yt-dlp)  ⇄  Videoseite
```

Ein Browser darf allein keine Videos von fremden Seiten laden. Deshalb holt ein kleiner Helfer auf deinem Computer das Video und gibt es ans iPhone weiter. Zum Laden muss der Computer an sein, zum Ansehen nicht: Fertige Videos liegen auf dem iPhone.

## Loslegen

1. Oben auf **Code → Download ZIP** tippen und das Archiv entpacken.
2. Den Helfer starten:
   - **Windows:** `start-windows.bat` doppelklicken
   - **Mac:** `start-mac.command` doppelklicken
3. Den angezeigten QR-Code mit dem iPhone scannen und den sechsstelligen Zugangscode eingeben.

Installieren musst du nichts. Beim ersten Start lädt der Helfer Python, yt-dlp und FFmpeg in den Unterordner `werkzeug`. Am System ändert sich nichts: Ordner löschen, und alles ist wieder weg.

Meldet der Mac fehlende Rechte, im Terminal in den Ordner wechseln und einmal `chmod +x *.command` ausführen.

### Chrome-Erweiterung (PC und Mac)

1. In Chrome `chrome://extensions` öffnen und oben rechts den **Entwicklermodus** einschalten.
2. Auf **Entpackte Erweiterung laden** klicken und den Ordner `chrome-erweiterung` auswählen.
3. Das Symbol anklicken und den Zugangscode eingeben.

Die Erweiterung zeigt gefundene Videos an und blendet bekannte Werbedienste aus. Mit einem Klick geht das Video an den Helfer und kommt von dort aufs iPhone.

### Offline und unterwegs

Im WLAN läuft die App sofort. Damit sie sich auch offline öffnet und unterwegs funktioniert, braucht das iPhone eine https-Adresse. Die richtest du mit dem kostenlosen [Tailscale](https://tailscale.com/download) und dem Skript `unterwegs-windows.bat` oder `unterwegs-mac.command` ein. Die Schritte stehen in der [LIESMICH.md](LIESMICH.md).

GitHub Pages reicht nur für den Player mit importierten Videos, denn der Helfer läuft dort nicht.

## Bedienung im Player

Läuft das Video, steuern Gesten die Zeit. Steht es, steuern sie einzelne Bilder.

| Geste | Video läuft | Pause |
|---|---|---|
| Rand doppelt tippen | 10 s zurück oder vor | 10 s zurück oder vor |
| Rand einmal tippen | Bedienung ein- und ausblenden | 1 Bild zurück oder vor |
| Halten | doppeltes Tempo | Bilder laufen durch |
| Waagerecht wischen | Zeit suchen | Bilder blättern |
| Zwei Finger | Zoom | Zoom |

Alle Gesten, die Tastaturkürzel und ein Kurzbefehl fürs Teilen-Menü stehen in der [LIESMICH.md](LIESMICH.md).

## Datenschutz

- Videos, Ordner und Einstellungen liegen nur auf deinen eigenen Geräten.
- Der Helfer ist mit einem Zugangscode geschützt. Nach 10 verschiedenen falschen Codes sperrt er für 10 Minuten.
- Die Erweiterung merkt sich Funde nur, bis Chrome geschlossen wird, und schickt nur weiter, was du anklickst.
- Die App enthält keine Statistik und keine Werbung.
- Die Ordner `Videos`, `daten` und `werkzeug` gehören nicht auf GitHub. In `daten` steht dein Zugangscode.

## Grenzen

- Videos mit Kopierschutz (DRM), etwa von Netflix oder Disney+, gehen nicht.
- Seiten ändern sich oft. Klappt eine nicht mehr, den Helfer neu starten: Er holt dabei die neueste Version von yt-dlp.
- Eine Export-ZIP darf höchstens 4 GB groß sein.
- Wer das App-Symbol vom iPhone löscht, löscht auch die Videos darin.

## Rechtliches

Nur für den privaten Gebrauch. Lade nur Inhalte, die du laden darfst, und beachte die Nutzungsbedingungen der jeweiligen Seite. Manche, darunter YouTube, untersagen Downloads.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `server.py` | Helfer: sucht, lädt und wandelt um |
| `chrome-erweiterung/` | Erweiterung für Chrome und Edge |
| `app/` | Web-App in HTML, CSS und JavaScript, ohne Framework |
| `app/js/player.js` | Player, Gesten und Bildrad |
| `app/js/mp4.js` | liest die Anzeigezeit jedes Bildes aus der Datei |
| `app/js/crop.js` | Bild ausschneiden |
| `app/js/zip.js` | ZIP lesen und schreiben |
| `app/js/store.js` | Speicher auf dem Gerät |

## Verwendete Projekte

[yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org), [Deno](https://deno.com), [uv](https://github.com/astral-sh/uv) und [segno](https://github.com/heuer/segno)

---

mit ♥ gemacht von Kerem
