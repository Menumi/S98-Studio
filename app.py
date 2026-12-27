import base64
import json
import os
import sys
from pathlib import Path
from queue import Empty, Queue

import webview

import keymap
import radio
from keymap import validate_profile
from legacy import Legacy
from studio_library import Library, record
from transport import Service, effect_data, exclusive, rgb_plan
from workspace import Workspace, note_light


def export_bytes(ext, raw):
    if ext not in ("gif", "json") or not isinstance(raw, str) or len(raw) > 20_000_000:
        raise ValueError("Недопустимый формат")
    data = base64.b64decode(raw, validate=True)
    if ext == "json":
        value = json.loads(data)
        if isinstance(value, dict) and "format" in value:
            validate_profile(value)
        else:
            rgb_plan(value)
    elif (
        not data.startswith((b"GIF89a", b"GIF87a")) or data[6:10] != b"\xf0\x00\x87\x00"
    ):
        raise ValueError("Неверные данные GIF")
    return data


def ask_window(window, title, message, wireless=False):
    # Service.apply runs on a pywebview worker. Leave the UI thread free.
    reply = Queue()
    window.evaluate_js(
        f"window.askUSB({json.dumps(title)}, {json.dumps(message)}, {json.dumps(wireless)})",
        callback=reply.put,
    )
    try:
        return reply.get(timeout=300)
    except Empty:
        window.evaluate_js('document.querySelector("#usb-no").click()')
        return "cancel"


def _audio(command):
    import ctypes
    from ctypes import wintypes

    user = ctypes.windll.user32
    user.GetShellWindow.restype = wintypes.HWND
    hwnd = user.GetShellWindow()
    user.PostMessageW.argtypes = [
        wintypes.HWND,
        wintypes.UINT,
        wintypes.WPARAM,
        wintypes.LPARAM,
    ]
    return bool(hwnd and user.PostMessageW(hwnd, 0x0319, hwnd, command << 16))


