import base64

import pytest

import transport
from app import Api


@pytest.fixture
def local(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setattr(transport, "transfer", lambda *a: None)
    return Api(lambda *_: "once")


def test_history_after_success_only(local, monkeypatch):
    frames = [dict(rgb=base64.b64encode(bytes((10, 20, 30)) * 32400).decode(), ms=62)]
    payload = {"name": "Тест.mp4", "frames": frames}
    assert Api(lambda *_: "cancel").apply("gif", payload)["state"] == "cancel"
    assert local.gallery() == []
    assert local.apply("gif", payload)["state"] == "ok"
    fresh = Api(lambda *_: "cancel")
    (item,) = fresh.gallery()
    assert item["name"] == "Тест.mp4" and item["ms"] == 62 and item["count"] == 1
    assert fresh.open_clip(item["id"]) == frames
    assert local.apply("gif", payload)["state"] == "ok"
    assert len(local.gallery()) == 1

    def fail(*a):
        raise OSError("USB")

    monkeypatch.setattr(transport, "transfer", fail)
    frames[0]["ms"] = 104
    assert local.apply("gif", payload)["state"] == "error"
    assert len(local.gallery()) == 1
    local.remove_clip(item["id"])
    assert fresh.gallery() == []


def test_preset_theme(local):
    item = {
        "name": "Бирюза",
        "map": {str(i): "#33ffee" for i in transport.LEDS},
        "params": {
            "brightness": 0.75,
            "stops": [{"pos": 0, "color": "#ffffff"}, {"pos": 1, "color": "#101214"}],
            "radial": True,
            "angle": 45,
        },
    }
    assert local.settings() == {"theme": "dark", "presets": []}
    local.save_preset(item)
    local.set_theme("light")
    new = Api(lambda *_: "cancel")
    assert new.settings() == {"theme": "light", "presets": [item]}
    with pytest.raises(ValueError):
        new.save_preset(dict(item, map={}))
    with pytest.raises(ValueError):
        new.set_theme("bad")
    new.remove_preset(item["name"])
    assert local.settings()["presets"] == []
