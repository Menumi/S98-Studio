# Сборка / Build from source

Windows x64 · CPython 3.13 x64 · Node.js 24 + npm · Microsoft Edge WebView2 Runtime. Внешний драйвер и подключённая клавиатура для сборки не нужны. / No vendor files or connected hardware are needed to build.

Из корня проекта в **cmd.exe** / From the repository root in **cmd.exe**:

```bat
py -3.13 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci --ignore-scripts
npm run build
.venv\Scripts\python.exe -m pytest -q
npm test
npm run smoke
node duos-check.cjs
build.cmd
```

`npm run smoke` opens installed Microsoft Edge in headless mode, checks a clean profile, walks the tabs and verifies that the browser cannot write to USB. `build.cmd` regenerates `studio.html`, builds the Windows application with PyInstaller and checks the icon resources. It replaces the output at `dist\S98 Studio`. Do not keep user files there.

Запуск / Run: `dist\S98 Studio\S98 Studio.exe`. Keep the entire `_internal` directory next to it. The standalone HTML is for preview only. Building uses `keys.json` for the physical layout, not a local driver database or a saved key profile.

## Проверки WebView2 / Native checks

```bat
.venv\Scripts\python.exe check_confirm_native.py
.venv\Scripts\python.exe media_fixtures.py
.venv\Scripts\python.exe check_media_native.py
```

These checks use temporary profiles and simulated USB and 2.4 GHz transfers. `node duos-check.cjs` checks the 12 two-colour presets on the 96-key layout, gallery navigation, undo and redo. Passing the simulated HID tests does not establish hardware support. Only `media_fixtures.py` needs FFmpeg with libx264 on PATH, to generate a synthetic video. FFmpeg is not needed by users. `"dist\S98 Studio\S98 Studio.exe" --check` starts the packaged UI with writes blocked and creates `S98 Studio.check.json` next to the executable. Do not include the report in a release.

## Устройство / Device guard

`protocol.py` checks revision 0104, descriptors and both HID interfaces. `keymap.py` and `protocol.py` prepare reports. `transport.py` handles exclusive access and USB acknowledgements. `radio.py` validates the revision 0123 receiver and uses a separate HID protocol. A receiver cannot identify the paired keyboard. Wireless writes require fresh consent even when USB prompts are disabled. `app.py` provides the WebView2 bridge. Never relax the device filter to try another keyboard. Reproduce changes with mocks before testing on hardware.

The local library is separate from application files. A clean checkout must never contain a profile, database, USB permission, backup, source media or a device dump. For releases, package only `S98 Studio.exe` and its runtime folder from a clean build. Keep `LICENSE` and `THIRD_PARTY_NOTICES.txt` in `_internal`. Recheck the extracted archive and provide a SHA-256 digest.