class Api(Service, Library, Workspace, Legacy):
    def audio(self, kind):
        if self._smoke:
            return False
        codes = {"mute": 8, "up": 10, "down": 9}
        if kind not in codes:
            raise ValueError("Неизвестная команда громкости")
        return _audio(codes[kind])

    def apply(self, action, payload):
        if action != "gif":
            result = super().apply(action, payload)
            if action in ("rgb", "effect") and result["state"] == "ok":
                try:
                    note_light(action, payload)
                except Exception:
                    result["message"] = "Передано, но не удалось обновить обзор."
            return result
        name = "Экран S98"
        if isinstance(payload, dict):
            name = str(payload.get("name") or name)[:150]
            payload = payload.get("frames")
        result = super().apply(action, payload)
        if result["state"] == "ok":
            try:
                record(name, payload)
            except Exception:
                result["message"] = (
                    "Передано на экран, но не удалось сохранить копию в истории."
                )
        return result

    def __init__(self, ask, *, smoke=False, ask_radio=None):
        self._ask = ask
        self._ask_radio = ask_radio or ask
        self._smoke = smoke
        self._choice = Path(
            os.environ["LOCALAPPDATA"], "S98 Studio", "usb-confirmation.txt"
        )
        super().__init__(self._authorize)

    def _always(self):
        try:
            return self._choice.read_bytes() == b"S98-0104:always"
        except OSError:
            return False

    def status(self):
        state = super().status()
        try:
            receiver = not state["usb"] and bool(radio.receiver())
        except OSError:
            receiver = False
        return dict(state, radio=receiver, always=self._always())

    def radio_charge(self):
        if self._smoke or not self._lock.acquire(False):
            return dict(state="cancel")
        try:
            self._status = (0, 0)
            with exclusive(), radio.opened(radio.receiver()) as dev:
                return dict(state="ok", charge=radio.charge(dev))
        except Exception as err:
            return dict(state="error", message=str(err))
        finally:
            self._lock.release()

    def radio_apply(self, action, payload):
        if self._smoke or not self._lock.acquire(False):
            return dict(state="cancel")
        try:
            self._status = (0, 0)
            if action == "rgb":
                packets = radio.rgb_packets(payload)
                title = "Записать градиент по радио?"
                details = "Будут заменены цвета всех 96 клавиш."
            elif (
                action == "keys"
                and isinstance(payload, dict)
                and set(payload) == {"layer", "map"}
            ):
                layer, mapping = payload["layer"], payload["map"]
                packets = radio.key_packets(layer, mapping)
                name = "Основной" if layer == "base" else "Fn"
                title = f"Записать слой «{name}» по радио?"
                details = (
                    f"Весь слой будет заменён. Назначений: {len(mapping)}, отключено: {list(mapping.values()).count('off')}. "
                    "Остальные назначения будут сброшены."
                    if mapping
                    else "Пустой слой: сброс всех его назначений."
                )
                details += " Другой слой не изменится. Перед записью сохраните текущую раскладку отдельным файлом."
            elif action == "gif" and isinstance(payload, dict):
                frames = payload.get("frames")
                clip_name = str(payload.get("name") or "Экран S98")[:150]
                packets = radio.lcd_packets(frames)
                title = "Заменить анимацию по радио?"
                details = (
                    f"Кадров: {len(frames)}. Блоков: {len(packets) - 1}. Предыдущая анимация будет удалена, считать её обратно нельзя.\n\n"
                    "Передача может занять около минуты на кадр и дольше. Не отключайте приёмник и не переводите ПК в сон. Для длинных роликов используйте USB. Требуется заряд от 30 %."
                )
            else:
                raise ValueError("Неподдерживаемая операция.")
            path = radio.receiver()
            if not path:
                raise OSError("Не найден единственный совместимый приёмник S98.")
            message = (
                "Экспериментальный режим. Убедитесь, что к приёмнику подключена именно JINGSU S98 ревизии 0104.\n\n"
                + details
            )
            if self._ask_radio(title, message) != "once":
                return dict(state="cancel")
            with exclusive(), radio.opened(path) as dev:
                level = radio.charge(dev)
                if level < (30 if action == "gif" else 10):
                    raise OSError("Недостаточно заряда. Подключите S98 кабелем.")
                radio.transfer(dev, packets, self._progress)
            message = "Приёмник подтвердил все блоки. Проверьте клавиатуру."
            try:
                if action == "keys":
                    keymap.remember(layer, mapping)
                elif action == "gif":
                    record(clip_name, frames)
                else:
                    note_light(action, payload)
            except Exception:
                message = "Передача подтверждена, но локальная копия не сохранена."
            return dict(state="ok", charge=level, message=message)
        except Exception as err:
            return dict(state="error", message=str(err))
        finally:
            self._lock.release()

    def radio_effect(self, payload):
        if self._smoke or not self._lock.acquire(False):
            return dict(state="cancel")
        try:
            self._status = (0, 0)
            data = effect_data(**payload)
            path = radio.receiver()
            if not path:
                raise OSError("Не найден единственный совместимый приёмник S98.")
            title = "Включить эффект?" if data[0] else "Выключить подсветку?"
            msg = (
                "Убедитесь, что к приёмнику подключена именно JINGSU S98. "
                "Модель клавиатуры не определяется по радио. Изменится только режим подсветки."
            )
            if self._ask_radio(title, msg) != "once":
                return dict(state="cancel")
            with exclusive(), radio.opened(path) as dev:
                level = radio.charge(dev)
                if level < 10:
                    raise OSError("Заряд ниже 10 %. Подключите S98 кабелем.")
                radio.set_effect(dev, data)
            message = "Приёмник подтвердил команду подсветки."
            try:
                note_light("effect", payload)
            except Exception:
                message = "Команда подтверждена, но не удалось обновить обзор."
            return dict(state="ok", charge=level, message=message)
        except Exception as err:
            return dict(state="error", message=str(err))
        finally:
            self._lock.release()

    def reset_confirmation(self):
        self._choice.unlink(missing_ok=True)
        return not self._always()

    def _authorize(self, title, message):
        if self._smoke:
            return False
        if self._always():
            return True
        choice = self._ask(title, message)
        if choice == "always":
            try:
                self._choice.parent.mkdir(parents=True, exist_ok=True)
                self._choice.write_bytes(b"S98-0104:always")
            except OSError as err:
                raise OSError(
                    "Не удалось запомнить разрешение. Запись отменена."
                ) from err
            return True
        return choice == "once"

    def backup_studio(self):
        import sqlite3
        import tempfile
        import zipfile
        from contextlib import closing

        from studio_library import database

        if self._smoke or self.busy():
            return False
        result = webview.windows[0].create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename="S98-Studio.zip",
            file_types=("ZIP (*.zip)",),
        )
        if not result:
            return False
        path = Path(result if isinstance(result, str) else result[0])
        if path.suffix.lower() != ".zip":
            raise ValueError("Нужно расширение .zip")
        with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
            copy = Path(tmp) / "studio.sqlite3"
            archive = Path(tmp) / "backup.zip"
            with database() as source, closing(sqlite3.connect(copy)) as target:
                source.backup(target)
                target.execute("VACUUM")
            with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
                z.write(copy, copy.name)
                for name, layer in self.last_layers().items():
                    z.writestr(f"Keys/{name}.json", json.dumps(layer))
                z.writestr(
                    "README.txt",
                    r"Закройте S98 Studio. Сначала сохраните прежнюю папку %LOCALAPPDATA%\S98 Studio. Скопируйте studio.sqlite3 и папку Keys из архива в эту папку с заменой. Файл разрешений USB не меняйте. Запуск программы ничего не отправит на клавиатуру.",
                )
            with zipfile.ZipFile(archive) as z:
                if z.testzip():
                    raise OSError("Не удалось проверить архив")
            archive.replace(path)
        return True

    def save(self, ext, raw):
        data = export_bytes(ext, raw)
        result = webview.windows[0].create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename=(
                "S98-Keys."
                if ext == "json" and "format" in json.loads(data)
                else "S98."
            )
            + ext,
            file_types=(f"{ext.upper()} (*.{ext})",),
        )
        if not result:
            return False
        path = Path(result if isinstance(result, str) else result[0])
        if path.suffix.lower() != "." + ext:
            raise ValueError("Не меняйте расширение файла")
        path.write_bytes(data)
        return True


