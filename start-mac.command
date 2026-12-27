#!/bin/bash
# Ladestation starten (Mac und Linux). Beim ersten Mal wird alles Nötige in den Ordner "werkzeug" geladen.
cd "$(dirname "$0")" || exit 1
export UV_CACHE_DIR="$PWD/werkzeug/cache" UV_PYTHON_INSTALL_DIR="$PWD/werkzeug/python"
UV="$PWD/werkzeug/uv"
if [ ! -x "$UV" ]; then
  echo "Erster Start: Werkzeuge werden geladen, das dauert ein bis zwei Minuten ..."
  curl -LsSf https://astral.sh/uv/install.sh | env UV_UNMANAGED_INSTALL="$PWD/werkzeug" sh || { read -r -p "Laden fehlgeschlagen. Internet prüfen, dann Enter."; exit 1; }
fi
# Bei jedem Start yt-dlp aktualisieren; ohne Internet mit der vorhandenen Version starten
"$UV" sync --upgrade --script server.py -q 2>/dev/null
if command -v caffeinate >/dev/null; then
  caffeinate -i "$UV" run --script server.py "$@"
else
  "$UV" run --script server.py "$@"
fi
read -r -p "Beendet. Enter schließt das Fenster."
