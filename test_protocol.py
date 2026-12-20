import base64

import pytest


def test_exact_usb_only():
    from protocol import select_usb

    def ep(i, page, usage):
        return dict(
            path=bytes([i]),
            vendor_id=0x5AC,
            product_id=0x24F,
            release_number=0x104,
            product_string="S98 Gaming Keyboard",
            interface_number=i,
            usage_page=page,
            usage=usage,
        )

    cmd = ep(3, 0xFF13, 1)
    lcd = ep(2, 0xFF68, 97)
    assert select_usb([cmd, lcd, ep(0, 1, 6)]) == (cmd["path"], lcd["path"])
    for wrong in [
        [],
        [cmd],
        [cmd, lcd, cmd],
        [{**cmd, "product_string": "2.4G Dongle"}, lcd],
        [cmd, {**lcd, "release_number": 0x105}],
    ]:
        with pytest.raises(ValueError):
            select_usb(wrong)


def test_gradient_table_from_physical_indices():
    from protocol import LEDS, rgb_plan

    palette = {str(k): "#01020f" for k in LEDS}
    assert len(palette) == 96
    plan = rgb_plan(palette)
    assert [r[:3].hex() for kind, r, ack in plan[:7]] == [
        "000418",
        "000413",
        "008000",
        "000402",
        "0004f0",
        "000418",
        "000423",
    ]
    assert plan[6][1][9:11] == b"\x09\0"
    assert len(plan) == 18 and all(len(r) == 65 for _, r, _ in plan)
    table = b"".join(r[1:] for _, r, _ in plan[7:16])
    assert table[:8].hex() == "000000000101020f"
    assert table[492:496].hex() == "7b01020f" and table[-2:].hex() == "aa55"
    for wrong in [
        {},
        dict(palette, **{"1": "bad"}),
        dict(palette, **{"999": "#445566"}),
    ]:
        with pytest.raises(ValueError):
            rgb_plan(wrong)


def test_lcd_encoding():
    from protocol import lcd_plan

    sample = {
        "rgb": base64.b64encode(bytes.fromhex("ff000000ff000000ff") * 10800).decode(),
        "ms": 80,
    }
    plan = lcd_plan([sample])
    assert len(plan) == 19 and plan[1][1][0:11].hex() == "0004720100000000001000"
    data = b"".join(r[1:] for kind, r, _ in plan if kind == "page")
    assert data[:3] == b"\1\x28\xff" and data[256:262].hex() == "00f8e0071f00"
    assert data[65056:] == b"\xff" * 480
    for bad in [
        [],
        [sample] * 81,
        [dict(sample, ms=0)],
        [dict(sample, rgb="")],
        [dict(sample, ms=512)],
    ]:
        with pytest.raises(ValueError):
            lcd_plan(bad)
