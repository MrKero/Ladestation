# Ladestation

Videos per Link laden, auf dem iPhone speichern und Bild für Bild ansehen.

Ladestation besteht aus zwei Teilen:

- **Die Web-App** (Ordner `app`) läuft auf dem iPhone.
- **Der Helfer** (`server.py`) läuft auf deinem PC oder Mac und holt die Videos mit [yt-dlp](https://github.com/yt-dlp/yt-dlp). Eine Web-App allein darf keine Videos von fremden Seiten laden, das verhindert der Browser.

Zum Laden muss der Computer an sein. Zum Ansehen nicht: Fertige Videos liegen auf dem iPhone.

## 1. Helfer starten

ZIP entpacken und im Ordner doppelklicken:

- **Windows:** `start-windows.bat`. Fragt die Firewall nach, „Private Netzwerke“ erlauben.
- **Mac:** `start-mac.command`. Blockiert macOS die Datei, einmal unter Systemeinstellungen → Datenschutz & Sicherheit auf „Dennoch öffnen“ tippen.

Beim ersten Start wird alles Nötige in den Unterordner `werkzeug` geladen. Du musst nichts installieren. Danach zeigt das Fenster einen QR-Code, die Adresse und einen sechsstelligen Zugangscode. Das Fenster bleibt offen.

## 2. Kurz ausprobieren (nur im WLAN)

QR-Code mit dem iPhone scannen und den Code eingeben. So kannst du laden und abspielen, aber die App öffnet sich nicht offline, und „In Fotos sichern“ geht nicht. Dafür verlangt das iPhone eine https-Adresse, siehe Schritt 3.

**Mach Schritt 3, bevor du viel sammelst.** Mit der neuen Adresse beginnt die Mediathek auf dem iPhone leer.

## 3. Richtig einrichten: offline und unterwegs

1. [Tailscale](https://tailscale.com/download) auf Computer und iPhone installieren und mit demselben Konto anmelden.
2. `unterwegs-windows.bat` oder `unterwegs-mac.command` starten. Erscheint ein Link, öffnen und HTTPS erlauben, dann das Skript noch einmal starten.
3. Den Helfer neu starten. Er zeigt jetzt eine Adresse mit `https://….ts.net`.
4. Diese Adresse in Safari öffnen: Teilen → „Zum Home-Bildschirm“.
5. Die App vom Home-Bildschirm öffnen und den Code eingeben.

Die Adresse ist nur für deine eigenen Geräte erreichbar, nicht für das offene Internet.

## Bedienung im Player

Läuft das Video, steuern Gesten die Zeit. Steht es, steuern sie einzelne Bilder.

| Geste | Video läuft | Pause |
|---|---|---|
| Links/rechts doppelt tippen | 10 s zurück/vor | 10 s zurück/vor |
| Links/rechts einmal tippen | Bedienung aus-/einblenden | 1 Bild zurück/vor |
| Halten | doppelte Geschwindigkeit | Bilder laufen, links rückwärts, rechts vorwärts |
| Waagerecht wischen | Zeit suchen | 10 Pixel = 1 Bild |
| Mitte tippen | Bedienung aus-/einblenden | ebenso |
| Mitte doppelt tippen | Zoom | Zoom |
| Zwei Finger | Zoom bis 12× | Zoom bis 12× |
| Nach unten wischen | schließen | schließen |

- **Aufklappen:** „Einzelbilder“ blendet Bildnummer und Bildrad ein, „Werkzeuge“ die Knöpfe für A–B, Marken und Ausschneiden. Beim Öffnen eines Videos sind beide zu.
- **Tempo:** Die Taste „1×“ gedrückt halten, nach oben wischen und loslassen. Zurück auf die Taste gewischt, bleibt das alte Tempo. Kurz tippen schaltet weiter.
- **Bildrad:** Ein Strich ist ein Bild. Ziehen, mit Schwung drehen oder einen Strich antippen.
- **Zeitleiste:** Beim Ziehen den Finger nach oben bewegen, dann sucht sie feiner.
- **Kamera:** sichert das aktuelle Bild in voller Auflösung.
- **Ausschneiden:** schneidet einen Teil des Bildes aus. Rahmen verschieben oder an den Ecken und Kanten ziehen, dann sichern oder kopieren. Mit den Pfeilen geht es zum nächsten Bild, der Rahmen bleibt stehen. Hast du vorher herangezoomt, ist der sichtbare Teil schon ausgewählt.
- **A–B:** wiederholt einen Abschnitt. **Marke:** merkt sich ein Bild.
- **Tastatur:** Pfeile = 1 Bild, Leertaste = Abspielen, J/L = 10 s, M = Marke, S = Bild sichern, X = Ausschneiden.

## Dateien und Ordner

- **Nur Ton:** Beim Laden kannst du statt eines Videos MP3 oder M4A wählen. MP3 läuft überall und enthält Titel und Titelbild. M4A ist meist der Originalton ohne Umwandlung.
- **Werkzeuge:** Rechts über der Liste stehen Lupe (suchen), Pfeile (sortieren), Plus (neuer Ordner, Import) und Haken (mehrere auswählen).
- **Ordner:** Über das Plus legst du einen neuen Ordner dort an, wo du gerade bist, beliebig tief verschachtelt. Über die drei Punkte kannst du Ordner und Dateien umbenennen, verschieben, exportieren und löschen. Mit dem Haken geht das für mehrere auf einmal.
- **Tab „Computer“:** zeigt alles, was die Ladestation auf den Computer geladen hat und dort noch im Ordner `Videos` liegt. Du kannst es direkt ansehen, aufs iPhone laden oder dort löschen.
- **Import:** Videos, MP3 und andere Tondateien, ganze Ordner oder eine ZIP. Alles landet im geöffneten Ordner, Unterordner bleiben erhalten.
- **Export:** einzelne Dateien oder eine ZIP mit allen Ordnern, höchstens 4 GB pro ZIP. Die ZIP merkt sich auch Marken und Favoriten. „Alles exportieren“ in den Einstellungen ist deine Sicherung.

- **MP3 aus einem Video:** über die drei Punkte, „MP3 daraus machen“. Die Umwandlung läuft auf dem Computer. Liegt das Video nur auf dem iPhone, wird es dafür hingeschickt.

## Livestreams aufnehmen

Link eines laufenden Streams einfügen, Höchstdauer wählen, „Aufnahme starten“. Die Aufnahme läuft auf dem Computer weiter, auch wenn das iPhone aus ist. „Aufnahme beenden“ behält alles bis dahin, das Kreuz verwirft es. Der Computer darf dabei nicht einschlafen. Aufgenommen wird ab dem Start, nicht rückwirkend.

## Chrome-Erweiterung

Sie erkennt Videos, während die Seite sie abspielt. Das hilft bei Seiten, die über den Link nicht klappen.

1. `chrome://extensions` öffnen, oben rechts „Entwicklermodus“ einschalten.
2. „Entpackte Erweiterung laden“ anklicken und den Ordner `chrome-erweiterung` auswählen. Den Ordner danach nicht verschieben.
3. Über das Puzzle-Symbol anheften, anklicken und den Zugangscode eingeben. Läuft der Helfer auf einem anderen Computer, dort die angezeigte Adresse eintragen.

- **Video dieser Seite laden** ist meist die beste Wahl, auch für YouTube.
- **Auf der Seite gefunden** zeigt, was der Browser gerade lädt. Ist nichts dabei, das Video kurz starten.
- Der Strich neben einem Fund blendet dessen Domain künftig aus. In den Einstellungen der Erweiterung lässt sich das zurücknehmen.
- Rechtsklick auf einen Link schickt ihn direkt an die Ladestation.
- Anmeldedaten überträgt die Erweiterung nicht. Videos, die nur mit Konto laufen, klappen deshalb oft nicht.

## Direkt aus dem Teilen-Menü laden

In der App „Kurzbefehle“ einen neuen Kurzbefehl anlegen:

1. In den Details „Im Share-Sheet anzeigen“ einschalten, Eingabe: URLs.
2. Aktion „Inhalte von URL abrufen“ hinzufügen, URL: `DEINE-ADRESSE/api/jobs`
3. Methode `POST`, Header `X-Code` mit deinem Zugangscode.
4. Anfragetext JSON: Text `url` = Kurzbefehleingabe, Zahl `res` = 1080. Für MP3 zusätzlich Text `kind` = audio und Text `audio` = mp3.

Das Video lädt dann auf dem Computer und kommt aufs iPhone, sobald du die Ladestation öffnest.

## Gut zu wissen

- Die App hieß früher Bildfang. Intern steht der alte Name noch an einigen Stellen, damit vorhandene Videos, Einstellungen und Sicherungen weiter funktionieren.
- Videos mit Kopierschutz (Netflix, Disney+, Prime Video und ähnliche) gehen nicht.
- YouTube ändert seine Sperren besonders oft. Verlangt es eine Anmeldung, später noch einmal versuchen.
- Seiten ändern sich oft. Geht eine plötzlich nicht mehr, den Helfer neu starten: Er holt dabei die neueste yt-dlp-Version.
- Löschst du das App-Symbol vom iPhone, sind auch die Videos darin weg. Wichtiges in Fotos oder Dateien sichern.
- Auf dem Computer liegen die Videos im Ordner `Videos`.
- Neuer Zugangscode: `daten/zugang.json` löschen und neu starten.
- Lade nur, was du laden darfst. Manche Seiten verbieten Downloads in ihren Nutzungsbedingungen.

## Auf GitHub

Der Ordner kann so hochgeladen werden, `.gitignore` hält Videos, Code und Werkzeuge heraus. GitHub Pages reicht nur für den Player mit importierten Videos, der Helfer läuft dort nicht.

Verwendet: yt-dlp, FFmpeg, uv, Deno, segno. Die Bild-für-Bild-Technik ist eigener Code.

mit ♥ gemacht von Kerem
