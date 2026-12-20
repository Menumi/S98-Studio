import base64
import json

import pytest

import transport

FN = {"58": "mute", "59": "k:0:5"}


def profile():
    return {"format": "S98-0104/v1", "base": {}, "fn": FN.copy()}


def test_synthetic_fn_table():
    from keymap import layer_plan

    plan = layer_plan("fn", FN)
    assert len(plan) == 13 and all(
        kind == "feature" and len(raw) == 65 for kind, raw, _ in plan
    )
    assert [raw[1:3].hex() for _, raw, ack in plan if ack] == [
        "0418",
        "0427",
        "0402",
        "04f0",
    ]
    assert plan[1][1][9:11] == b"\x09\0"
    expected = bytearray(576)
    expected[232:240] = bytes.fromhex("03e2000002000500")
    expected[-2:] = b"\xaa\x55"
    assert b"".join(r[1:] for _, r, _ in plan[2:-2]) == expected


def test_base_and_actions():
    from keymap import layer_plan

    plan = layer_plan(
        "base",
        {
            "56": "k:3:6",
            "57": "off",
            "58": "wheelDown",
            "59": "k:0:230",
            "60": "multi:4:5:6",
        },
    )
    assert plan[1][1][1:3] == b"\x04\x11"
    assert (
        b"".join(r[1:] for _, r, _ in plan[2:-2])[224:244].hex()
        == "02030600050300000103ff000240000007040506"
    )


@pytest.mark.parametrize(
    "bad",
    [
        {"1": "off"},
        {"96": "off"},
        {"999": "play"},
        {"20": "macro"},
        {"20": "k:1:175"},
        {"20": "k:256:4"},
        {"20": "k:0:0"},
        {"20": "multi:5:5"},
        {"20": "k:1:225"},
        {"20": "k:0:70\n"},
        {"20": True},
        {"032": "prev"},
        None,
    ],
)
def test_reject_invalid(bad):
    from keymap import layer_plan

    with pytest.raises(ValueError):
        layer_plan("fn", bad)


def test_export_both_layers():
    from app import export_bytes

    data = json.dumps(profile()).encode()
    assert export_bytes("json", base64.b64encode(data).decode()) == data
    for item in (
        {"format": "S98-0104/v1", "fn": {}},
        dict(profile(), fn={"96": "off"}),
        dict(profile(), format="any"),
    ):
        with pytest.raises(ValueError):
            export_bytes("json", base64.b64encode(json.dumps(item).encode()).decode())


def test_cancel_and_protection(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setattr(transport, "transfer", lambda *_: pytest.fail("USB"))
    seen = []
    s = transport.Service(lambda title, msg: seen.append(msg))
    assert s.apply("keys", {"layer": "fn", "map": FN})["state"] == "cancel"
    assert "Fn" in seen[0] and "2" in seen[0] and "целиком" in seen[0]
    for layer, m in [("both", FN), ("base", {"96": "off"}), ("fn", {"1": "off"})]:
        assert s.apply("keys", {"layer": layer, "map": m})["state"] == "error"
    assert len(seen) == 1 and not list(tmp_path.iterdir())


def test_separate_last_success(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    s = transport.Service(lambda *_: True)
    plans = []
    monkeypatch.setattr(transport, "transfer", lambda p, cb: plans.append(p))
    assert s.apply("keys", {"layer": "fn", "map": FN})["state"] == "ok"
    assert s.last_layers() == {"fn": FN} and len(plans) == 1

    def fail(*a):
        raise OSError("ACK")

    monkeypatch.setattr(transport, "transfer", fail)
    assert s.apply("keys", {"layer": "fn", "map": {}})["state"] == "error"
    assert s.last_layers() == {"fn": FN}