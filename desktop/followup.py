"""What a scheduler does after the health check: compare with last month, track the trend,
send each area its fix list and write the review for the monthly report.

Plain functions on Keystone's analysis results, so they can be tested without a window.
"""
from __future__ import annotations

import re
from datetime import date
from pathlib import Path

import core
from schedule_health import load_xer

MONTHS = "January February March April May June July August September October November December".split()


def _d(s: str | None) -> date | None:
    try:
        return date.fromisoformat(str(s)[:10]) if s else None
    except ValueError:
        return None


def nice(s: str | None) -> str:
    d = _d(s)
    return f"{d.day} {MONTHS[d.month - 1][:3]} {d.year}" if d else ""


def month_of(s: str | None) -> str:
    d = _d(s)
    return f"{MONTHS[d.month - 1]} {d.year}" if d else "this"


def plural(n: int, word: str, many: str | None = None) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {many or word + 's'}"


def problems(a: dict) -> dict[int, dict[str, dict]]:
    """For each failing check, the flagged rows keyed by activity code (or pair of codes)."""
    return {c["n"]: {r["code"]: r for r in c["rows"]} for c in a["checks"] if c["status"] == "fail"}


# ---------- this update against the last one
def compare(new: dict, old: dict) -> dict:
    """What got fixed, what's new and how far the finish moved between two analyses of the same project."""
    pn, po = problems(new), problems(old)
    checks, fixed_n, new_n = [], 0, 0
    for c in new["checks"]:
        oc = next((x for x in old["checks"] if x["n"] == c["n"]), None)
        if c["n"] in (12, 13, 14):  # whole-schedule checks with no list of activities to compare
            continue
        was, now = po.get(c["n"], {}), pn.get(c["n"], {})
        fixed = [{"code": k, "name": r["name"]} for k, r in was.items() if k not in now]
        added = [{"code": k, "name": r["name"], "detail": r["detail"]} for k, r in now.items() if k not in was]
        if c["n"] == 4:  # relationship types is a share of all links, not a list of faults
            fixed, added = [], []
        fixed_n += len(fixed)
        new_n += len(added)
        checks.append({"n": c["n"], "name": c["name"], "was": oc["display"] if oc else "", "now": c["display"],
                       "was_status": oc["status"] if oc else "", "now_status": c["status"], "fixed": fixed, "new": added})

    so, sn = old["stats"], new["stats"]
    fo, fn = _d(so.get("forecast_finish")), _d(sn.get("forecast_finish"))
    must = _d(sn.get("must_finish_by"))
    moved = (fn - fo).days if fo and fn else None

    # activities: finished since, and the biggest moves in forecast finish
    told = {t.code: t for t in load_xer(Path(old["path"]).read_bytes(), old["project_id"]).tasks}
    tnew = load_xer(Path(new["path"]).read_bytes(), new["project_id"]).tasks
    was_path, now_path = [t["code"] for t in old["driving"]], [t["code"] for t in new["driving"]]
    finished = {t.code for t in tnew if t.actual_finish}
    done = [t for t in tnew if t.actual_finish and t.code in told and not told[t.code].actual_finish]
    slips = []
    for t in tnew:
        o = told.get(t.code)
        if not o or t.actual_finish:
            continue
        a, b = o.early_finish, t.early_finish
        if a and b and (b - a).days >= 3:
            slips.append({"code": t.code, "name": t.name, "days": (b - a).days, "now": b.strftime("%Y-%m-%d")})
    slips.sort(key=lambda x: -x["days"])
    added = sorted(set(t.code for t in tnew) - set(told))
    removed = sorted(set(told) - set(t.code for t in tnew))
    return {
        "old": {"file": old["file"], "data_date": so.get("data_date"), "passed": old["passed"], "finish": so.get("forecast_finish")},
        "new": {"file": new["file"], "data_date": sn.get("data_date"), "passed": new["passed"], "finish": sn.get("forecast_finish")},
        "scored": new["scored"], "moved": moved, "margin": (must - fn).days if must and fn else None, "must": sn.get("must_finish_by"),
        "fixed": fixed_n, "added": new_n, "checks": checks, "done": len(done), "slips": slips[:6],
        "path_joined": [{"code": t["code"], "name": t["name"]} for t in new["driving"] if t["code"] not in was_path],
        "path_left": [{"code": t["code"], "name": t["name"]} for t in old["driving"] if t["code"] not in now_path and t["code"] not in finished],
        "activities_added": added, "activities_removed": removed,
    }


