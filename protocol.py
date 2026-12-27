"""JINGSU S98 USB rev 0104. Pure detection and encoding; no I/O."""


def select_usb(devices):
    found = []
    for i, page, usage in [(3, 0xFF13, 1), (2, 0xFF68, 97)]:
        paths = [
            d["path"]
            for d in devices
            if (
                d["vendor_id"],
                d["product_id"],
                d["release_number"],
                d["product_string"],
                d["interface_number"],
                d["usage_page"],
                d["usage"],
            )
            == (0x05AC, 0x024F, 0x0104, "S98 Gaming Keyboard", i, page, usage)
        ]
        if len(paths) != 1:
            raise ValueError("Подключите одну S98 ревизии 0104 по USB.")
        found.append(paths[0])
    return tuple(found)


import json
import re
from pathlib import Path

LEDS = frozenset(
    k["id"] for k in json.loads(Path(__file__).with_name("keys.json").read_text("utf8"))
)


def _cmd(code, n=0, slot=0):
    report = bytes([0, 4, code, slot]) + bytes(5) + n.to_bytes(2, "little") + bytes(54)
    return "feature", report, code != 0xF0


def _data(block):
    if len(block) != 64:
        raise ValueError("Неверная длина данных")
    return "feature", b"\0" + bytes(block), False


def _light(mode):
    return [_cmd(0x18), _cmd(0x13, 1), _data(mode), _cmd(2), _cmd(0xF0)]


def rgb_table(colors):
    if not isinstance(colors, dict) or set(colors) != set(map(str, LEDS)):
        raise ValueError("Неполная схема S98")
    table = bytearray(576)
    for i in LEDS:
        color = colors[str(i)]
        if not isinstance(color, str) or not re.fullmatch("#[0-9a-fA-F]{6}", color):
            raise ValueError("Неверный цвет")
        table[i * 4 : i * 4 + 4] = bytes([i]) + bytes.fromhex(color[1:])
    table[-2:] = b"\xaa\x55"
    return bytes(table)


def rgb_plan(colors):
    table = rgb_table(colors)
    mode = bytearray(64)
    mode[0], mode[9], mode[14:16] = 0x80, 5, b"\xaa\x55"
    return (
        _light(mode)
        + [_cmd(0x18), _cmd(0x23, 9)]
        + [_data(table[i : i + 64]) for i in range(0, 576, 64)]
        + [_cmd(2), ("feature", _cmd(0xF0)[1], True)]
    )


def lcd_image(frames):
    import base64

    if not isinstance(frames, list) or not 1 <= len(frames) <= 80:
        raise ValueError("Нужно от 1 до 80 кадров")
    image = bytearray(b"\xff" * 256)
    image[0] = len(frames)
    for i, frame in enumerate(frames):
        if not isinstance(frame, dict):
            raise ValueError("Неверные данные GIF")
        ms = frame.get("ms")
        raw = frame.get("rgb")
        if type(ms) != int or not 2 <= ms <= 510 or ms % 2:
            raise ValueError("Недопустимая задержка кадра")
        if not isinstance(raw, str) or len(raw) != 129600:
            raise ValueError("Неверный размер кадра")
        pixels = base64.b64decode(raw, validate=True)
        if len(pixels) != 97200:
            raise ValueError("Неверный формат RGB")
        image[i + 1] = ms // 2
        for r, g, b in zip(pixels[::3], pixels[1::3], pixels[2::3]):
            image.append(((g & 28) << 3) | (b >> 3))
            image.append((r & 248) | (g >> 5))
    return image


def lcd_plan(frames):
    image = lcd_image(frames)
    image.extend(b"\xff" * (-len(image) % 4096))
    return (
        [_cmd(0x18), _cmd(0x72, len(image) // 4096, 1)]
        + [
            ("page", b"\0" + bytes(image[i : i + 4096]), True)
            for i in range(0, len(image), 4096)
        ]
        + [_cmd(2)]
    )
