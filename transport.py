"""One exclusive, explicit operation at a time; no arbitrary USB API in the GUI."""

import ctypes
import re
import threading
import time
from contextlib import ExitStack, contextmanager

import hid

import keymap
from protocol import LEDS, _light, lcd_plan, rgb_plan, select_usb


def connected():
    return select_usb(hid.enumerate(0x05AC, 0x024F))


def effect_data(mode, brightness, speed=3, color="#ff8000", rainbow=False, direction=0):
    if (
        any(type(x) != int for x in (mode, brightness, speed, direction))
        or not 0 <= mode <= 19
        or not 0 <= brightness <= 5
        or not 1 <= speed <= 5
        or direction not in (0, 1)
        or type(rainbow) != bool
        or not isinstance(color, str)
        or not re.fullmatch("#[a-fA-F0-9]{6}", color)
    ):
        raise ValueError("Недопустимый режим подсветки")
    mode_data = bytearray(64)
    mode_data[0] = mode
    mode_data[1:4] = bytes.fromhex(color[1:])
    mode_data[8:12] = bytes((rainbow, brightness, speed, direction))
    mode_data[14:16] = b"\xaa\x55"
    return bytes(mode_data[:16])


def effect_plan(*args, **kwargs):
    return _light(effect_data(*args, **kwargs).ljust(64, b"\0"))


@contextmanager
def exclusive():
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateMutexW.restype = ctypes.c_void_p
    h = ctypes.c_void_p(k.CreateMutexW(None, False, "Local\\JingsuS98StudioWrite"))
    if not h or ctypes.get_last_error() == 183:
        if h:
            k.CloseHandle(h)
        raise OSError("Другая копия программы уже работает с клавиатурой.")
    try:
        yield
    finally:
        k.CloseHandle(h)


def execute(command, screen, plan, progress):
    for i, (kind, report, ack) in enumerate(plan, 1):
        if kind == "feature":
            time.sleep(0.035)
            if command.send_feature_report(report) != 65:
                raise OSError(f"Ошибка USB на шаге {i}")
            if ack:
                time.sleep(0.035)
                answer = bytes(command.get_feature_report(0, 65))
                if len(answer) != 65 or answer[1:3] != report[1:3] or answer[4] != 1:
                    raise OSError(
                        f"Нет подтверждения S98 на шаге {i}: {answer[:6].hex()}"
                    )
        elif kind == "page":
            if screen.write(report) != 4097 or not screen.read(65, 1500):
                raise OSError(f"Нет ответа после блока {i - 2}. Проверьте USB.")
        else:
            raise ValueError("Неизвестный канал")
        progress(i, len(plan))


def transfer(plan, progress):
    with exclusive(), ExitStack() as stack:
        a, b = connected()

        def device(path):
            dev = hid.device()
            dev.open_path(path)
            stack.callback(dev.close)
            if dev.get_product_string() != "S98 Gaming Keyboard":
                raise OSError("Устройство изменилось")
            return dev

        command = device(a)
        screen = device(b) if any(k == "page" for k, _, _ in plan) else None
        execute(command, screen, plan, progress)


class Service:
    def __init__(self, confirm):
        self._confirm = confirm
        self._lock = threading.Lock()
        self._status = (0, 0)

    def busy(self):
        return self._lock.locked()

    def _progress(self, n, total):
        self._status = (n, total)

    def status(self):
        try:
            ok = bool(connected()) if not self.busy() else True
        except (ValueError, OSError):
            ok = False
        return dict(usb=ok, progress=self._status, busy=self.busy())

    def last_layers(self):
        return keymap.last_layers()

    def apply(self, action, payload):
        if not self._lock.acquire(False):
            return dict(state="error", message="Передача уже идёт")
        self._status = (0, 0)
        try:
            if action == "rgb":
                plan = rgb_plan(payload)
                title = "Записать подсветку?"
                msg = f"Новая схема заменит цвета всех клавиш на S98 ({len(LEDS)})."
            elif action == "gif":
                plan = lcd_plan(payload)
                title = "Заменить анимацию на экране?"
                msg = f"Кадров: {len(payload)}. Предыдущая анимация будет удалена. Считать её обратно с S98 нельзя."
            elif (
                action == "keys"
                and isinstance(payload, dict)
                and set(payload) == {"layer", "map"}
            ):
                layer = payload["layer"]
                values = payload["map"]
                plan = keymap.layer_plan(layer, values)
                name = "Fn" if layer == "fn" else "Основной"
                msg = (
                    f"Слой «{name}» заменится целиком. Назначений: {len(values)}. "
                    f"Отключено клавиш: {list(values.values()).count('off')}.\n\n"
                    "Остальные клавиши слоя вернутся к заводским действиям. "
                    "Другой слой не изменится."
                )
                title = f"Записать слой «{name}»?"
            elif action == "effect" and isinstance(payload, dict):
                plan = effect_plan(**payload)
                title = (
                    "Включить эффект?" if payload["mode"] else "Выключить подсветку?"
                )
                msg = (
                    "Выбранный эффект заменит текущий режим подсветки S98."
                    if payload["mode"]
                    else "Подсветка клавиш S98 погаснет."
                )
            else:
                raise ValueError("Неизвестное действие")
            if not self._confirm(title, msg):
                return dict(state="cancel")
            self._status = (0, len(plan))
            transfer(plan, self._progress)
            if action == "keys":
                try:
                    keymap.remember(payload["layer"], payload["map"])
                except OSError:
                    return dict(
                        state="ok",
                        message="Передано, но локальная копия не сохранена. Экспортируйте профиль.",
                    )
            return dict(state="ok", message="Передача завершена. Проверьте клавиатуру.")
        except Exception as e:
            return dict(state="error", message=str(e) or "Ошибка передачи")
        finally:
            self._lock.release()