# ---------- the same project over several updates
def snapshot(a: dict) -> dict:
    return {"path": a["path"], "file": a["file"], "project": a["project"], "project_id": a["project_id"], "data_date": a["stats"].get("data_date"),
            "finish": a["stats"].get("forecast_finish"), "must": a["stats"].get("must_finish_by"), "passed": a["passed"],
            "scored": a["scored"], "counts": {str(c["n"]): c["count"] for c in a["checks"]},
            "status": {str(c["n"]): c["status"] for c in a["checks"]}}


def same_project(a: list[str], b: list[str]) -> bool:
    """Whether two files are updates of one project, going by activity IDs.

    P6 won't let two projects share a project ID, so each monthly copy has a new one. Activity IDs carry over."""
    A, B = set(a), set(b)
    return bool(A and B) and len(A & B) / min(len(A), len(B)) >= 0.5


def key_for(a: dict, s: dict) -> str:
    """The name this project's history is kept under: the first one Keystone saw it with."""
    codes = s.setdefault("codes", {})
    if a["project"] in codes and same_project(codes[a["project"]], a["codes"]):
        return a["project"]
    best = max(codes, key=lambda k: len(set(codes[k]) & set(a["codes"])), default=None)
    if best and same_project(codes[best], a["codes"]):
        return best
    name, n = a["project"], 2
    while name in codes:  # a different project that happens to have the same name
        name, n = f"{a['project']} ({n})", n + 1
    return name


def remember(a: dict) -> list[dict]:
    """Adds this update to the project's history (one entry per data date) and returns the history, oldest first."""
    s = core.load_settings()
    hist = s.setdefault("history", {})
    key = key_for(a, s)
    s["codes"][key] = a["codes"]
    rows = [r for r in hist.get(key, []) if r["data_date"] != a["stats"].get("data_date")]
    rows.append(snapshot(a))
    rows.sort(key=lambda r: r["data_date"] or "")
    hist[key] = rows[-24:]
    core.save_settings(s)
    return hist[key]


def history(a: dict) -> list[dict]:
    s = core.load_settings()
    rows = s.get("history", {}).get(key_for(a, s), [])
    return [r for r in rows if Path(r["path"]).exists()]


def previous(a: dict) -> dict | None:
    """The latest earlier update of the same project that Keystone has seen and can still open."""
    dd = a["stats"].get("data_date") or ""
    earlier = [r for r in history(a) if (r["data_date"] or "") < dd]
    return earlier[-1] if earlier else None


def trend(rows: list[dict], checks: list[dict]) -> dict:
    """Each check's count across updates, and the forecast finish against the deadline."""
    names = {str(c["n"]): c["name"] for c in checks}
    lines = []
    for n, name in names.items():
        vals = [r["counts"].get(n) for r in rows]
        sts = [r["status"].get(n) for r in rows]
        if all(st in ("na", None) for st in sts):
            continue
        direction = ""
        if len(vals) > 1 and vals[0] is not None and vals[-1] is not None and n not in ("12", "13", "14", "4"):
            direction = "better" if vals[-1] < vals[0] else "worse" if vals[-1] > vals[0] else "same"
        lines.append({"n": int(n), "name": name, "values": vals, "status": sts, "direction": direction})
    return {"updates": [{"data_date": r["data_date"], "file": r["file"], "finish": r["finish"], "must": r["must"],
                         "passed": r["passed"], "scored": r["scored"]} for r in rows], "checks": lines}


# ---------- fix lists for each part of the project
def fix_lists(a: dict) -> list[dict]:
    """Failing-check activities grouped by WBS area, so each area's lead gets only their list."""
    areas: dict[str, list[dict]] = {}
    for c in a["checks"]:
        if c["status"] != "fail" or c["n"] in (4, 12, 13, 14):
            continue
        for r in c["rows"]:
            areas.setdefault(r.get("wbs") or "No WBS", []).append(
                {"code": r["code"], "name": r["name"], "check": c["name"], "n": c["n"], "detail": r["detail"], "fix": c["fix"]})
    return [{"area": k, "items": v} for k, v in sorted(areas.items(), key=lambda kv: -len(kv[1]))]


