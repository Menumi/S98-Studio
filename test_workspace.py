import base64

import pytest

import transport
from app import Api


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setattr(
        transport, "transfer", lambda *args: pytest.fail("Unexpected write")
    )
    return Api(lambda *_: "cancel")


def project():
    return {
        "rgb": {
            "map": {str(k): "#0a4b8c" for k in transport.LEDS},
            "params": {
                "brightness": 1,
                "angle": 0,
                "radial": False,
                "stops": [
                    {"pos": 0, "color": "#101214"},
                    {"pos": 1, "color": "#44aa88"},
                ],
            },
        },
        "keys": {"format": "S98-0104/v1", "base": {}, "fn": {"56": "mute"}},
        "clip": None,
    }


def frames():
    return [{"rgb": base64.b64encode(b"RGB" * 32400).decode(), "ms": 80}]


def test_save_draft_with_independent_media(api):
    p = project()
    api.save_draft(p)
    ref = api.save_media("Тест", frames())
    assert api.gallery() == []
    p["clip"] = ref
    api.save_draft(p)
    api.put_profile("Рабочий", p)
    fresh = Api(lambda *_: "cancel")
    w = fresh.workspace()
    assert w["draft"] == p and w["profiles"] == {"Рабочий": p}
    fresh.save_media("Другая", [dict(frames()[0], ms=120)])
    assert fresh.read_media(ref) == frames()
    fresh.drop_profile("Рабочий")
    assert fresh.workspace()["profiles"] == {}
    with pytest.raises(ValueError):
        api.put_profile("Ошибка", dict(p, keys={"fn": {}}))
    with pytest.raises(ValueError):
        api.save_media("Тест", [])


def test_options_and_last_success(api, monkeypatch):
    api.configure({"case": "white", "accent": "sky", "page": "gif", "resume": True})
    assert api.workspace()["options"]["page"] == "gif"
    with pytest.raises(ValueError):
        api.configure({"case": "oops"})
    p = project()["rgb"]["map"]
    assert api.apply("rgb", p)["state"] == "cancel"
    assert api.workspace()["last"] is None
    monkeypatch.setattr(transport, "transfer", lambda *args: None)
    assert Api(lambda *_: "once").apply("rgb", p)["state"] == "ok"
    assert api.workspace()["last"]["map"] == p
    assert (
        Api(lambda *_: "once").apply("effect", dict(mode=2, brightness=3))["state"]
        == "ok"
    )
    assert api.workspace()["last"]["effect"]["mode"] == 2
    assert api.workspace()["last"]["map"] == p


def test_backup_scoped(api, tmp_path, monkeypatch):
    import json
    import sqlite3
    import zipfile
    from types import SimpleNamespace

    import webview

    from keymap import remember

    remember("fn", {"56": "mute"})
    api.put_profile("Рабочий", project())
    path = tmp_path / "backup.zip"
    monkeypatch.setattr(
        webview,
        "windows",
        [SimpleNamespace(create_file_dialog=lambda *a, **kw: str(path))],
    )
    assert api.backup_studio()
    with zipfile.ZipFile(path) as z:
        assert set(z.namelist()) == {"studio.sqlite3", "Keys/fn.json", "README.txt"}
        assert json.loads(z.read("Keys/fn.json")) == {"56": "mute"}
        z.extract("studio.sqlite3", tmp_path)
        with sqlite3.connect(tmp_path / "studio.sqlite3") as db:
            assert db.execute("select name from docs").fetchone() == ("Рабочий",)
    monkeypatch.setattr(
        webview, "windows", [SimpleNamespace(create_file_dialog=lambda *a, **kw: None)]
    )
    assert not api.backup_studio()


@pytest.mark.parametrize("kind,command", [("up", 10), ("down", 9), ("mute", 8)])
def test_volume_only_explicit(api, monkeypatch, kind, command):
    from unittest.mock import Mock

    import app

    post = Mock(return_value=True)
    monkeypatch.setattr(app, "_audio", post, raising=False)
    assert api.audio(kind)
    post.assert_called_once_with(command)
    with pytest.raises(ValueError):
        api.audio("other")
    assert not Api(lambda *_: True, smoke=True).audio("up")
    assert post.call_count == 1


def test_legacy_readonly(api, tmp_path):
    import sqlite3

    from PIL import Image

    root = tmp_path / "S98 Driver Files"
    db_path = root / "db" / "S98_datav1.db"
    db_path.parent.mkdir(parents=True)
    files = root / "led" / "S98" / "20000101000000000"
    files.mkdir(parents=True)
    Image.new("RGB", (16, 9), "red").save(files / "0.png")
    Image.new("RGB", (16, 9), "blue").save(files / "1.png")
    with sqlite3.connect(db_path) as db:
        db.executescript("""create table t_ledlayer_data(led_id,frame_size,file_dir);
        create table t_ledframe_data(led_id,delay_time,frame_index,file_name);
        insert into t_ledlayer_data values(1,2,'20000101000000000'),(2,1,'../other');
        insert into t_ledframe_data values(1,80,1,'1.png'),(1,40,0,'0.png'),(2,80,0,'../foo.png');""")
    before = db_path.read_bytes()
    (entry,) = api.legacy_gallery()
    assert entry["count"] == 2 and entry["ms"] == 120
    frames = api.legacy_frames(entry["id"])
    assert [f["ms"] for f in frames] == [40, 80]
    assert base64.b64decode(frames[0]["png"]) == (files / "0.png").read_bytes()
    with pytest.raises(ValueError):
        api.legacy_frames(2)
    assert api.gallery() == [] and before == db_path.read_bytes()