import pytest

from app import Api
from protocol import LEDS

pytest_plugins = ["test_radio"]


def ack(header):
    return header + bytes(28) + bytes([sum(header) & 255])


def table_acks(code):
    return [ack(bytes((code, 28 if i < 20 else 16, i))) for i in range(21)]


def check_blocks(tx, code):
    assert len(tx) == 21
    for i, packet in enumerate(tx):
        assert len(packet) == 33 and sum(packet[:-1]) % 256 == packet[-1]
        assert packet[:4] == bytes([0, code, 28 if i < 20 else 16, i])
    assert tx[-1][20:-1] == bytes(12)
    table = b"".join(p[4 : 4 + p[2]] for p in tx)
    assert len(table) == 576 and table[-2:] == b"\xaa\x55"
    return table


def test_radio_rgb_exact_table(dev):
    colors = {str(i): "#28aeff" for i in LEDS}
    dev.replies += [ack(bytes.fromhex("051000"))] + table_acks(0x14)
    api = Api(lambda *_: "once")
    assert api.radio_apply("rgb", colors)["state"] == "ok"
    assert dev.tx[1][1:20] == bytes.fromhex(
        "051000 80000000 00000000 00050000 0000aa55"
    )
    table = check_blocks(dev.tx[2:], 0x14)
    for i in LEDS:
        assert table[4 * i : 4 * i + 4] == bytes((i, 40, 174, 255))
    assert api.workspace()["last"]["map"] == colors
    assert api.status()["progress"] == (22, 22)


def test_bad_ack_stops_without_retry(dev):
    dev.replies += (
        [ack(bytes.fromhex("051000"))]
        + table_acks(0x14)[:3]
        + [ack(bytes.fromhex("141c02"))]
    )
    api = Api(lambda *_: "once")
    assert api.radio_apply("rgb", {str(i): "#ff0055" for i in LEDS})["state"] == "error"
    assert len(dev.tx) == 6 and not api.workspace()["last"]


@pytest.mark.parametrize("layer,code", [("base", 0x10), ("fn", 0x12)])
def test_radio_one_layer(dev, layer, code):
    dev.replies += table_acks(code)
    api = Api(lambda *_: "once")
    keys = {"58": "mute", "59": "k:0:5"}
    assert api.radio_apply("keys", dict(layer=layer, map=keys))["state"] == "ok"
    table = check_blocks(dev.tx[1:], code)
    assert table[232:240] == bytes.fromhex("03e2000002000500")
    assert api.last_layers() == {layer: keys}


def test_guard_and_cancel(dev):
    ask = []
    api = Api(lambda *args: ask.append(args) or "cancel")
    for action, payload in [
        ("keys", {"layer": "fn", "map": {"666": "off"}}),
        ("rgb", {}),
        ("gif", {"frames": []}),
        ("raw", []),
    ]:
        assert api.radio_apply(action, payload)["state"] == "error"
    assert not ask
    assert api.radio_apply("keys", dict(layer="fn", map={}))["state"] == "cancel"
    assert "Fn" in ask[0][0] and "сброс" in ask[0][1].lower()
    assert not dev.tx
    assert (
        Api(lambda *_: "once", smoke=True).radio_apply(
            "keys", dict(layer="base", map={})
        )["state"]
        == "cancel"
    )
    assert not dev.tx


def clip():
    import base64

    return {
        "name": "Test",
        "frames": [dict(rgb=base64.b64encode(b"\xff\x00\x00" * 32400).decode(), ms=60)],
    }


def test_radio_tft_full_image(dev, monkeypatch):
    import radio

    monkeypatch.setattr(radio, "sleep", lambda _: None)
    dev.replies += [ack(bytes.fromhex("7f0300"))] + [
        ack(bytes([0x80, i & 255, i >> 8])) for i in range(2324)
    ]
    api = Api(lambda *_: "once")
    assert api.radio_apply("gif", clip())["state"] == "ok"
    assert dev.tx[1][1:8] == bytes.fromhex("7f030001140900")
    assert len(dev.tx) == 2326
    data = b"".join(p[4:-1] for p in dev.tx[2:])
    assert data == b"\x01\x1e" + b"\xff" * 254 + b"\x00\xf8" * 32400 + b"\xff" * 16
    assert all(len(p) == 33 and sum(p[:-1]) % 256 == p[-1] for p in dev.tx)
    assert api.status()["progress"] == (2325, 2325)
    assert api.open_clip(api.gallery()[0]["id"]) == clip()["frames"]


def test_lcd_counter_high_byte():
    from radio import lcd_packets

    frames = clip()["frames"] * 80
    packets = lcd_packets(frames)
    assert len(packets) == 185153
    assert packets[1 + 65535][:3] == bytes.fromhex("80ffff")
    assert packets[1 + 65536][:3] == bytes.fromhex("810000")
    assert packets[1 + 131072][:3] == bytes.fromhex("820000")
    assert packets[-1][:3] == bytes([0x82, 185151 & 255, (185151 >> 8) & 255])


def test_lost_screen_ack_no_history(dev):
    dev.replies += [ack(bytes.fromhex("7f0300")), b""]
    api = Api(lambda *_: "once")
    result = api.radio_apply("gif", clip())
    assert result["state"] == "error" and "USB" in result["message"]
    assert len(dev.tx) == 3 and api.gallery() == []


def test_low_charge_screen_no_write(dev):
    dev.replies = [bytes.fromhex("2001000f") + bytes(27) + b"\x30"]
    api = Api(lambda *_: "once")
    assert "заряд" in api.radio_apply("gif", clip())["message"].lower()
    assert len(dev.tx) == 1
