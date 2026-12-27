"""S98 rev 0104: stock 0x418590. Indices are key_index, not RGB addresses."""

import json
import os
import re
from pathlib import Path

from protocol import _cmd, _data

FORMAT = "S98-0104/v1"
LAYERS = {"base": 0x11, "fn": 0x27}
KEYS = {
    str(k["index"]): k
    for k in json.loads(Path(__file__).with_name("keys.json").read_text("utf8"))
}
ACTIONS = {
    "play": "03cd",
    "stop": "03b7",
    "prev": "03b6",
    "next": "03b5",
    "louder": "03e9",
    "quieter": "03ea",
    "mute": "03e2",
    "left": "010101",
    "right": "010102",
    "middle": "010104",
    "double": "010103",
    "back": "010110",
    "forward": "010108",
    "wheelUp": "010301",
    "wheelDown": "0103ff",
    "off": "0503",
}


def entry(action):
    if not isinstance(action, str) or len(action) > 24:
        raise ValueError("Недопустимое назначение")
    if action in ACTIONS:
        return bytes.fromhex(ACTIONS[action]).ljust(4, b"\0")
    if re.fullmatch(r"k:[0-9]{1,3}:[0-9]{1,3}", action):
        _, mods, code = action.split(":")
        m, c = int(mods), int(code)
        if m <= 255 and 4 <= c <= 101 and c != 50:
            return bytes([2, m, c, 0])
        if not m and 224 <= c <= 231:
            return bytes([2, 1 << (c - 224), 0, 0])
    if re.fullmatch(r"multi(:[0-9]{1,3}){2,3}", action):
        codes = list(map(int, action.split(":")[1:]))
        if len(set(codes)) == len(codes) and all(
            4 <= c <= 101 and c != 50 for c in codes
        ):
            return bytes([7, *codes]).ljust(4, b"\0")
    raise ValueError("Неизвестный код клавиши или сочетания")


def layer_table(layer, mapping):
    if (
        layer not in ("base", "fn")
        or not isinstance(mapping, dict)
        or len(mapping) > len(KEYS)
    ):
        raise ValueError("Некорректный слой S98")
    table = bytearray(576)
    for index, value in mapping.items():
        key = KEYS.get(index)
        if (
            not key
            or key["code"] in (41, 175)
            or (layer == "fn" and (key["fnLocked"] or key["code"] in (44, 227)))
        ):
            raise ValueError("Неизвестная или защищённая клавиша")
        offset = 4 * int(index)
        table[offset : offset + 4] = entry(value)
    table[-2:] = b"\xaa\x55"
    return bytes(table)


def layer_plan(layer, mapping):
    table = layer_table(layer, mapping)
    return [
        _cmd(0x18),
        _cmd(LAYERS[layer], 9),
        *[_data(table[i : i + 64]) for i in range(0, len(table), 64)],
        _cmd(2),
        ("feature", _cmd(0xF0)[1], True),
    ]


def validate_profile(profile):
    if (
        not isinstance(profile, dict)
        or set(profile) != {"format", "fn", "base"}
        or profile["format"] != FORMAT
    ):
        raise ValueError("Нужен профиль клавиш S98 ревизии 0104")
    for layer in LAYERS:
        layer_plan(layer, profile[layer])
    return profile


def profile_dir():
    return Path(os.environ["LOCALAPPDATA"], "S98 Studio", "Keys")


def last_layers():
    result = {}
    for layer in LAYERS:
        f = profile_dir() / (layer + ".json")
        if f.is_file():
            value = json.loads(f.read_text("utf8"))
            layer_plan(layer, value)
            result[layer] = value
    return result


def remember(layer, values):
    layer_plan(layer, values)
    folder = profile_dir()
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / (layer + f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(values, indent=2), "utf8")
    tmp.replace(folder / (layer + ".json"))
