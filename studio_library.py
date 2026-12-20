"""Local-only SQLite library. Store the exact successful RGB888 frames, not a second GIF quantization."""

import base64
import hashlib
import json
import os
import re
import sqlite3
import time
import zlib
from contextlib import closing, contextmanager
from pathlib import Path

from protocol import rgb_plan


@contextmanager
def database():
    folder = Path(os.environ["LOCALAPPDATA"], "S98 Studio")
    folder.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(folder / "studio.sqlite3")) as db, db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS prefs (name TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS clips (id TEXT PRIMARY KEY, name TEXT, uploaded INTEGER, n INTEGER, ms INTEGER, thumb TEXT, data BLOB)"
        )
        yield db


def valid_preset(item):
    if not isinstance(item, dict) or set(item) - {"underlay", "layers"} != {
        "map",
        "params",
        "name",
    }:
        raise ValueError("Некорректный пресет")
    if "underlay" in item:
        rgb_plan(item["underlay"])
    if "layers" in item and (
        not isinstance(item["layers"], list)
        or len(json.dumps(item["layers"])) > 1400000
    ):
        raise ValueError("Некорректный список слоёв")
    name = item["name"]
    if not isinstance(name, str) or not name.strip() or len(name) > 48:
        raise ValueError("Введите название до 48 знаков")
    rgb_plan(item["map"])
    p = item["params"]
    if (
        not isinstance(p, dict)
        or set(p) - {"mirror", "conic"} != {"angle", "radial", "brightness", "stops"}
        or any(type(p.get(flag, False)) != bool for flag in ("mirror", "conic"))
        or type(p["angle"]) != int
        or not 0 <= p["angle"] < 360
        or type(p["radial"]) != bool
        or type(p["brightness"]) not in (int, float)
        or not 0.1 <= p["brightness"] <= 1
    ):
        raise ValueError("Проверьте параметры градиента")
    if not isinstance(p["stops"], list) or not 2 <= len(p["stops"]) <= 8:
        raise ValueError("Нужно от 2 до 8 цветов")
    for stop in p["stops"]:
        if (
            not isinstance(stop, dict)
            or set(stop) != {"pos", "color"}
            or type(stop["pos"]) not in (float, int)
            or not 0 <= stop["pos"] <= 1
            or not re.fullmatch("#[0-9a-fA-F]{6}", str(stop["color"]))
        ):
            raise ValueError("Проверьте цвета")


def record(name, frames):
    raw = json.dumps(
        [{"ms": f["ms"], "rgb": f["rgb"]} for f in frames], separators=(",", ":")
    ).encode("ascii")
    key = hashlib.sha256(raw).hexdigest()
    pixels = base64.b64decode(frames[0]["rgb"])
    thumb = base64.b64encode(
        b"".join(
            pixels[i : i + 3]
            for y in range(0, 135, 3)
            for i in range(y * 720, y * 720 + 720, 9)
        )
    ).decode("ascii")
    with database() as db:
        db.execute(
            "INSERT OR REPLACE INTO clips VALUES(?,?,?,?,?,?,?)",
            (
                key,
                name,
                time.time_ns() // 1000000,
                len(frames),
                sum(f["ms"] for f in frames),
                thumb,
                zlib.compress(raw, 2),
            ),
        )


class Library:
    def settings(self):
        with database() as db:
            values = dict(db.execute("SELECT name,value FROM prefs ORDER BY rowid"))
        return {
            "theme": values.pop("theme", "dark"),
            "presets": [json.loads(v) for v in values.values()],
        }

    def set_theme(self, theme):
        if theme not in ("light", "dark"):
            raise ValueError("Тема не поддерживается")
        with database() as db:
            db.execute("INSERT OR REPLACE INTO prefs VALUES('theme',?)", (theme,))

    def save_preset(self, item):
        valid_preset(item)
        with database() as db:
            db.execute(
                "INSERT OR REPLACE INTO prefs VALUES(?,?)",
                ("preset:" + item["name"], json.dumps(item)),
            )

    def remove_preset(self, name):
        with database() as db:
            db.execute("DELETE FROM prefs WHERE name=?", ("preset:" + name,))

    def gallery(self):
        with database() as db:
            db.row_factory = sqlite3.Row
            return [
                dict(row)
                for row in db.execute(
                    "SELECT id,name,uploaded,n AS count,ms,thumb FROM clips ORDER BY uploaded DESC"
                )
            ]

    def open_clip(self, clip_id):
        with database() as db:
            row = db.execute("SELECT data FROM clips WHERE id=?", (clip_id,)).fetchone()
        if not row:
            raise ValueError("Запись не найдена")
        return json.loads(zlib.decompress(row[0]))

    def remove_clip(self, clip_id):
        with database() as db:
            db.execute("DELETE FROM clips WHERE id=?", (clip_id,))
