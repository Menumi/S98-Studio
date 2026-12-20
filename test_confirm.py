import pytest

import transport
from app import Api


def test_remember_across_restarts_until_reset(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    sent = []
    monkeypatch.setattr(transport, "transfer", lambda plan, cb: sent.append(plan))
    effect = {"mode": 1, "brightness": 4}
    first = Api(lambda *_: "always")
    assert first.apply("effect", effect)["state"] == "ok"
    second = Api(lambda *_: False)
    palette = {str(i): "#345678" for i in transport.LEDS}
    assert second.apply("rgb", palette)["state"] == "ok"
    assert second.apply("rgb", {})["state"] == "error"
    assert second.apply("raw", [])["state"] == "error"
    assert second.status()["always"] is True
    second.reset_confirmation()
    assert second.status()["always"] is False
    assert second.apply("effect", effect)["state"] == "cancel"
    assert len(sent) == 2


@pytest.mark.parametrize("reply", ["cancel", None, "once", "always"])
def test_only_explicit_permission_is_saved(reply, tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    sent = []
    monkeypatch.setattr(transport, "transfer", lambda *args: sent.append(True))
    api = Api(lambda *_: reply)
    effect = {"mode": 1, "brightness": 4}
    result = api.apply("effect", effect)
    allowed = reply in ("once", "always")
    assert result["state"] == ("ok" if allowed else "cancel")
    assert api.status()["always"] == (reply == "always")
    assert (
        Api(lambda *_: "always", smoke=True).apply("effect", effect)["state"]
        == "cancel"
    )
    assert len(sent) == int(allowed)
