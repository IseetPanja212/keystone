"""Turns a P6 .xer file into what the Keystone window shows.

Kept free of any window code so it can be tested on its own.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
sys.path.append(str(HERE.parent / "python"))  # the schedule_health package in this repo

from schedule_health import load_xer, run_checks  # noqa: E402
from schedule_health.cpm import schedule  # noqa: E402
from schedule_health.xer import apply_baseline, fmt_date, list_projects  # noqa: E402
from schedule_health.report import write_excel  # noqa: E402

ARROW = "→"
MAX_GANTT_ROWS = 6
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def sample_path() -> Path:
    for p in (HERE / "samples" / "riverside-community-center.xer", HERE.parent / "samples" / "riverside-community-center.xer"):
        if p.exists():
            return p
    return HERE / "samples" / "riverside-community-center.xer"


def previous_sample_path() -> Path:
    """November's update of the sample, so the comparison and trend have something to show."""
    return sample_path().with_name("riverside-community-center-2026-11.xer")


def _span(t):
    s = t.actual_start or t.early_start or t.baseline_start
    f = t.actual_finish or t.early_finish or t.baseline_finish or s
    return s, f


def _gantt(check, tasks: dict, data_date: datetime) -> dict | None:
    """Bars for the activities behind one check, with the problem drawn on."""
    items = []
    for r in check.rows[:MAX_GANTT_ROWS]:
        codes = [c.strip() for c in r["code"].split(ARROW)]
        ts = [tasks.get(c) for c in codes]
        if not all(ts):
            continue
        items.append((r, ts))
    if not items:
        return None

    pts = [data_date]
    for r, ts in items:
        for t in ts:
            s, f = _span(t)
            pts += [d for d in (s, f) if d]
            if check.n == 6 and t.total_float and f:
                pts.append(f + timedelta(days=t.total_float * 7 / 5))
            if check.n == 5 and t.constraint_date:
                pts.append(t.constraint_date)
    lo, hi = min(pts), max(pts)
    pad = max((hi - lo) * 0.06, timedelta(days=3))
    lo, hi = lo - pad, hi + pad
    width = (hi - lo).total_seconds() or 1
    x = lambda d: round((d - lo).total_seconds() / width * 100, 2)

    rows = []
    for r, ts in items:
        bars, marks = [], []
        for i, t in enumerate(ts):
            s, f = _span(t)
            if not s:
                continue
            bars.append({"x": x(s), "w": max(1.2, x(f) - x(s)), "bad": check.status == "fail" and (len(ts) == 1 or i == 1)})
        if len(ts) == 1:
            t = ts[0]
            s, f = _span(t)
            d = r["detail"].lower()
            if check.n == 1 and "successor" in d and f:
                marks.append({"type": "openR", "x": x(f)})
            elif check.n == 1 and "predecessor" in d and s:
                marks.append({"type": "openL", "x": x(s)})
            elif check.n == 5 and t.constraint_date:
                marks.append({"type": "pin", "x": x(t.constraint_date)})
            elif check.n == 6 and f:
                marks.append({"type": "tail", "x": x(f), "w": x(f + timedelta(days=t.total_float * 7 / 5)) - x(f)})
        else:
            (p, s_) = ts
            ps, pf = _span(p)
            ss, sf = _span(s_)
            if check.n == 2 and pf and ss:
                marks.append({"type": "lead", "x": x(min(ss, pf)), "w": abs(x(pf) - x(ss))})
            elif check.n == 3 and pf and ss:
                marks.append({"type": "gap", "x": x(min(pf, ss)), "w": abs(x(ss) - x(pf))})
        label = r["code"] if len(ts) == 1 else f"{ts[0].code} {ARROW} {ts[1].code}"
        name = r["name"] if len(ts) == 1 else ts[1].name
        rows.append({"code": label, "name": name, "detail": r["detail"], "bars": bars, "marks": marks})

    ticks, m = [], datetime(lo.year, lo.month, 1)
    while m <= hi:
        if m >= lo:
            ticks.append({"x": x(m), "label": MONTHS[m.month - 1]})
        m = datetime(m.year + (m.month == 12), m.month % 12 + 1, 1)
    if len(ticks) > 6:
        step = -(-len(ticks) // 6)
        ticks = ticks[::step]
    return {"rows": rows, "ticks": ticks, "dd": x(data_date) if lo <= data_date <= hi else None}


KEY = {1: "Red ring: the end with nothing tied to it", 2: "Arrow: the overlap where work starts before its predecessor is done",
       3: "Dashed gap: waiting time with no activity", 5: "Pin: the locked date", 6: "Striped tail: the float",
       9: "Line: the data date"}


USES_BASELINE = (8, 11, 14)


def load(path: str | Path, project_id: str | None = None, baseline: str | None = None):
    """The project in a file, measured against a baseline file when there is one."""
    project = load_xer(Path(path).read_bytes(), project_id)
    info = None
    if baseline and Path(baseline).exists():
        info = dict(apply_baseline(project, load_xer(Path(baseline).read_bytes())), file=Path(baseline).name)
    return project, info


def driving_path(project) -> list[dict]:
    """The chain of activities that sets the finish date, with P6's own dates on each."""
    path = schedule(project).driving_path
    out = []
    for i, t in enumerate(path):
        nxt = path[i + 1] if i + 1 < len(path) else None
        link = next((l for l in t.succs if l.succ is nxt), None) if nxt else None
        s, f = _span(t)
        out.append({"code": t.code, "name": t.name, "wbs": t.wbs, "start": fmt_date(s), "finish": fmt_date(f), "days": t.remaining,
                    "float": t.total_float, "started": t.started, "milestone": t.type in ("TT_Mile", "TT_FinMile"),
                    "constraint": bool(t.constraint and t.constraint != "CS_ALAP"),
                    "link": (link.type + (f" {link.lag:+g} days" if link.lag else "")) if link else ""})
    return out


def analyze(path: str | Path, project_id: str | None = None, baseline: str | None = None) -> dict:
    path = Path(path)
    projects = list_projects(path.read_bytes())
    project, base = load(path, project_id, baseline)
    result = run_checks(project)
    tasks = {t.code: t for t in project.tasks}
    checks = []
    for c in result.checks:
        checks.append({
            "n": c.n, "name": c.name, "status": c.status, "display": c.display, "value": c.value, "unit": c.unit,
            "limit": c.limit, "count": c.count, "total": c.total, "what": c.what, "why": c.why, "fix": c.fix,
            "note": c.note, "rows": c.rows, "gantt": _gantt(c, tasks, project.data_date), "key": KEY.get(c.n, ""),
        })
    s = result.stats
    return {
        "file": path.name, "path": str(path), "project": project.name, "projects": [{"id": i, "name": n} for i, n in projects],
        "project_id": project.id, "codes": sorted(t.code for t in project.tasks), "driving": driving_path(project),
        "baseline": base, "uses_baseline": USES_BASELINE,
        "stats": s, "passed": result.passed, "scored": result.scored, "checks": checks,
    }


def reports_dir() -> Path:
    d = Path(os.environ.get("KEYSTONE_OUT") or Path.home() / "Documents" / "Keystone")
    d.mkdir(parents=True, exist_ok=True)
    return d


def _report_folder(path: Path) -> Path:
    """Next to the schedule, unless it's the bundled sample or that folder can't be written to."""
    try:
        path.resolve().relative_to(HERE.resolve())
        if getattr(sys, "frozen", False):
            return reports_dir()
    except ValueError:
        pass
    if kept_dir() in path.resolve().parents:  # a dropped file: we only have a copy, not the folder it came from
        return reports_dir()
    return path.parent if os.access(path.parent, os.W_OK) else reports_dir()


def save_excel(path: str | Path, project_id: str | None = None, baseline: str | None = None) -> str:
    path = Path(path)
    project, _ = load(path, project_id, baseline)
    result = run_checks(project)
    out = _report_folder(path) / f"{path.stem} health check.xlsx"
    try:
        write_excel(out, project, result, path.name)
    except PermissionError:  # the old report is open in Excel
        out = out.with_name(f"{path.stem} health check (new).xlsx")
        write_excel(out, project, result, path.name)
    return str(out)


# ---- settings kept in the user's app data folder (writable inside a Store package too)
def settings_dir() -> Path:
    base = Path(os.environ.get("APPDATA") or Path.home() / ".config")
    d = base / "Keystone"
    d.mkdir(parents=True, exist_ok=True)
    return d


def kept_dir() -> Path:
    return (settings_dir() / "files").resolve()


def keep_file(name: str, data: bytes) -> Path:
    """Stores a dropped file or baseline, so it can be opened again. Same name with different contents gets its own folder."""
    d = kept_dir() / hashlib.sha1(data, usedforsecurity=False).hexdigest()[:10]
    d.mkdir(parents=True, exist_ok=True)
    p = d / (re.sub(r'[<>:"/\\|?*]+', " ", Path(name).name).strip() or "schedule.xer")
    p.write_bytes(data)
    return p


def load_settings() -> dict:
    try:
        return json.loads((settings_dir() / "settings.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_settings(s: dict) -> None:
    (settings_dir() / "settings.json").write_text(json.dumps(s, indent=2), encoding="utf-8")


def remember(path: str, project: str, activities: int) -> list:
    s = load_settings()
    recent = [r for r in s.get("recent", []) if r.get("path") != path and Path(r.get("path", "")).exists()]
    recent.insert(0, {"path": path, "name": project, "activities": activities})
    s["recent"] = recent[:6]
    save_settings(s)
    return s["recent"]


def system_theme() -> str:
    """Windows light or dark app setting. Anything else counts as dark."""
    if sys.platform != "win32":
        return "dark"
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as k:
            return "light" if winreg.QueryValueEx(k, "AppsUseLightTheme")[0] else "dark"
    except OSError:
        return "dark"


def copy_text(text: str) -> bool:
    """Puts text on the Windows clipboard."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes
    k32, u32 = ctypes.windll.kernel32, ctypes.windll.user32
    k32.GlobalAlloc.restype = wintypes.HGLOBAL
    k32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    k32.GlobalLock.restype = ctypes.c_void_p
    k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    u32.SetClipboardData.restype = wintypes.HANDLE
    u32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    u32.OpenClipboard.argtypes = [wintypes.HWND]
    data = text.encode("utf-16-le") + b"\0\0"
    if not u32.OpenClipboard(None):
        return False
    try:
        u32.EmptyClipboard()
        h = k32.GlobalAlloc(0x0002, len(data))
        p = k32.GlobalLock(h)
        ctypes.memmove(p, data, len(data))
        k32.GlobalUnlock(h)
        u32.SetClipboardData(13, h)
        return True
    finally:
        u32.CloseClipboard()
