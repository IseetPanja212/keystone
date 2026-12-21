"""Working-day critical path engine (Monday to Friday, no holidays). Mirrors js/cpm.js."""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .xer import Project, Task

EPOCH = datetime(2000, 1, 3)  # a Monday


def _weekdays_before(d: datetime) -> int:
    days = (datetime(d.year, d.month, d.day) - EPOCH).days
    weeks, rest = divmod(days, 7)
    return weeks * 5 + min(rest, 5)


def _is_weekday(d: datetime) -> bool:
    return d.weekday() < 5


def start_idx(d: datetime) -> float:
    return _weekdays_before(d) + (0.5 if _is_weekday(d) and d.hour >= 13 else 0)


def finish_idx(d: datetime) -> float:
    if not _is_weekday(d):
        return _weekdays_before(d)
    return _weekdays_before(d) + (0.5 if 0 < d.hour < 13 else 1)


def idx_to_date(idx: float, as_finish: bool = False) -> datetime:
    i = math.ceil(idx - 1e-9)
    if as_finish:
        i = max(0, i - 1)
    weeks, rest = divmod(i, 5)
    return EPOCH + timedelta(days=weeks * 7 + rest, hours=17 if as_finish else 8)


def workdays_between(a: datetime, b: datetime) -> float:
    return finish_idx(b) - finish_idx(a)


@dataclass
class Schedule:
    data_idx: float
    es: dict = field(default_factory=dict)
    ef: dict = field(default_factory=dict)
    ls: dict = field(default_factory=dict)
    lf: dict = field(default_factory=dict)
    tf: dict = field(default_factory=dict)
    finish: float = 0
    order: list = field(default_factory=list)
    in_loop: list = field(default_factory=list)
    driving_path: list = field(default_factory=list)


def _constraints(t: Task):
    return [(c, d) for c, d in ((t.constraint, t.constraint_date), (t.constraint2, t.constraint2_date)) if c and d]


def schedule(project: Project, extra: dict[str, float] | None = None) -> Schedule:
    extra = extra or {}
    dd = start_idx(project.data_date)
    live = [t for t in project.tasks if not t.complete and t.type != "TT_WBS"]
    is_live = {t.id for t in live}

    def dur(t: Task) -> float:
        base = 0 if t.type in ("TT_Mile", "TT_FinMile") else max(0, t.remaining)
        return base + extra.get(t.id, 0)

    s = Schedule(data_idx=dd)
    driver: dict[str, Task] = {}

    indeg = {t.id: 0 for t in live}
    for t in live:
        for l in t.preds:
            if l.pred and l.pred.id in is_live:
                indeg[t.id] += 1
    queue = [t for t in live if indeg[t.id] == 0]
    order: list[Task] = []
    while queue:
        t = queue.pop(0)
        order.append(t)
        for l in t.succs:
            if l.succ and l.succ.id in is_live:
                indeg[l.succ.id] -= 1
                if indeg[l.succ.id] == 0:
                    queue.append(l.succ)
    ordered = {t.id for t in order}
    s.in_loop = [t for t in live if t.id not in ordered]

    for t in order:
        d = dur(t)
        start, driven_by = dd, None
        if t.started:
            s.es[t.id] = start_idx(t.actual_start) if t.actual_start else dd
            s.ef[t.id] = dd + d
            continue
        for l in t.preds:
            p = l.pred
            if not p:
                continue
            if p.complete:
                p_es = start_idx(p.actual_start) if p.actual_start else dd
                p_ef = finish_idx(p.actual_finish) if p.actual_finish else dd
            elif p.id in is_live and p.id in s.ef:
                p_es, p_ef = s.es[p.id], s.ef[p.id]
            else:
                continue
            v = {"FS": p_ef + l.lag, "SS": p_es + l.lag, "FF": p_ef + l.lag - d}.get(l.type, p_es + l.lag - d)
            if v > start + 1e-9:
                start, driven_by = v, p
        for ctype, cdate in _constraints(t):
            before = start
            if ctype == "CS_MSOA":
                start = max(start, start_idx(cdate))
            if ctype == "CS_MEOA":
                start = max(start, finish_idx(cdate) - d)
            if ctype == "CS_MSO":  # "Start on": on-or-after going forward
                start = max(start, start_idx(cdate))
            if ctype == "CS_MEO":
                start = max(start, finish_idx(cdate) - d)
            if ctype == "CS_MANDSTART":  # mandatory constraints override logic
                start = max(dd, start_idx(cdate))
            if ctype == "CS_MANDFIN":
                start = max(dd, finish_idx(cdate) - d)
            if start != before:
                driven_by = None
        if driven_by and driven_by.id in is_live:
            driver[t.id] = driven_by
        s.es[t.id] = start
        s.ef[t.id] = start + d

    s.finish = max([dd] + [s.ef[t.id] for t in order])
    late_finish = finish_idx(project.must_finish_by) if project.must_finish_by else s.finish

    for t in reversed(order):
        d = dur(t)
        late = late_finish
        for l in t.succs:
            sc = l.succ
            if not sc or sc.id not in is_live or sc.id not in s.lf:
                continue
            sd = dur(sc)
            s_ls, s_lf = s.lf[sc.id] - sd, s.lf[sc.id]
            v = {"FS": s_ls - l.lag, "SS": s_ls - l.lag + d, "FF": s_lf - l.lag}.get(l.type, s_lf - l.lag + d)
            late = min(late, v)
        for ctype, cdate in _constraints(t):
            if ctype in ("CS_MEOB", "CS_MEO"):
                late = min(late, finish_idx(cdate))
            if ctype in ("CS_MSOB", "CS_MSO"):
                late = min(late, start_idx(cdate) + d)
            if ctype == "CS_MANDSTART":
                late = start_idx(cdate) + d
            if ctype == "CS_MANDFIN":
                late = finish_idx(cdate)
        s.lf[t.id] = late
        s.ls[t.id] = late - d

    s.tf = {t.id: math.floor((s.lf[t.id] - s.ef[t.id]) * 100 + 0.5) / 100 for t in order}
    s.order = order

    last = None
    for t in order:
        if last is None or s.ef[t.id] > s.ef[last.id]:
            last = t
    path, t = [], last
    while t:
        path.insert(0, t)
        t = driver.get(t.id)
    s.driving_path = path
    return s


@dataclass
class CPTest:
    ran: bool
    reason: str = ""
    task: Task | None = None
    first: Task | None = None
    continuous: bool = True
    delay: float = 600
    moved: float = 0
    passed: bool = False
    in_loop: list = field(default_factory=list)


def critical_path_test(project: Project, delay: float = 600) -> CPTest:
    base = schedule(project)
    if not base.order:
        return CPTest(ran=False, reason="No incomplete activities to test.")
    path = [t for t in base.driving_path if t.type != "TT_LOE"]
    pick = (next((t for t in path if not t.started and t.type not in ("TT_Mile", "TT_FinMile")), None)
            or next((t for t in path if not t.started), None) or path[0])
    after = schedule(project, {pick.id: delay})
    moved = math.floor((after.finish - base.finish) * 100 + 0.5) / 100
    first = path[0]
    continuous = first.started or base.es[first.id] <= base.data_idx + 0.5
    return CPTest(ran=True, task=pick, first=first, continuous=continuous, delay=delay, moved=moved,
                  passed=continuous and abs(moved - delay) < 0.5, in_loop=base.in_loop)
