import hid
import pytest

from app import Api


class Receiver:
    def __init__(self):
        self.rows = [
            dict(
                vendor_id=0x5AC,
                product_id=0x24F,
                release_number=0x123,
                product_string="2.4G Dongle",
                interface_number=i,
                usage_page=p,
                usage=u,
                path=f"hid#vid_05ac&pid_024f&mi_0{i}#one".encode(),
            )
            for i, p, u in [
                (0, 1, 6),
                (1, 1, 2),
                (2, 0xFFFF, 1),
                (2, 12, 1),
                (2, 1, 128),
                (2, 1, 6),
                (2, 1, 14),
                (3, 0xFF60, 0x61),
                (4, 0xFF60, 0x61),
            ]
        ]
        self.tx = []
        self.replies = [bytes.fromhex("20010064") + bytes(27) + b"\x85"]
        self.descriptor = bytes.fromhex(
            "0660ff0961a1010962150026ff007508952081020963150026ff00750895209102c0"
        )

    def open_path(self, path):
        assert path == b"hid#vid_05ac&pid_024f&mi_03#one"

    def get_product_string(self):
        return "2.4G Dongle"

    def get_report_descriptor(self):
        return self.descriptor

    def write(self, data):
        self.tx.append(data)
        return len(data)

    def read(self, length, timeout):
        return self.replies.pop(0) if self.tx and self.replies else b""

    def close(self):
        pass


@pytest.fixture
def dev(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    receiver = Receiver()
    monkeypatch.setattr(hid, "enumerate", lambda *_: receiver.rows)
    monkeypatch.setattr(hid, "device", lambda: receiver)
    return receiver


def test_radio_detect_passively_then_read_on_request(dev):
    api = Api(lambda *_: "cancel")
    assert api.status()["radio"] and not api.status()["usb"]
    assert not dev.tx
    assert api.radio_charge()["charge"] == 100
    assert dev.tx == [bytes.fromhex("002001") + bytes(29) + b"\x21"]
    dev.rows.append(dev.rows[-1])
    assert not api.status()["radio"]
    assert "charge" not in api.radio_charge()
    assert len(dev.tx) == 1


CYAN = dict(mode=1, brightness=4, color="#00ffff", speed=3, rainbow=False)
ACK = bytes.fromhex("051000") + bytes(28) + b"\x15"


def test_effect_exact_packet_and_one_shot_ack(dev):
    dev.replies.append(ACK)
    api = Api(lambda *_: "once")
    result = api.radio_effect(CYAN)
    assert result["state"] == "ok" and result["charge"] == 100
    assert dev.tx == [
        bytes.fromhex("002001") + bytes(29) + b"\x21",
        bytes.fromhex("00 05 10 00 01 00 ff ff 00 00 00 00 00 04 03 00 00 00 aa 55")
        + bytes(12)
        + b"\x1a",
    ]
    assert api.workspace()["last"]["effect"] == CYAN


@pytest.mark.parametrize("bad", [b"", ACK[:-1] + b"\x00", bytes(32)])
def test_uncertain_ack_does_not_retry_or_mark_success(dev, bad):
    dev.replies.append(bad)
    api = Api(lambda *_: "once")
    assert api.radio_effect(CYAN)["state"] == "error"
    assert len(dev.tx) == 2 and not api.workspace()["last"]


def test_usb_permissions_do_not_authorize_radio(dev):
    api = Api(lambda *_: "cancel")
    api._choice.parent.mkdir(parents=True, exist_ok=True)
    api._choice.write_bytes(b"S98-0104:always")
    assert api.status()["always"]
    assert api.radio_effect(CYAN)["state"] == "cancel"
    smoke = Api(lambda *_: "once", smoke=True)
    assert smoke.radio_effect(CYAN)["state"] == "cancel"
    assert smoke.radio_charge()["state"] == "cancel"
    assert not dev.tx


def test_unexpected_receiver_and_bad_input_block_output(dev):
    api = Api(lambda *_: "once")
    assert api.radio_effect(dict(CYAN, mode=128))["state"] == "error"
    dev.descriptor = b""
    assert api.radio_effect(CYAN)["state"] == "error"
    dev.rows[0]["release_number"] = 0x124
    assert not api.status()["radio"]
    assert not dev.tx


def test_receiver_swapped_during_prompt(dev):
    def swap(*args):
        dev.rows[7]["path"] = b"hid#vid_05ac&pid_024f&mi_03#other"
        return "once"

    assert Api(swap).radio_effect(CYAN)["state"] == "error"
    assert not dev.tx