def fix_text(project: str, area: dict, data_date: str | None) -> str:
    lines = [f"{project}: schedule fixes for {area['area']}", f"From the update with data date {nice(data_date)}.", ""]
    by: dict[str, list[dict]] = {}
    for it in area["items"]:
        by.setdefault(it["check"], []).append(it)
    for check, items in by.items():
        lines.append(f"{check}. {items[0]['fix']}")
        lines.extend(f"  - {i['code']} {i['name']}: {i['detail']}" for i in items)
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def save_fix_lists(a: dict) -> str:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    wb = Workbook()
    ws = wb.active
    ws.title = "By area"
    areas = fix_lists(a)
    head = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F3A5F")
    ws.append(["Area", "Activities to fix"])
    for ar in areas:
        ws.append([ar["area"], len(ar["items"])])
    used = {"By area"}
    for ar in areas:
        title = re.sub(r"[\[\]:*?/\\]", " ", ar["area"])[:31].strip() or "Area"
        while title in used:
            title = title[:28] + f" {len(used)}"
        used.add(title)
        s = wb.create_sheet(title)
        s.append(["Activity", "Name", "Check", "What's wrong", "How to fix it"])
        for it in ar["items"]:
            s.append([it["code"], it["name"], it["check"], it["detail"], it["fix"]])
        for k, w in enumerate([18, 36, 22, 36, 60]):
            s.column_dimensions[chr(65 + k)].width = w
        for row in s.iter_rows(min_row=2):
            for c in row:
                c.alignment = Alignment(wrap_text=True, vertical="top")
        s.freeze_panes = "A2"
    for sheet in wb.worksheets:
        for row in sheet.iter_rows():
            for c in row:
                if c.data_type == "f":  # text that starts with "=" is not a formula
                    c.data_type = "s"
        for c in sheet[1]:
            c.font, c.fill = head
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 40, 18
    path = Path(a["path"])
    out = core._report_folder(path) / f"{path.stem} fix lists.xlsx"
    try:
        wb.save(out)
    except PermissionError:
        out = out.with_name(f"{path.stem} fix lists (new).xlsx")
        wb.save(out)
    return str(out)


# ---------- the written review for the monthly report
def review(a: dict, cmp: dict | None = None) -> str:
    s = a["stats"]
    fails = [c for c in a["checks"] if c["status"] == "fail"]
    month = month_of(s.get("data_date"))
    p1 = [f"The {month} update of {a['project']} (data date {nice(s.get('data_date'))}, {s['activities']} activities) passes "
          f"{a['passed']} of {a['scored']} DCMA checks."]
    fin, must = _d(s.get("forecast_finish")), _d(s.get("must_finish_by"))
    if fin and must:
        gap = (must - fin).days
        p1.append(f"It forecasts finishing on {nice(s['forecast_finish'])}, " +
                  (f"{plural(gap, 'day')} inside the {nice(s['must_finish_by'])} deadline." if gap >= 0
                   else f"{plural(-gap, 'day')} after the {nice(s['must_finish_by'])} deadline."))
    elif fin:
        p1.append(f"It forecasts finishing on {nice(s['forecast_finish'])}.")
    b = a.get("baseline")
    if b and fin and _d(b.get("finish")):
        gap = (fin - _d(b["finish"])).days
        p1.append("That is " + ("the same day as the baseline." if not gap else f"{plural(abs(gap), 'day')} {'later' if gap > 0 else 'earlier'} than the baseline finish of {nice(b['finish'])}."))
    if cmp:
        mv = cmp["moved"]
        p1.append(f"Since the {month_of(cmp['old']['data_date'])} update, the forecast finish has " +
                  ("not moved" if not mv else f"moved {plural(abs(mv), 'day')} {'later' if mv > 0 else 'earlier'}") +
                  f", {plural(cmp['done'], 'activity', 'activities')} finished, {cmp['fixed']} flagged "
                  f"{'item was' if cmp['fixed'] == 1 else 'items were'} fixed and {cmp['added']} new "
                  f"{'one appeared' if cmp['added'] == 1 else 'ones appeared'}.")
    paras = [" ".join(p1)]
    if fails:
        def badness(c):
            r = (c["count"] or 0) / c["total"] if c.get("total") else 0
            return 1.0 if c["n"] in (2, 9) else (0.9 - r if c["n"] == 4 else r)
        worst = sorted(fails, key=lambda c: -badness(c))
        parts = [f"{c['name'].split(' (')[0].lower()} ({c['display']} against a target of {c['limit']})" for c in worst[:4]]
        paras.append("The main problems are " + ", ".join(parts[:-1]) + (" and " if len(parts) > 1 else "") + parts[-1] + ".")
        areas = fix_lists(a)
        if areas:
            top = areas[0]
            paras.append(f"Most of the fixes sit in {top['area']} ({plural(len(top['items']), 'item')}). "
                         "Each area has its own fix list, and fixing the open ends and hard constraints first will make the float "
                         "and critical path results more reliable.")
    else:
        paras.append("No check fails, so the logic, constraints and dates can be relied on for this update's forecast.")
    drive = [t for t in a.get("driving", []) if not t["milestone"]]
    if drive:
        names = [t["name"] for t in drive[:3]]
        paras.append(f"The finish is driven by a chain of {plural(len(drive), 'activity', 'activities')}, starting with "
                     + (", then ".join(names)) + (", and so on." if len(drive) > 3 else "."))
    if not b:
        paras.append("Baseline figures use the planned dates in the update, because P6 exports don't include baselines.")
    return "\n\n".join(paras)
