"""Read a Primavera P6 .xer export into a project model.

Mirrors js/xer.js so the Python tool and the web page give the same answers.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

TASK_TYPES = {
    "TT_Task": "Task dependent", "TT_Rsrc": "Resource dependent", "TT_Mile": "Start milestone",
    "TT_FinMile": "Finish milestone", "TT_LOE": "Level of effort", "TT_WBS": "WBS summary",
}
CONSTRAINTS = {
    "CS_ALAP": "As late as possible", "CS_MSO": "Start on", "CS_MSOA": "Start on or after", "CS_MSOB": "Start on or before",
    "CS_MEO": "Finish on", "CS_MEOA": "Finish on or after", "CS_MEOB": "Finish on or before",
    "CS_MANDSTART": "Mandatory start", "CS_MANDFIN": "Mandatory finish",
}
HARD = {"CS_MSO", "CS_MSOB", "CS_MEO", "CS_MEOB", "CS_MANDSTART", "CS_MANDFIN"}
REL = {"PR_FS": "FS", "PR_SS": "SS", "PR_FF": "FF", "PR_SF": "SF"}

_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?")


def parse_date(value: str | None) -> datetime | None:
    m = _DATE.match((value or "").strip())
    if not m:
        return None
    y, mo, d, h, mi = m.groups()
    return datetime(int(y), int(mo), int(d), int(h or 0), int(mi or 0))


def fmt_date(d: datetime | None) -> str:
    return d.strftime("%Y-%m-%d") if d else ""


def _num(v) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def decode(data: bytes) -> str:
    try:
        return data.decode("utf-8").lstrip("\ufeff")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")  # what P6 normally writes


def parse_tables(text: str) -> tuple[dict, dict[str, list[dict]]]:
    tables: dict[str, list[dict]] = {}
    header: dict | None = None
    current = fields = None
    for raw in re.split(r"\r?\n", text):  # not splitlines(), which also breaks on characters that can sit inside notes
        if not raw:
            continue
        parts = raw.split("\t")
        tag = parts[0]
        if tag == "ERMHDR":
            header = {"version": parts[1] if len(parts) > 1 else "", "export_date": parts[2] if len(parts) > 2 else ""}
        elif tag == "%T":
            current, fields = parts[1], None
            tables[current] = []
        elif tag == "%F":
            fields = parts[1:]
        elif tag == "%R" and current and fields:
            vals = parts[1:]
            tables[current].append({f: (vals[i] if i < len(vals) else "") for i, f in enumerate(fields)})
        elif tag == "%E":
            break
    if header is None and "TASK" not in tables:
        raise ValueError("This doesn't look like a P6 .xer file.")
    for t in ("PROJECT", "TASK"):
        if not tables.get(t):
            raise ValueError(f"The file has no {t} table, so there's nothing to check.")
    return header or {}, tables


@dataclass(eq=False)
class Link:
    id: str
    pred: "Task | None"
    succ: "Task | None"
    type: str
    lag: float


@dataclass(eq=False)
class Task:
    id: str
    code: str
    name: str
    wbs: str
    type: str
    status: str
    day_hours: float
    total_float: float | None
    remaining: float
    baseline_dur: float
    constraint: str
    constraint_date: datetime | None
    constraint2: str
    constraint2_date: datetime | None
    actual_start: datetime | None
    actual_finish: datetime | None
    early_start: datetime | None
    early_finish: datetime | None
    baseline_start: datetime | None
    baseline_finish: datetime | None
    has_resource: bool
    preds: list[Link] = field(default_factory=list)
    succs: list[Link] = field(default_factory=list)

    @property
    def complete(self) -> bool:
        return self.status == "TK_Complete"

    @property
    def started(self) -> bool:
        return self.status == "TK_Active"


@dataclass
class Project:
    id: str
    name: str
    data_date: datetime
    planned_start: datetime | None
    must_finish_by: datetime | None
    forecast_finish: datetime | None
    tasks: list[Task]
    links: list[Link]


def _r2(x: float) -> float:
    """Round to 2 decimals the way JavaScript's Math.round does (halves go up)."""
    return math.floor(x * 100 + 0.5) / 100


