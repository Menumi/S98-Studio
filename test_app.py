def test_export_guard():
    import pytest

    from app import export_bytes

    for ext, raw in [("exe", "QQ=="), ("gif", "AA=="), ("json", "e30=")]:
        with pytest.raises(ValueError):
            export_bytes(ext, raw)


def test_bridge_no_background_send(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    from app import Api

    api = Api(lambda *_: False)
    assert api.status()["busy"] == False
    assert api.apply("effect", dict(mode=0, brightness=0))["state"] == "cancel"
    assert api.status()["progress"] == (0, 0)


def test_runtime_only_uses_matching_current_webview(tmp_path):
    import app

    base = tmp_path / "EdgeWebView" / "Application"
    core = tmp_path / "EdgeCore"
    for version in ("99.0.0.0", "100.0.0.0"):
        runtime = base / version
        alias = core / version
        runtime.mkdir(parents=True)
        alias.mkdir(parents=True)
        for name in ("msedgewebview2.exe", "msedge.dll", "msedge_elf.dll"):
            (runtime / name).touch()
            (alias / name).hardlink_to(runtime / name)
    assert app.shared_runtime(tmp_path) == core / "100.0.0.0"
    # Never substitute an older or unrelated build during a runtime update.
    dll = core / "100.0.0.0" / "msedge.dll"
    dll.unlink()
    dll.touch()
    assert app.shared_runtime(tmp_path) is None
    assert app.shared_runtime(tmp_path / "missing") is None
