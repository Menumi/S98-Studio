@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" exit /b 1
node build.cjs || exit /b 1
"%PY%" -m PyInstaller --noconfirm --onedir --windowed --noupx --log-level WARN --name "S98 Studio" --icon "brand/S98.ico" --add-data "brand/S98.ico;brand" --add-data "studio.html;." --add-data "keys.json;." --add-data "LICENSE;." --add-data "THIRD_PARTY_NOTICES.txt;." --exclude-module PySide6 --exclude-module pytest --exclude-module PIL --exclude-module tkinter app.py || exit /b 1
"%PY%" check_brand.py "dist\S98 Studio\S98 Studio.exe" || exit /b 1
