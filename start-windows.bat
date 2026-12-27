@echo off
rem Ladestation starten. Beim ersten Mal wird alles Noetige in den Ordner "werkzeug" geladen.
chcp 65001 >nul
title Ladestation
cd /d "%~dp0"
set "UV_CACHE_DIR=%CD%\werkzeug\cache"
set "UV_PYTHON_INSTALL_DIR=%CD%\werkzeug\python"
set "UV_UNMANAGED_INSTALL=%CD%\werkzeug"
if not exist "werkzeug\uv.exe" (
  echo Erster Start: Werkzeuge werden geladen, das dauert ein bis zwei Minuten ...
  powershell -NoProfile -ExecutionPolicy ByPass -Command "irm https://astral.sh/uv/install.ps1 | iex"
)
if not exist "werkzeug\uv.exe" (
  echo Laden fehlgeschlagen. Bitte Internet pruefen und noch einmal starten.
  pause
  exit /b 1
)
"werkzeug\uv.exe" sync --upgrade --script server.py -q 2>nul
"werkzeug\uv.exe" run --script server.py %*
pause
