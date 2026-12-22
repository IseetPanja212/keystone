"""Keystone for Windows: the schedule checker in its own window.

Double-click to open, or double-click a .xer file once Keystone is set to open them.
The window is a WebView2 page (ui/); this file answers its calls.
"""
from __future__ import annotations

import base64
import os
import subprocess
import sys
import traceback
from pathlib import Path

import core
import guard
import followup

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

LAUNCH_LIMIT = float(os.environ.get("LAUNCH_LIMIT") or 10)  # seconds from double-click to usable


def start_window(*args) -> None:
    """Opens the window. The browser part keeps its files between launches, because building them from nothing each time is slow."""
    import webview
    store = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "Keystone", "window")
    webview.start(*args, gui="edgechromium" if sys.platform == "win32" else None, private_mode=False, storage_path=store,
                  debug=bool(os.environ.get("KEYSTONE_DEBUG")))


class Api:
    def __init__(self, start: str | None = None):
        self._window = None  # the underscore matters: pywebview walks every public attribute at launch, and walking a window freezes it
        self.start = start
        self.current = None

    def _open(self, path: str, project_id: str | None = None) -> dict:
        name = Path(path).name
        try:
            d = core.analyze(path, project_id)
            base = self._baseline(d)
            if base:
                d = core.analyze(path, project_id, base)
        except Exception as e:  # noqa: BLE001
            return _fail(e, name)
        d["recent"] = core.remember(d["path"], d["project"], d["stats"]["activities"])
        self.current = d
        return {k: v for k, v in dict(d, **self._extras(d)).items() if k != "codes"}

    # ---------- baselines
    def _baseline(self, d: dict) -> str | None:
        s = core.load_settings()
        p = s.get("baselines", {}).get(followup.key_for(d, s))
        return p if p and Path(p).exists() else None

    def _set_baseline(self, name: str, data: bytes) -> dict:
        d = self.current
        if not d:
            return {"error": "Open a schedule first."}
        try:
            base = core.load_xer(data)
        except Exception as e:  # noqa: BLE001
            return _fail(e, name)
        if not followup.same_project([t.code for t in base.tasks], d["codes"]):
            return {"error": f"{name} doesn't look like a baseline of this project. Fewer than half the activity IDs match."}
        s = core.load_settings()
        s.setdefault("baselines", {})[followup.key_for(d, s)] = str(core.keep_file(name, data))
        core.save_settings(s)
        return self._open(d["path"], d["project_id"])

    def baseline_dialog(self):
        import webview
        files = self._window.create_file_dialog(webview.OPEN_DIALOG, file_types=("Primavera P6 export (*.xer)", "All files (*.*)"))
        return self._set_baseline(Path(files[0]).name, Path(files[0]).read_bytes()) if files else None

    def clear_baseline(self) -> dict:
        d, s = self.current, core.load_settings()
        s.get("baselines", {}).pop(followup.key_for(d, s), None)
        core.save_settings(s)
        return self._open(d["path"], d["project_id"])

    def open_dropped(self, name: str, data: str) -> dict:
        """A file dropped on the window, as base64. The page isn't told where the file lives, so Keystone keeps a copy."""
        raw = base64.b64decode(data)
        try:
            core.load_xer(raw)
        except Exception as e:  # noqa: BLE001
            return _fail(e, name)
        return self._open(str(core.keep_file(name, raw)))

    def _extras(self, d: dict) -> dict:
        hist = followup.remember(d)
        prev = followup.previous(d)
        return {"updates": len(hist), "previous": {"file": prev["file"], "data_date": prev["data_date"]} if prev else None}

    # ---------- after the check: compare, trend, fix lists, review
    def compare(self, old_path: str | None = None) -> dict:
        d = self.current
        if not d:
            return {"error": "Open a schedule first."}
        old_id = None
        if not old_path:
            prev = followup.previous(d)
            if not prev:
                return {"none": True}
            old_path, old_id = prev["path"], prev.get("project_id")
        try:
            old = core.analyze(old_path, old_id, self._baseline(d))
        except Exception as e:  # noqa: BLE001
            return _fail(e, Path(old_path).name)
        if not followup.same_project(old["codes"], d["codes"]):
            return {"error": f"{old['file']} looks like a different project ({old['project']}): fewer than half the activity IDs match. Pick another update of {d['project']}."}
        if (old["stats"].get("data_date") or "") > (d["stats"].get("data_date") or ""):
            old, new = d, old
        else:
            new = d
        followup.remember(old)
        return followup.compare(new, old)

    def compare_dialog(self):
        import webview
        files = self._window.create_file_dialog(webview.OPEN_DIALOG, file_types=("Primavera P6 export (*.xer)", "All files (*.*)"))
        return self.compare(files[0]) if files else None

    def trend(self) -> dict:
        if not self.current:
            return {"error": "Open a schedule first."}
        return followup.trend(followup.history(self.current), self.current["checks"])

    def fixes(self) -> dict:
        d = self.current
        areas = followup.fix_lists(d)
        return {"areas": [dict(a, text=followup.fix_text(d["project"], a, d["stats"].get("data_date"))) for a in areas]}

    def save_fixes(self) -> dict:
        try:
            return {"path": followup.save_fix_lists(self.current)}
        except PermissionError:
            return {"error": "Windows wouldn't let Keystone save the fix lists. Close the file in Excel and try again."}

    def review(self) -> dict:
        d = self.current
        prev = followup.previous(d)
        cmp = None
        if prev:
            try:
                cmp = followup.compare(d, core.analyze(prev["path"], prev.get("project_id"), self._baseline(d)))
            except Exception:  # noqa: BLE001
                cmp = None
        return {"text": followup.review(d, cmp)}

    def copy(self, text: str) -> bool:
        try:
            return core.copy_text(text)
        except OSError:
            return False

    def get_state(self) -> dict:
        s = core.load_settings()
        start = self._open(self.start) if self.start else None
        return {"theme": s.get("theme", "system"), "system": core.system_theme(), "recent": [r for r in s.get("recent", []) if Path(r["path"]).exists()], "start": start,
                "first": not s.get("toured") and not s.get("recent") and not self.start}

    def toured(self) -> bool:
        """The walkthrough shows itself once. Whether it was finished or skipped, the next launch is an ordinary one."""
        s = core.load_settings()
        s["toured"] = True
        core.save_settings(s)
        return True

    def open_dialog(self):
        import webview
        files = self._window.create_file_dialog(webview.OPEN_DIALOG, file_types=("Primavera P6 export (*.xer)", "All files (*.*)"))
        return self._open(files[0]) if files else None

    def open_path(self, path: str) -> dict:
        return self._open(path)

    def open_project(self, path: str, project_id: str) -> dict:
        return self._open(path, project_id)

    def open_sample(self) -> dict:
        prev = core.previous_sample_path()
        if prev.exists():
            try:
                followup.remember(core.analyze(prev))
            except Exception:  # noqa: BLE001
                pass
        return self._open(str(core.sample_path()))

    def save_excel(self, path: str, project_id: str | None = None) -> dict:
        try:
            return {"path": core.save_excel(path, project_id, self._baseline(self.current) if self.current else None)}
        except Exception as e:  # noqa: BLE001
            return _fail(e, Path(path).name)

    def set_theme(self, theme: str) -> bool:
        s = core.load_settings()
        s["theme"] = theme
        core.save_settings(s)
        return True

    def reveal(self, path: str) -> bool:
        if sys.platform == "win32":
            subprocess.Popen([guard.explorer(), "/select,", os.path.normpath(path)])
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
    # the build passes the moment it started the .exe, so unpacking counts too
    began = float(os.environ.get("LAUNCHED_AT") or time.time() * 1000) / 1000
    log(f"smoke: starting, {time.time() - began:.1f} seconds after launch")

    def run(window):
        try:
            log("smoke: window thread running")
            ready = False
            while not ready and time.time() - began < 60:
                try:
                    ready = window.evaluate_js("window.appReady === true")
                except Exception as e:  # noqa: BLE001  the library stops waiting after 20 seconds; LAUNCH_LIMIT is what decides
                    log(f"smoke: not up yet after {time.time() - began:.1f} seconds: {e}")
                time.sleep(0.05)
            took = time.time() - began
            t = window.evaluate_js("({page: performance.timeOrigin, parsed: performance.timing.domContentLoadedEventEnd, ready: window.appReadyAt || 0})") or {}
            log("smoke: seconds after launch: " + ", ".join(f"{k} {v / 1000 - began:.1f}" for k, v in t.items() if v))
            log(f"smoke: ready to use {took:.1f} seconds after launch (limit {LAUNCH_LIMIT:g})")
            if not ready or took > LAUNCH_LIMIT:
                log("smoke: too slow to launch")
                return
            welcome = bool(window.evaluate_js("Intro.open || Tour.open"))
            log(f"smoke: first-run welcome showing: {welcome}")
            if os.environ.get("FIRST_RUN") and welcome != (os.environ["FIRST_RUN"] == "yes"):
                log("smoke: the welcome should show on the first launch and never again")
                return
            if welcome:  # the opening plays, and skipping it leads to the welcome
                if not window.evaluate_js("Intro.open"):
                    log("smoke: animations are off on this computer, so the opening was skipped. Playing it anyway to test it")
                    window.evaluate_js("Tour.end(); Intro.play(() => Tour.welcome(), true); 1")
                at, rolled = 0, time.monotonic()
                while time.monotonic() - rolled < 15:
                    at = window.evaluate_js("Intro.at") or 0
                    if at > 2 or not window.evaluate_js("Intro.open"):
                        break
                    time.sleep(0.25)
                window.evaluate_js("Intro.skip(); 1")
                log(f"smoke: opening played to {at:.1f} in {time.monotonic() - rolled:.1f} seconds, then the welcome showed: {window.evaluate_js('Tour.open')}")
                if at <= 2 or not window.evaluate_js("Tour.open"):
                    return
            window.evaluate_js("Tour.end(); 1")
            window.evaluate_js("document.getElementById('sample').click()")
            for _ in range(40):
                time.sleep(0.5)
                n = window.evaluate_js("document.querySelectorAll('#list tbody tr').length")
                if n == 14:
                    result["code"] = 0
                    break
            log(f"smoke: rows={n}")
            if result["code"] == 0:
                window.evaluate_js("Tour.end(); Tour.start(); 1")
                for _ in range(60):
                    time.sleep(0.4)
                    at = window.evaluate_js("Tour.open ? Tour.step + 1 : 0")
                    if at == window.evaluate_js("Tour.steps"):
                        break
                    if at:
                        window.evaluate_js("Tour.next(); 1")
                log(f"smoke: walkthrough reached step {at}")
                window.evaluate_js("Tour.end(); 1")
                if at != window.evaluate_js("Tour.steps"):
                    result["code"] = 5
            if result["code"] == 0:
                home = guard.still_home(window)
                log(f"smoke: refused to open another web page: {home}")
                result["code"] = 0 if home else 4
        except Exception as e:  # noqa: BLE001
            log(f"smoke: {e}")
        finally:
            # exit straight away with the result; closing the WebView2 window can keep the process alive
            log(f"smoke: done, exit {result['code']}")
            os._exit(result["code"])

    api._window = guard.lock(webview.create_window("Keystone", url=str(UI), js_api=api, width=1320, height=860))
    log("smoke: window created")
    for name in ("shown", "before_load", "loaded"):
        def noted(name=name):
            log(f"smoke: {name} at {time.time() - began:.1f}")
        setattr(api._window.events, name, getattr(api._window.events, name) + noted)
    threading.Timer(90, lambda: (log("smoke: gave up after 90 seconds"), os._exit(3))).start()
    start_window(run, api._window)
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
    api._window = guard.lock(webview.create_window("Keystone", url=str(UI), js_api=api, width=1320, height=860, min_size=(1000, 660), background_color=bg))
    start_window()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
