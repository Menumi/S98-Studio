"""S98 receiver 0123 only. Never send USB feature reports to this interface."""

from contextlib import contextmanager
from time import sleep

import hid

_LAYOUT = sorted(
    [
        (0, 1, 6),
        (1, 1, 2),
        (2, 0xFFFF, 1),
        (2, 12, 1),
        (2, 1, 128),
        (2, 1, 6),
        (2, 1, 14),
        (3, 0xFF60, 0x61),
        (4, 0xFF60, 0x61),
    ]
)
_DESCRIPTOR = bytes.fromhex(
    "0660ff0961a1010962150026ff007508952081020963150026ff00750895209102c0"
)


def receiver():
    rows = hid.enumerate(0x05AC, 0x024F)
    if len(rows) != len(_LAYOUT) or not all(
        (r["vendor_id"], r["product_id"], r["release_number"], r["product_string"])
        == (0x05AC, 0x024F, 0x0123, "2.4G Dongle")
        for r in rows
    ):
        return None
    if (
        sorted((r["interface_number"], r["usage_page"], r["usage"]) for r in rows)
        != _LAYOUT
    ):
        return None
    path = next(r["path"] for r in rows if r["interface_number"] == 3)
    if b"#vid_05ac&pid_024f&mi_03#" in path.lower():
        return path
    return None


@contextmanager
def opened(expected):
    if not expected or receiver() != expected:
        raise OSError("Подключение изменилось. Проверьте приёмник S98.")
    dev = hid.device()
    dev.open_path(expected)
    try:
        if (
            dev.get_product_string() != "2.4G Dongle"
            or bytes(dev.get_report_descriptor()) != _DESCRIPTOR
        ):
            raise OSError("Неизвестный приёмник. Передача заблокирована.")
        if dev.read(32, 30):
            raise OSError("Канал занят. Закройте S98 Driver.")
        yield dev
    finally:
        dev.close()


def _exchange(dev, payload):
    packet = b"\x00" + payload.ljust(31, b"\x00") + bytes([sum(payload) & 255])
    if len(packet) != 33 or dev.write(packet) != 33:
        raise OSError("Ошибка отправки по радиоканалу.")
    reply = bytes(dev.read(32, 800))
    if (
        len(reply) != 32
        or reply[:3] != payload[:3]
        or sum(reply[:-1]) % 256 != reply[-1]
    ):
        raise OSError(
            "Нет корректного ответа. Нажмите клавишу, чтобы разбудить S98, и проверьте связь."
        )
    return reply


def charge(dev):
    level = _exchange(dev, b"\x20\x01\x00")[3]
    if not 1 <= level <= 100:
        raise OSError("Приёмник не сообщил уровень заряда.")
    return level


def _table(code, table):
    if len(table) != 576 or table[-2:] != b"\xaa\x55":
        raise ValueError("Неверная таблица S98.")
    for index, offset in enumerate(range(0, len(table), 28)):
        part = table[offset : offset + 28]
        yield bytes((code, len(part), index)) + part


def key_packets(layer, mapping):
    from keymap import layer_table

    data = layer_table(layer, mapping)
    return list(_table({"base": 0x10, "fn": 0x12}[layer], data))


def rgb_packets(colors):
    from protocol import rgb_table

    table = rgb_table(colors)
    custom = bytes.fromhex("05 10 00 80 00 00 00 00 00 00 00 00 05 00 00 00 00 aa 55")
    return [custom, *_table(0x14, table)]


def lcd_packets(frames):
    from protocol import lcd_image

    # The receiver counts 28-byte fragments, not the wired 4096-byte pages.
    image = lcd_image(frames)
    image.extend(b"\xff" * (-len(image) % 28))
    count = len(image) // 28
    packets = [bytes.fromhex("7f 03 00 01") + count.to_bytes(3, "little")]
    for i in range(count):
        seq = bytes([0x80 | (i >> 16), i & 255, (i >> 8) & 255])
        packets.append(seq + image[28 * i : 28 * i + 28])
    return packets


def transfer(dev, packets, progress):
    total = len(packets)
    progress(0, total)
    for i, payload in enumerate(packets, 1):
        try:
            _exchange(dev, payload)
        except OSError as err:
            raise OSError(
                f"Нет подтверждения блока {i} из {total}. Данные могли записаться частично. Проверьте S98. Для восстановления используйте USB."
            ) from err
        progress(i, total)
        if i < total:
            sleep(0.002)


def set_effect(dev, data):
    if len(data) != 16 or data[0] > 19 or data[-2:] != b"\xaa\x55":
        raise ValueError("Неверные параметры эффекта.")
    if not data[0]:
        data = bytes(14) + b"\xaa\x55"
    try:
        _exchange(dev, b"\x05\x10\x00" + data)
    except OSError as err:
        raise OSError(
            "Ответ не получен или повреждён. Эффект мог включиться. Проверьте клавиатуру перед повтором."
        ) from err
