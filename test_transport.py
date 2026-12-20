import pytest

import transport


def test_preview_and_cancel_do_not_connect(monkeypatch):
    monkeypatch.setattr(transport, "connected", lambda: pytest.fail("opened USB"))
    service = transport.Service(lambda *_: False)
    palette = {str(i): "#4b8af0" for i in transport.LEDS}
    assert service.apply("rgb", palette)["state"] == "cancel"
    assert service.apply("rgb", {})["state"] == "error"
    assert service.apply("raw", [])["state"] == "error"
    assert not service.busy()


def test_send_failure_stops_next_packet():
    sent = []

    class Dev:
        def send_feature_report(self, report):
            sent.append(report)
            return len(report)

        def get_feature_report(self, *a):
            return bytes(65)

    with pytest.raises(OSError):
        transport.execute(Dev(), None, transport.effect_plan(0, 0), lambda *_: None)
    assert len(sent) == 1


def test_only_allowed_effects():
    for mode, brightness in [(222, 3), (1, -1), (3, 6)]:
        with pytest.raises(ValueError):
            transport.effect_plan(mode, brightness)
    report = transport.effect_plan(1, 2)[2][1]
    assert report[1] == 1 and report[10] == 2 and report[15:17] == bytes.fromhex("aa55")
