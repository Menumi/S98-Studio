"""Exercise the WebView2 promise bridge with isolated preferences and NO HID I/O."""

import os
import tempfile
import time
import traceback
from pathlib import Path
from unittest.mock import patch

import webview

import app
import transport


def run():
    errors = []
    sent = []
    api = app.Api(
        lambda title, msg: app.ask_window(w, title, msg),
        ask_radio=lambda title, msg: app.ask_window(w, title, msg, True),
    )
    w = webview.create_window(
        "S98 Studio · Тест без USB",
        html=Path("studio.html").read_text("utf8"),
        js_api=api,
        hidden=True,
    )
    assert w is not None

    def check():
        js = w.evaluate_js

        def until(expr):
            end = time.monotonic() + 5
            while time.monotonic() < end:
                if js(expr):
                    return
                time.sleep(0.05)
            raise AssertionError(
                (
                    expr,
                    js('document.getElementById("toast").textContent'),
                    api.busy(),
                    len(sent),
                )
            )

        try:
            until("!!window.pywebview?.api?.apply")
            js("document.querySelector('[data-page=effects]').click()")
            show = 'document.getElementById("usb-confirm").open'
            ready = '!document.getElementById("usb-reset").hidden && !document.getElementById("usb-reset").disabled'
            send = 'document.getElementById("send-effect").click()'
            js(send)
            until(show)
            js(
                'document.getElementById("usb-always").click();document.getElementById("usb-no").click()'
            )
            until('document.getElementById("toast").textContent.includes("отменена")')
            assert not sent and not api.status()["always"]
            js(send)
            until(show)
            js('document.getElementById("usb-yes").click()')
            until('document.getElementById("toast").textContent.includes("завершена")')
            assert len(sent) == 1 and not api.status()["always"]
            js(send)
            until(show)
            js(
                'document.getElementById("usb-always").click();document.getElementById("usb-yes").click()'
            )
            until(ready)
            assert len(sent) == 2 and api.status()["always"]
            js('document.getElementById("toast").textContent="";' + send)
            until('document.getElementById("toast").textContent.includes("завершена")')
            assert not js(show) and len(sent) == 3
            until(ready)
            js('document.getElementById("usb-reset").click()')
            until('document.getElementById("usb-reset").hidden')
            assert not api.status()["always"]
            js(send)
            until(show)
            js('document.getElementById("usb-no").click()')
            until('document.getElementById("toast").textContent.includes("отменена")')
            assert len(sent) == 3
            from test_radio import ACK, Receiver

            fake = Receiver()
            fake.replies.append(ACK)
            with (
                patch.object(transport, "connected", side_effect=ValueError),
                patch.object(transport.hid, "enumerate", return_value=fake.rows),
                patch.object(transport.hid, "device", return_value=fake),
            ):
                js("window.dispatchEvent(new Event('pywebviewready'))")
                until('!document.getElementById("radio-charge").hidden')
                js(send)
                until(show)
                assert js('document.querySelector(".usb-choice").hidden')
                assert "2,4" in js(
                    'document.querySelector("#usb-confirm .eyebrow").textContent'
                )
                js('document.getElementById("usb-no").click()')
                until(
                    'document.getElementById("toast").textContent.includes("отменена")'
                )
                assert not fake.tx
                js(send)
                until(show)
                js('document.getElementById("usb-yes").click()')
                until(
                    'document.getElementById("radio-charge").textContent.includes("100")'
                )
                assert len(fake.tx) == 2 and fake.tx[-1][1:4] == bytes.fromhex("051000")
            print(
                "WebView2: USB confirmation preferences, radio cancel, confirm and charge passed (mock HID)"
            )
        except Exception:
            errors.append(traceback.format_exc())
        finally:
            w.destroy()

    w.events.loaded += check
    with (
        patch.object(transport, "connected", return_value=("test", "test")),
        patch.object(
            transport, "transfer", side_effect=lambda plan, cb: sent.append(plan)
        ),
    ):
        app.start_webview()
    if errors:
        raise AssertionError(errors)
    assert len(sent) == 3


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, LOCALAPPDATA=d):
        run()
