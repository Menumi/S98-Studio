"""Local editor documents. No transport operations or anonymous filesystem APIs."""

import base64
import hashlib
import json
import time
import zlib
from contextlib import contextmanager

from keymap import validate_profile
from studio_library import database, valid_preset


@contextmanager
def store():
    with database() as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS docs (kind TEXT, name TEXT, body TEXT NOT NULL, PRIMARY KEY(kind,name))"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, created INTEGER, data BLOB)"
        )
        yield db


def put(db, kind, name, value):
    text = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    if len(text) > 1_500_000:
        raise ValueError("Слишком большой проект")
    db.execute("INSERT OR REPLACE INTO docs VALUES(?,?,?)", (kind, name, text))


def title(name):
    if (
        not isinstance(name, str)
        or not name.strip()
        or len(name) > 48
        or name in ("__proto__", "constructor", "prototype")
    ):
        raise ValueError("Введите название до 48 знаков")
    return name.strip()


def validate(db, p):
    if not isinstance(p, dict) or set(p) != {"keys", "rgb", "clip"}:
        raise ValueError("Некорректный проект")
    validate_profile(p["keys"])
    rgb = p["rgb"]
    valid_preset({"name": "draft", "map": rgb["map"], "params": rgb["params"]})
    ref = p["clip"]
    if ref is not None and (
        not isinstance(ref, dict)
        or not isinstance(ref.get("name"), str)
        or not db.execute("SELECT 1 FROM media WHERE id=?", (ref.get("id"),)).fetchone()
    ):
        raise ValueError("Не найдены кадры проекта")


def clean(db):
    # Keep a grace period for in-flight saves from another window.
    refs = {
        (json.loads(text).get("clip") or {}).get("id")
        for (text,) in db.execute(
            "SELECT body FROM docs WHERE kind IN ('profile','draft')"
        )
    }
    db.executemany(
        "DELETE FROM media WHERE id=?",
        [
            (k,)
            for (k,) in db.execute(
                "SELECT id FROM media WHERE created<?", (int(time.time()) - 3600,)
            )
            if k not in refs
        ],
    )


class Workspace:
    def workspace(self):
        result = {"profiles": {}, "draft": None, "options": {}, "last": None}
        with store() as db:
            for kind, name, text in db.execute(
                "SELECT kind,name,body FROM docs ORDER BY rowid"
            ):
                if kind == "profile":
                    result["profiles"][name] = json.loads(text)
                else:
                    result[kind] = json.loads(text)
        return result

    def save_draft(self, p):
        with store() as db:
            validate(db, p)
            put(db, "draft", "", p)
            clean(db)

    def put_profile(self, name, p):
        with store() as db:
            validate(db, p)
            put(db, "profile", title(name), p)

    def drop_profile(self, name):
        with store() as db:
            db.execute(
                "DELETE FROM docs WHERE kind='profile' AND name=?", (title(name),)
            )
            clean(db)

    def save_media(self, name, frames):
        if not isinstance(frames, list) or not 1 <= len(frames) <= 80:
            raise ValueError("Требуется 1–80 кадров")
        for f in frames:
            if (
                not isinstance(f, dict)
                or set(f) != {"ms", "rgb"}
                or type(f["ms"]) != int
                or not 2 <= f["ms"] <= 510
                or f["ms"] % 2
                or not isinstance(f["rgb"], str)
                or len(f["rgb"]) != 129600
                or len(base64.b64decode(f["rgb"], validate=True)) != 97200
            ):
                raise ValueError("Повреждённый кадр")
        raw = json.dumps(frames, sort_keys=True, separators=(",", ":")).encode("ascii")
        key = hashlib.sha256(raw).hexdigest()
        with store() as db:
            db.execute(
                "INSERT INTO media VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET created=excluded.created",
                (key, int(time.time()), zlib.compress(raw, 1)),
            )
        return {
            "id": key,
            "name": str(name)[:150],
            "count": len(frames),
            "ms": sum(f["ms"] for f in frames),
        }

    def read_media(self, ref):
        with store() as db:
            row = db.execute(
                "SELECT data FROM media WHERE id=?", (ref["id"],)
            ).fetchone()
        if not row:
            raise ValueError("Файл проекта не найден")
        return json.loads(zlib.decompress(row[0]))

    def configure(self, options):
        if (
            set(options) != {"case", "accent", "page", "resume"}
            or options["case"] not in ("auto", "white", "black")
            or options["accent"] not in ("mint", "sky", "apricot", "lilac")
            or options["page"]
            not in ("overview", "rgb", "remap", "gif", "effects", "tester")
            or type(options["resume"]) != bool
        ):
            raise ValueError("Проверьте параметры")
        with store() as db:
            put(db, "options", "", options)


def note_light(action, payload):
    with store() as db:
        row = db.execute("SELECT body FROM docs WHERE kind='last'").fetchone()
        light = json.loads(row[0]) if row else {}
        light.update(
            effect=None if action == "rgb" else payload, when=int(time.time() * 1000)
        )
        if action == "rgb":
            light["map"] = payload
        put(db, "last", "", light)