def build_project(tables: dict, proj_id: str | None = None) -> Project:
    projects = [p for p in tables["PROJECT"] if p.get("project_flag") != "N"] or tables["PROJECT"]
    proj = next((p for p in projects if p.get("proj_id") == proj_id), projects[0])
    pid = proj["proj_id"]

    calendars = {c["clndr_id"]: (_num(c.get("day_hr_cnt")) or 8.0) for c in tables.get("CALENDAR", [])}
    wbs = {w["wbs_id"]: (w.get("wbs_name") or w.get("wbs_short_name") or "") for w in tables.get("PROJWBS", []) if w.get("proj_id") == pid}
    with_res = {r["task_id"] for r in tables.get("TASKRSRC", []) if r.get("proj_id") == pid}

    tasks: list[Task] = []
    for t in tables["TASK"]:
        if t.get("proj_id") != pid:
            continue
        dh = calendars.get(t.get("clndr_id"), 8.0)
        days = lambda h: _r2(_num(h) / dh)
        tasks.append(Task(
            id=t["task_id"], code=t.get("task_code", ""), name=t.get("task_name", ""), wbs=wbs.get(t.get("wbs_id"), ""),
            type=t.get("task_type", ""), status=t.get("status_code", ""), day_hours=dh,
            total_float=None if t.get("total_float_hr_cnt", "") == "" else days(t["total_float_hr_cnt"]),
            remaining=days(t.get("remain_drtn_hr_cnt")), baseline_dur=days(t.get("target_drtn_hr_cnt")),
            constraint=t.get("cstr_type", ""), constraint_date=parse_date(t.get("cstr_date")),
            constraint2=t.get("cstr_type2", ""), constraint2_date=parse_date(t.get("cstr_date2")),
            actual_start=parse_date(t.get("act_start_date")), actual_finish=parse_date(t.get("act_end_date")),
            early_start=parse_date(t.get("early_start_date")) or parse_date(t.get("restart_date")),
            early_finish=parse_date(t.get("early_end_date")) or parse_date(t.get("reend_date")),
            baseline_start=parse_date(t.get("target_start_date")), baseline_finish=parse_date(t.get("target_end_date")),
            has_resource=t["task_id"] in with_res,
        ))
    by_id = {t.id: t for t in tasks}

    links: list[Link] = []
    for r in tables.get("TASKPRED", []):
        succ, pred = by_id.get(r.get("task_id")), by_id.get(r.get("pred_task_id"))
        if not succ and not pred:
            continue
        dh = (succ or pred).day_hours or 8.0
        link = Link(id=r.get("task_pred_id", ""), pred=pred, succ=succ, type=REL.get(r.get("pred_type"), "FS"), lag=_r2(_num(r.get("lag_hr_cnt")) / dh))
        links.append(link)
        if succ:
            succ.preds.append(link)
        if pred:
            pred.succs.append(link)

    dates = [d for d in (parse_date(proj.get("last_recalc_date")), parse_date(proj.get("plan_start_date"))) if d]
    if not dates:
        raise ValueError("The project has no data date.")
    return Project(
        id=pid, name=proj.get("proj_short_name", ""), data_date=max(dates),
        planned_start=parse_date(proj.get("plan_start_date")), must_finish_by=parse_date(proj.get("plan_end_date")),
        forecast_finish=parse_date(proj.get("scd_end_date")), tasks=tasks, links=links,
    )


def load_xer(path_or_bytes: str | Path | bytes, proj_id: str | None = None) -> Project:
    data = path_or_bytes if isinstance(path_or_bytes, bytes) else Path(path_or_bytes).read_bytes()
    _, tables = parse_tables(decode(data))
    return build_project(tables, proj_id)


def apply_baseline(project: Project, base: Project) -> dict:
    """Swaps the planned dates in an update for those of a real baseline, matched on activity ID.

    An .xer export never carries baselines, only the update's own planned dates, and those move."""
    by_code = {t.code: t for t in base.tasks}
    matched = 0
    for t in project.tasks:
        b = by_code.get(t.code)
        if b:
            matched += 1
            t.baseline_start = b.actual_start or b.early_start or b.baseline_start
            t.baseline_finish = b.actual_finish or b.early_finish or b.baseline_finish
            t.baseline_dur = b.baseline_dur or t.baseline_dur
        else:
            t.baseline_start = t.baseline_finish = None
    now = {t.code for t in project.tasks}
    skip = ("TT_WBS", "TT_LOE")
    finish = base.forecast_finish or max((d for t in base.tasks if (d := t.early_finish or t.baseline_finish)), default=None)
    return {"matched": matched, "added": sum(t.code not in by_code and t.type not in skip for t in project.tasks),
            "dropped": sorted(c for c, t in by_code.items() if c not in now and t.type not in skip), "finish": fmt_date(finish)}


def list_projects(path_or_bytes: str | Path | bytes) -> list[tuple[str, str]]:
    data = path_or_bytes if isinstance(path_or_bytes, bytes) else Path(path_or_bytes).read_bytes()
    _, tables = parse_tables(decode(data))
    return [(p["proj_id"], p.get("proj_short_name", "")) for p in tables["PROJECT"] if p.get("project_flag") != "N"]
