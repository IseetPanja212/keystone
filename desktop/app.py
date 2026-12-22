"""Keystone for Windows: the schedule checker in its own window.

Double-click to open, or double-click a .xer file once Keystone is set to open them.
The window is a WebView2 page (ui/); this file answers its calls.
"""
from __future__ import annotations

import os
import subprocess
import sys
import traceback
from pathlib import Path

import core

UI = core.HERE / "ui" / "index.html"


def _fail(e: Exception, what: str) -> dict:
    if isinstance(e, FileNotFoundError):
        return {"error": f"Couldn't find {what}. It may have been moved or renamed."}
    if isinstance(e, PermissionError):
        return {"error": f"Windows wouldn't let Keystone read {what}. Close it in other programs and try again."}
    if isinstance(e, ValueError):
        return {"error": f"{what} doesn't look like a P6 .xer export. {e}"}
    traceback.print_exc()
    return {"error": f"Something went wrong reading {what}: {e}"}


class Api:
    def __init__(self, start: str | None = None):
        self.window = None
        self.start = start

    def _open(self, path: str, project_id: str | None = None) -> dict:
        name = Path(path).name
        try:
            d = core.analyze(path, project_id)
        except Exception as e:  # noqa: BLE001
            return _fail(e, name)
        d["recent"] = core.remember(d["path"], d["project"], d["stats"]["activities"])
        return d

    def get_state(self) -> dict:
        s = core.load_settings()
        start = self._open(self.start) if self.start else None
        return {"theme": s.get("theme", "system"), "system": core.system_theme(), "recent": s.get("recent", []), "start": start}

    def open_dialog(self):
        import webview
        files = self.window.create_file_dialog(webview.OPEN_DIALOG, file_types=("Primavera P6 export (*.xer)", "All files (*.*)"))
        return self._open(files[0]) if files else None

    def open_path(self, path: str) -> dict:
        return self._open(path)

    def open_project(self, path: str, project_id: str) -> dict:
        return self._open(path, project_id)

    def open_sample(self) -> dict:
        d = self._open(str(core.sample_path()))
        return d

    def save_excel(self, path: str, project_id: str | None = None) -> dict:
        try:
            return {"path": core.save_excel(path, project_id)}
        except Exception as e:  # noqa: BLE001
            return _fail(e, Path(path).name)

    def set_theme(self, theme: str) -> bool:
        s = core.load_settings()
        s["theme"] = theme
        core.save_settings(s)
        return True

    def reveal(self, path: str) -> bool:
        if sys.platform == "win32":
            subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
        return True


def self_test() -> int:
    """Used by the Windows build check: run the sample through the same calls the window makes."""
    api = Api()
    d = api.open_sample()
    ok = "checks" in d and len(d["checks"]) == 14 and d["passed"] == 5
    log("Keystone self-test: " + ("passed" if ok else f"failed {d.get('error')}"))
    out = api.save_excel(d["path"]) if ok else {}
    log(f"Excel: {out.get('path') or out.get('error')}")
    return 0 if ok and out.get("path") else 1


def smoke_test() -> int:
    """Used by the Windows build check: open the real window, load the sample, count the checks, close."""
    import threading
    import time
    import webview
    result = {"code": 1}
    api = Api()
    log("smoke: starting")

    def run(window):
        try:
            log("smoke: window thread running")
            log(f"smoke: page loaded={window.events.loaded.wait(30)}")
            time.sleep(1.5)
            window.evaluate_js("document.getElementById('sample').click()")
            for _ in range(40):
                time.sleep(0.5)
                n = window.evaluate_js("document.querySelectorAll('#list tbody tr').length")
                if n == 14:
                    result["code"] = 0
                    break
            log(f"smoke: rows={n}")
        except Exception as e:  # noqa: BLE001
            log(f"smoke: {e}")
        finally:
            # exit straight away with the result; closing the WebView2 window can keep the process alive
            log(f"smoke: done, exit {result['code']}")
            os._exit(result["code"])

    api.window = webview.create_window("Keystone", url=str(UI), js_api=api, width=1320, height=860)
    log("smoke: window created")
    threading.Timer(90, lambda: (log("smoke: gave up after 90 seconds"), os._exit(3))).start()
    import tempfile
    webview.start(run, api.window, gui="edgechromium" if sys.platform == "win32" else None, private_mode=True, storage_path=tempfile.mkdtemp())
    return result["code"]


def log(msg: str) -> None:
    out = os.environ.get("KEYSTONE_LOG")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(msg + "\n")
    print(msg)


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--self-test" in sys.argv:
        return self_test()
    if "--smoke-test" in sys.argv:
        return smoke_test()
    import webview
    api = Api(args[0] if args else None)
    bg = "#d6d9dd" if core.system_theme() == "dark" else "#1d1f22"
    api.window = webview.create_window("Keystone", url=str(UI), js_api=api, width=1320, height=860, min_size=(1000, 660), background_color=bg)
    webview.start(gui="edgechromium" if sys.platform == "win32" else None, debug=bool(os.environ.get("KEYSTONE_DEBUG")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
