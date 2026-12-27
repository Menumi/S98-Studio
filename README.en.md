# S98 Studio

[Download for Windows x64](https://github.com/Menumi/S98-Studio/releases/latest/download/S98-Studio-Windows-x64.zip) · [Release notes](https://github.com/Menumi/S98-Studio/releases/latest) · [Русский](README.md)

An unofficial desktop alternative to S98 Driver for the **JINGSU S98 revision 0104**, via USB or the **2.4 GHz receiver revision 0123**. The app interface is in Russian. The Windows build runs locally without the vendor utility, Python, Node.js or an external video converter.

<sub>Built with help from <strong>Astra 6.3</strong>. The cost? Two five-hour usage quotas.</sub>

![S98 Studio RGB editor with the Sunset preset](docs/colors.png)

## Quick start

1. Save a separate copy of any existing key assignments and original media before switching. Close S98 Driver, including its tray process. No uninstall is required.
2. Extract **S98-Studio-Windows-x64.zip**, keeping `S98 Studio.exe` next to `_internal`. You need [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download). Tested on Windows 10 x64.
3. Use a USB data cable in wired mode, or disconnect the cable and select 2.4 GHz mode with the receiver plugged in. Start the EXE and look for **S98 · USB** or **Приёмник · 2,4 ГГц**. Bluetooth and other keyboard revisions are not supported.
4. Open **Градиенты** and select a preset. Editing and loading profiles do not write to the keyboard. Click **Записать подсветку на S98** to apply lighting, then **Записать** to confirm or **Отмена** to cancel. Keep the cable or receiver connected until completion.

> [!WARNING]
> This is not a hardware backup tool. A write replaces the entire selected key layer (even if empty), the whole color table or the only animation slot. Current key mappings and display content cannot be read back. Applying several profile components is sequential, not atomic. Keep confirmations enabled until familiar with the controls.

## Interface guide

| Tab | What it does |
| --- | --- |
| Обзор | Interactive keyboard, local profiles, selective writes. Ctrl+S saves the local draft. |
| Градиенты | Static RGB for 96 keys, layered gradients, masks, painting, presets, two photo modes: extract a palette or sample colors by key position. |
| Клавиши | Independent base and Fn layers, shortcuts, media and mouse controls, JSON import/export. No macro sequences. |
| Экран и GIF | Drop an image, GIF or video. Try H.264 MP4, select a range and click **В редактор**. Crop, reorder, change timing or add animated text. Use **Экспорт GIF** to save a file or **Загрузить на экран** to replace the display content. |
| Эффекты | Built-in lighting modes and brightness. |
| Тестер | Key counts, simultaneous presses and fast repeats. Only events delivered to the active tester by Windows are visible. |

![240 × 135 display editor in light mode](docs/display.png)

## New in [v1.1.0](https://github.com/Menumi/S98-Studio/releases/tag/v1.1.0)

Find 12 new two-colour gradients under **Градиенты → Дуэты**.

**2.4 GHz mode (beta)** was tested on one JINGSU S98 with a `2.4G Dongle` receiver (revision `0123`): battery checks, lighting effects, per-key colours, base and Fn layers, and display uploads. The receiver does not identify the paired keyboard. Each wireless write requires separate consent. Save your original files first. Missing acknowledgements stop the transfer without retry and can leave a partial write; use a USB cable to restore your saved data. Radio writes require 10% charge or more (30% for display uploads). Prefer USB for animations.

The display accepts up to 80 output frames at 240 × 135. Codec support depends on WebView2. The screenshots show preview mode; writing to the keyboard requires the desktop EXE. The history lists successful Studio uploads. An optional read-only import can open local frames left by S98 Driver. Profiles and history live in `%LOCALAPPDATA%\S98 Studio` and are not part of the download.

**Not detected?** For wireless mode, wake the keyboard and click **Проверить заряд**. For USB, check for `VID_05AC`, `PID_024F` and `REV_0104` in Device Manager. Studio also requires the product string `S98 Gaming Keyboard` and two matching HID collections. Connect only one keyboard. Do not bypass these checks. [Report an issue](https://github.com/Menumi/S98-Studio/issues/new/choose) with your revision, OS and steps, not private backups, serial numbers or media.

[Build from source](docs/BUILD.md) · [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt). Independent project, not affiliated with JINGSU. Protocol research reference: [Sonix Keyboard Studio](https://github.com/donglover69/sonix-keyboard-studio).