def shared_runtime(microsoft: Path) -> Path | None:
    # WebView2 can fail with 0x8007139F via EdgeWebView even when the
    # same installed runtime starts normally through its EdgeCore hard links.
    base = microsoft / "EdgeWebView" / "Application"
    try:
        versions = [
            path
            for path in base.iterdir()
            if path.name.count(".") == 3
            and all(s.isdecimal() for s in path.name.split("."))
            and path.is_dir()
        ]
        if not versions:
            return None
        current = max(versions, key=lambda p: tuple(map(int, p.name.split("."))))
        core = microsoft / "EdgeCore" / current.name
        files = ("msedgewebview2.exe", "msedge.dll", "msedge_elf.dll")
        if all((current / f).samefile(core / f) for f in files):
            return core
    except OSError:
        pass  # Missing or updating: retain standard WebView2 discovery.
    return None


def start_webview(**options):
    root = os.environ.get("ProgramFiles(x86)")
    if root and not os.environ.get("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER"):
        runtime = shared_runtime(Path(root) / "Microsoft")
        if runtime:
            webview.settings["WEBVIEW2_RUNTIME_PATH"] = str(runtime)
    webview.start(gui="edgechromium", private_mode=True, **options)


def main():
    smoke = "--check" in sys.argv
    api = Api(
        lambda title, msg: ask_window(w, title, msg),
        smoke=smoke,
        ask_radio=lambda title, msg: ask_window(w, title, msg, True),
    )
    html = Path(__file__).with_name("studio.html").read_text("utf8")
    html = html.replace('<html lang="ru">', '<html lang="ru" data-native>')
    if "--keys" in sys.argv:
        html = html.replace(
            "</body>",
            "<script>document.querySelector('[data-page=remap]').click()</script></body>",
        )
    w = webview.create_window(
        "S98 Studio",
        html=html,
        js_api=api,
        width=1220,
        height=860,
        min_size=(860, 640),
        background_color="#101214",
    )
    w.events.closing += lambda: not api.busy()
    if smoke:

        def check():
            import time

            time.sleep(1)
            status = w.evaluate_js(
                'JSON.stringify({name:document.title,logo:document.querySelector(".brand img")?.naturalWidth,keys:document.querySelectorAll(".rgb-key").length,remap:document.querySelectorAll(".km-key").length,fn:document.querySelector("#km-fn")?.textContent,canvas:!!document.querySelector(".gif-canvas"),device:document.getElementById("device")?.innerText,bridge:!!window.pywebview?.api?.last_layers,library:!!window.pywebview?.api?.gallery&&!!window.pywebview?.api?.save_preset,theme:document.documentElement.dataset.theme,cases:document.querySelectorAll(".s98-case").length,video:typeof window.convertVideo==="function",overview:document.querySelectorAll(".ov-key").length,workspace:document.querySelector("#overview")?.dataset.ready})'
            )
            Path(sys.executable).with_suffix(".check.json").write_text(
                status, encoding="utf-8"
            ) if getattr(sys, "frozen", False) else print(status, flush=True)
            w.destroy()

        w.events.loaded += check
    start_webview(icon=str(Path(__file__).parent / "brand" / "S98.ico"))


if __name__ == "__main__":
    main()
