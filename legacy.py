"""Read only the S98 Driver animation tables and numbered PNGs, never the USB device."""

import base64
import os
import re
import sqlite3
import struct
from contextlib import closing
from datetime import datetime
from pathlib import Path


def _index():
    root = Path(os.environ["LOCALAPPDATA"], "S98 Driver Files")
    db_path = root / "db" / "S98_datav1.db"
    if not db_path.is_file():
        return
    led = (root / "led" / "S98").resolve()
    with closing(
        sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True, timeout=1)
    ) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        for key, count, folder in db.execute(
            "SELECT led_id,frame_size,file_dir FROM t_ledlayer_data ORDER BY file_dir DESC LIMIT 100"
        ):
            if (
                not isinstance(folder, str)
                or not re.fullmatch("[0-9]{17}", folder)
                or type(key) != int
                or type(count) != int
                or not 1 <= count <= 1500
            ):
                continue
            rows = db.execute(
                "SELECT frame_index,file_name,delay_time FROM t_ledframe_data WHERE led_id=? ORDER BY frame_index LIMIT 1501",
                (key,),
            ).fetchall()
            if len(rows) != count:
                continue
            try:
                date = datetime.strptime(folder[:14], "%Y%m%d%H%M%S").strftime(
                    "%d.%m.%Y · %H:%M"
                )
                paths = []
                total = 0
                for i, (index, file, ms) in enumerate(rows):
                    if (
                        index != i
                        or not isinstance(file, str)
                        or not re.fullmatch(r"[0-9]{1,6}\.png", file)
                        or type(ms) != int
                        or not 1 <= ms <= 60000
                    ):
                        break
                    path = led / folder / file
                    if path.resolve() != path:
                        break
                    size = path.stat().st_size
                    total += size
                    if not 24 <= size <= 2000000 or total > 24000000:
                        break
                    paths.append((path, ms))
                if len(paths) == count:
                    yield key, date, paths
            except (OSError, ValueError):
                continue


def _png(path):
    with path.open("rb") as f:
        raw = f.read(2000001)
    if not raw.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") or len(raw) > 2000000:
        raise ValueError("Некорректный PNG")
    w, h = struct.unpack_from(">II", raw, 16)
    if not 0 < w * h <= 1500000:
        raise ValueError("Кадр слишком большой")
    return base64.b64encode(raw).decode("ascii"), w * h


class Legacy:
    def legacy_gallery(self):
        result = []
        for key, date, paths in _index():
            try:
                thumb, _ = _png(paths[0][0])
            except (OSError, ValueError):
                continue
            result.append(
                dict(
                    id=key,
                    name="S98 · " + date,
                    count=len(paths),
                    ms=sum(ms for _, ms in paths),
                    preview=thumb,
                )
            )
        return result

    def legacy_frames(self, clip_id):
        for key, _, paths in _index():
            if type(clip_id) != int or clip_id != key:
                continue
            result = []
            pixels = 0
            for path, ms in paths:
                png, n = _png(path)
                pixels += n
                if pixels > 54000000:
                    raise ValueError("Слишком много кадров высокого разрешения")
                result.append(dict(ms=ms, png=png))
            return result
        raise ValueError("Анимация недоступна")
