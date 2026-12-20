"""Integration check in WebView2 with isolated library, test clip and no hardware access."""

import base64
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
    api = app.Api(lambda *_: "once")
    clip = base64.b64encode((Path(os.environ["S98_TEST_CLIP"])).read_bytes()).decode()
    w = webview.create_window(
        "S98 Studio · Тест медиатеки без USB",
        html=Path("studio.html")
        .read_text("utf8")
        .replace('<html lang="ru">', '<html lang="ru" data-native>'),
        js_api=api,
        width=1220,
        height=850,
    )
    assert w is not None

    def check():
        js = w.evaluate_js

        def until(expr, seconds=8):
            end = time.monotonic() + seconds
            while time.monotonic() < end:
                if js(expr):
                    return
                time.sleep(0.1)
            raise AssertionError(
                (
                    expr,
                    js('document.getElementById("toast").textContent'),
                    js('document.querySelector("#video-editor p")?.textContent'),
                    api.busy(),
                    len(sent),
                )
            )

        try:
            until(
                "!!window.pywebview?.api?.settings && !!document.documentElement.dataset.theme"
            )
            js('document.querySelector("[data-page=rgb]").click()')
            js(
                'document.getElementById("theme").click();document.getElementById("save-preset").click();document.getElementById("preset-name").value="Локальный";document.getElementById("preset-ok").click()'
            )
            until('!!document.querySelector(".rgb-preset optgroup option")')
            assert (
                api.settings()["theme"] == "light"
                and len(api.settings()["presets"]) == 1
            )
            js('document.querySelector("[data-page=gif]").click()')
            js(
                """(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob('%s'),x=>x.charCodeAt(0))],'Тест.mp4',{type:'video/mp4'}));const input=document.querySelector('.gif-file');input.files=dt.files;input.dispatchEvent(new Event('change'))})()"""
                % clip
            )
            until('document.querySelector("#video-convert")?.disabled===false')
            js('document.getElementById("video-convert").click()')
            until('document.querySelectorAll(".gif-cell").length===80', 30)
            assert not sent and api.gallery() == []
            js('document.querySelector(".gif-send").click()')
            until(
                'document.getElementById("toast").textContent.includes("завершена")', 30
            )
            (item,) = api.gallery()
            assert item["count"] == 80 and item["ms"] == 6000 and len(sent) == 1
            js(
                'document.getElementById("frame-drop").click();document.querySelector(".gif-history").click()'
            )
            until('!!document.querySelector(".history-row button")')
            js('document.querySelector(".history-row button").click()')
            until(
                'document.querySelectorAll(".gif-cell").length===80 && !document.getElementById("history").open',
                25,
            )
            assert len(sent) == 1
            js('document.querySelector(".gif-send").click()')
            until(
                'document.getElementById("toast").textContent.includes("завершена")', 30
            )
            assert len(sent) == 2 and sent[0] == sent[1] and len(api.gallery()) == 1
            js('document.querySelector("[data-page=overview]").click()')
            until('document.querySelector("#overview").dataset.ready==="true"')
            js(
                'document.querySelector("#new-profile").click();document.querySelector("#profile-title").value="Кино";document.querySelector("#profile-ok").click()'
            )
            until('!!document.querySelector("#profile-list button")', 25)
            until('!!document.querySelector(".ov-board canvas")', 25)
            doc = api.workspace()["profiles"]["Кино"]
            assert doc["clip"]["count"] == 80 and len(sent) == 2
            api.remove_clip(item["id"])
            assert api.gallery() == [] and len(api.read_media(doc["clip"])) == 80
            js('document.querySelector("#profile-load").click()')
            until(
                'document.querySelector("#toast").textContent.includes("Профиль открыт")',
                25,
            )
            js('document.querySelector("#profile-send").click()')
            until('document.getElementById("parts-dialog").open')
            assert not js('!!document.querySelector("#parts-choices input:checked")')
            js(
                'document.querySelector("#part-rgb").click();document.querySelector("#part-gif").click();document.querySelector("#parts-ok").click()'
            )
            until(
                'document.getElementById("profile-status").textContent.includes("Записано: Подсветка, Экран")',
                45,
            )
            assert (
                len(sent) == 4
                and sent[0] == sent[3]
                and sent[2] == transport.rgb_plan(doc["rgb"]["map"])
            )
            assert not api.last_layers()
            print("Profile: independent screen copy, preview, selected RGB+GIF only OK")
            print(
                "WebView2: native presets + theme, MP4, 80 frames, 6 s, history, identical resend, no extra sends OK"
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
    assert len(sent) == 4


if __name__ == "__main__":
    scratch = Path("build/fixtures").resolve()
    scratch.mkdir(parents=True, exist_ok=True)
    with (
        tempfile.TemporaryDirectory(dir=scratch) as d,
        patch.dict(
            os.environ, LOCALAPPDATA=d, S98_TEST_CLIP=str(scratch / "s98-clip.mp4")
        ),
    ):
        run()