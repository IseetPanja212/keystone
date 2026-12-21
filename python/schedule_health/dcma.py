"""The DCMA 14-point checks. Mirrors js/dcma.js; tests/test_parity.py keeps the two in step."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from .cpm import critical_path_test, workdays_between
from .xer import CONSTRAINTS, HARD, Project, Task, fmt_date

ARROW = "\u2192"


def pct(a: float, b: float) -> float:
    return math.floor((a / b) * 1000 + 0.5) / 10 if b else 0


def f1(n: float) -> str:
    return f"{math.floor(n * 10 + 0.5) / 10:.1f}"


def _day(d):
    return d.date() if d else None


def _counted(t: Task) -> bool:
    return t.type not in ("TT_WBS", "TT_LOE")


def _is_milestone(t: Task) -> bool:
    return t.type in ("TT_Mile", "TT_FinMile")


def _row(t: Task, detail: str) -> dict:
    return {"code": t.code, "name": t.name, "wbs": t.wbs, "detail": detail}


def _link_row(l, detail: str) -> dict:
    p, s = l.pred, l.succ
    return {
        "code": f"{p.code if p else '(other project)'} {ARROW} {s.code if s else '(other project)'}",
        "name": f"{p.name if p else ''} {ARROW} {s.name if s else ''}",
        "wbs": (s.wbs if s else "") or (p.wbs if p else ""),
        "detail": detail,
    }


@dataclass
class Check:
    n: int
    name: str
    status: str
    value: float
    unit: str
    limit: str
    count: int
    total: int
    what: str
    why: str
    fix: str
    rows: list = field(default_factory=list)
    note: str = ""

    @property
    def display(self) -> str:
        if self.status == "na":
            return "Not enough data"
        if self.n == 12:
            return f"{self.value:g} of 600 days"
        if self.n in (13, 14):
            return f"{self.value:.2f}"
        return f"{self.value:g}{self.unit}"


@dataclass
class Result:
    checks: list[Check]
    passed: int
    scored: int
    stats: dict


def run_checks(project: Project) -> Result:
    dd = project.data_date
    dd_day = dd.date()
    incomplete = [t for t in project.tasks if _counted(t) and not t.complete]
    links = [l for l in project.links if l.succ and not l.succ.complete and _counted(l.succ) and (not l.pred or _counted(l.pred))]
    checks: list[Check] = []
    add = checks.append
    status = lambda ok: "pass" if ok else "fail"

    # 1. Logic
    no_pred = [t for t in incomplete if not t.preds]
    no_succ = [t for t in incomplete if not t.succs]
    key = lambda t: t.early_start.timestamp() if t.early_start else 0
    starts = sorted([t for t in no_pred if t.type == "TT_Mile"], key=key)
    finishes = sorted([t for t in no_succ if t.type == "TT_FinMile"], key=lambda t: -key(t))
    open_start, open_finish = (starts[0] if starts else None), (finishes[0] if finishes else None)
    missing: dict[Task, list[str]] = {}
    for t in no_pred:
        if t is not open_start:
            missing[t] = ["No predecessor"]
    for t in no_succ:
        if t is not open_finish:
            missing.setdefault(t, []).append("No successor")
    v = pct(len(missing), len(incomplete))
    add(Check(1, "Logic", status(v <= 5), v, "%", "5% or less", len(missing), len(incomplete),
              "Incomplete activities missing a predecessor or a successor.",
              "An activity with an open end can slip without moving anything else, so the schedule hides the delay. Float and the critical path stop meaning anything.",
              "Tie each listed activity to the work it really depends on and the work that depends on it. The project start and finish milestones are allowed one open end each and are left out of the count.",
              [_row(t, ", ".join(w)) for t, w in missing.items()]))

    # 2. Leads
    leads = [l for l in links if l.lag < 0]
    add(Check(2, "Leads (negative lag)", status(not leads), len(leads), "", "0", len(leads), len(links),
              "Relationships with a negative lag.",
              "A lead lets a successor start before its predecessor finishes, which can schedule work earlier than is possible and hides the real overlap.",
              "Split the predecessor into two activities so the overlap is shown with normal logic, or use a start-to-start link with a positive lag.",
              [_link_row(l, f"{l.type} lag {f1(l.lag)} days") for l in leads]))

    # 3. Lags
    lags = [l for l in links if l.lag > 0]
    v = pct(len(lags), len(links))
    add(Check(3, "Lags", status(v <= 5), v, "%", "5% or less", len(lags), len(links),
              "Relationships with a positive lag.",
              "Lags are waiting time nobody can see or manage, such as curing or approvals. They're easy to forget when the schedule changes.",
              'Replace long or important lags with a real activity, for example "Concrete curing, 7 days", so the wait is visible and can be tracked.',
              [_link_row(l, f"{l.type} +{f1(l.lag)} days") for l in lags]))

    # 4. Relationship types
    non_fs = [l for l in links if l.type != "FS"]
    fs = pct(len(links) - len(non_fs), len(links)) if links else 100
    add(Check(4, "Relationship types", status(fs >= 90), fs, "% FS", "90% or more finish-to-start", len(links) - len(non_fs), len(links),
              "Share of relationships that are finish-to-start.",
              "Finish-to-start logic is the easiest to follow and to status. Start-to-finish links are rarely right and usually a sign of a workaround.",
              "Check each non finish-to-start link. Keep the ones that reflect real overlapping work and change the rest. Remove start-to-finish links unless you can explain them.",
              [_link_row(l, "SF (rarely valid)" if l.type == "SF" else l.type) for l in non_fs]))

    # 5. Hard constraints
    hard = [t for t in incomplete if t.constraint in HARD or t.constraint2 in HARD]
    ctext = lambda t: "; ".join(f"{CONSTRAINTS[c]} {fmt_date(d)}" for c, d in ((t.constraint, t.constraint_date), (t.constraint2, t.constraint2_date)) if c in HARD)
    v = pct(len(hard), len(incomplete))
    add(Check(5, "Hard constraints", status(v <= 5), v, "%", "5% or less", len(hard), len(incomplete),
              "Incomplete activities with a constraint that fixes their dates (Start on, Finish on, on or before, or Mandatory).",
              "Hard constraints override logic. They stop delays from flowing through the schedule and are the most common cause of negative float.",
              'Replace each one with logic. If a date really is fixed by the contract, use a milestone with a soft "on or after" constraint or a project deadline instead.',
              [_row(t, ctext(t)) for t in hard]))

    # 6. High float
    with_float = [t for t in incomplete if t.total_float is not None]
    high = sorted([t for t in with_float if t.total_float > 44], key=lambda t: -t.total_float)
    v = pct(len(high), len(incomplete))
    add(Check(6, "High float", status(v <= 5), v, "%", "5% or less", len(high), len(incomplete),
              "Incomplete activities with more than 44 working days of total float.",
              "Very high float usually means a missing successor. The activity looks like it can slip for months when it really can't.",
              "Look at what each activity feeds. Usually a successor link is missing or tied to the wrong activity.",
              [_row(t, f"{f1(t.total_float)} days float") for t in high]))

    # 7. Negative float
    neg = sorted([t for t in with_float if t.total_float < 0], key=lambda t: t.total_float)
    add(Check(7, "Negative float", status(not neg), len(neg), "", "0", len(neg), len(incomplete),
              "Incomplete activities with less than zero total float.",
              "Negative float means the schedule cannot meet a date it has been told to meet. The project is forecast late against a constraint or deadline.",
              "Find the constraint or deadline causing it (check 5 lists hard constraints). Then either recover time on the path with a documented plan, or show the real forecast date.",
              [_row(t, f"{f1(t.total_float)} days float") for t in neg]))

    # 8. High duration
    with_dur = [t for t in incomplete if not _is_milestone(t)]
    length = lambda t: t.baseline_dur or t.remaining
    long_ = sorted([t for t in with_dur if length(t) > 44], key=lambda t: -length(t))
    v = pct(len(long_), len(with_dur))
    add(Check(8, "High duration", status(v <= 5), v, "%", "5% or less", len(long_), len(with_dur),
              "Incomplete activities with a baseline duration over 44 working days.",
              "Long activities are hard to status honestly and hide what is really happening inside them.",
              "Break each one into shorter activities with their own logic, ideally a month or less each.",
              [_row(t, f"{f1(length(t))} days") for t in long_]))

    # 9. Invalid dates
    counted = [t for t in project.tasks if _counted(t)]
    invalid = []
    for t in counted:
        if t.actual_start and _day(t.actual_start) > dd_day:
            invalid.append(_row(t, f"Actual start {fmt_date(t.actual_start)} is after the data date"))
        elif t.actual_finish and _day(t.actual_finish) > dd_day:
            invalid.append(_row(t, f"Actual finish {fmt_date(t.actual_finish)} is after the data date"))
        elif not t.complete and not t.started and t.early_start and _day(t.early_start) < dd_day:
            invalid.append(_row(t, f"Forecast start {fmt_date(t.early_start)} is before the data date"))
        elif not t.complete and t.early_finish and _day(t.early_finish) < dd_day:
            invalid.append(_row(t, f"Forecast finish {fmt_date(t.early_finish)} is before the data date"))
    add(Check(9, "Invalid dates", status(not invalid), len(invalid), "", "0", len(invalid), len(counted),
              "Actual dates in the future, or forecast dates in the past, compared with the data date.",
              "Work can't have actually happened after the data date, and work that hasn't happened can't be forecast before it. Either way the update is wrong.",
              "Correct the actual dates, or reschedule (F9 in P6) so forecast dates move past the data date.", invalid))

    # 10. Resources
    need = [t for t in with_dur if t.remaining > 0]
    no_res = [t for t in need if not t.has_resource]
    any_res = any(t.has_resource for t in project.tasks)
    add(Check(10, "Resources", "info", pct(len(no_res), len(need)), "%", "Reported only", len(no_res), len(need),
              "Incomplete activities with remaining duration and no resource or cost assigned.",
              "If the schedule is used for cost or earned value, unloaded activities leave gaps in the budget and the resource curve.",
              "Assign the resources or costs to each listed activity, or confirm they are meant to have none." if any_res
              else "This schedule has no resource assignments at all. That is fine if it is not resource or cost loaded.",
              [_row(t, f"{f1(t.remaining)} days remaining, no resource") for t in no_res] if any_res else []))

    # 11. Missed tasks
    due = [t for t in counted if t.baseline_finish and _day(t.baseline_finish) <= dd_day]
    missed = [t for t in due if not t.complete or (t.actual_finish and _day(t.actual_finish) > _day(t.baseline_finish))]
    v = pct(len(missed), len(due))
    add(Check(11, "Missed tasks", "na" if not due else status(v <= 5), v, "%", "5% or less", len(missed), len(due),
              "Activities that should have finished by the data date, per the baseline, but finished late or not at all.",
              "This shows how well the team is keeping to the plan. A high number means the baseline is no longer realistic or the work is behind.",
              "Review the late activities for a common cause, such as one subcontractor or one approval step, and decide whether to recover or re-baseline.",
              [_row(t, f"Finished {fmt_date(t.actual_finish)}, baseline {fmt_date(t.baseline_finish)}" if t.complete else f"Not finished, baseline {fmt_date(t.baseline_finish)}") for t in missed],
              "" if due else "No activities were due by the data date, or the file has no planned (baseline) dates."))

    # 12. Critical path test
    cp = critical_path_test(project)
    notes = []
    if cp.ran:
        if not cp.continuous:
            notes.append(f"The path driving the finish starts at {cp.first.code} ({cp.first.name}), not at the data date, so something other than logic is holding it.")
        if cp.in_loop:
            notes.append(f"{len(cp.in_loop)} activities are in a logic loop and were left out.")
    add(Check(12, "Critical path test", "na" if not cp.ran else status(cp.passed), cp.moved if cp.ran else 0, " days moved", "Finish moves by the full delay",
              (0 if cp.passed else 1) if cp.ran else 0, 1,
              f"Adds a {int(cp.delay)}-day delay to a critical activity and checks that the project finish moves by the same amount.",
              "If the finish does not move, something is breaking the critical path, usually a hard constraint, an open end or a lag tied to the wrong activity.",
              "Trace the path forward from the tested activity and look for where the delay stops: a hard constraint, a missing successor or a link to the wrong activity.",
              [_row(cp.task, f"Delayed {int(cp.delay)} days, finish moved {f1(cp.moved)} days")] if cp.ran else [],
              " ".join(notes) if cp.ran else cp.reason))

    # 13. CPLI
    forecast = project.forecast_finish or max([dd] + [t.early_finish for t in incomplete if t.early_finish])
    cpl = workdays_between(dd, forecast)
    floats = [t.total_float for t in incomplete if t.total_float is not None]
    ptf = workdays_between(forecast, project.must_finish_by) if project.must_finish_by else (min(floats) if floats else 0)
    cpli = math.floor(((cpl + ptf) / cpl) * 100 + 0.5) / 100 if cpl > 0 else None
    add(Check(13, "Critical path length index (CPLI)", "na" if cpli is None else status(cpli >= 0.95), cpli or 0, "", "0.95 or more", 0, 0,
              "How realistic it is to finish on time: (remaining critical path length + project float) / remaining critical path length.",
              "Below 1.0 the critical path has negative float, so the team must work faster than planned to finish on time.",
              "Look at the activities on the critical path and plan specific recovery, or agree a new finish date.", [],
              "The project is already at or past its forecast finish." if cpli is None else
              f"Remaining critical path {f1(cpl)} working days, project float {f1(ptf)} days" +
              (f" against the must-finish-by date {fmt_date(project.must_finish_by)}" if project.must_finish_by else "") + "."))

    # 14. BEI
    done = [t for t in counted if t.complete and t.actual_finish and _day(t.actual_finish) <= dd_day]
    bei = math.floor((len(done) / len(due)) * 100 + 0.5) / 100 if due else None
    add(Check(14, "Baseline execution index (BEI)", "na" if bei is None else status(bei >= 0.95), bei or 0, "", "0.95 or more", len(done), len(due),
              "Activities finished so far divided by activities the baseline said would be finished by now.",
              "Below 1.0 the team is finishing less work than planned. It tracks throughput, not just the critical path.",
              "Compare with check 11 to see which planned activities are behind, and look for a common cause.", [],
              "No activities were due by the data date, or the file has no planned (baseline) dates." if bei is None else f"{len(done)} finished out of {len(due)} due."))

    scored = [c for c in checks if c.status in ("pass", "fail")]
    return Result(
        checks=checks,
        passed=sum(c.status == "pass" for c in scored),
        scored=len(scored),
        stats={
            "activities": len(counted), "incomplete": len(incomplete), "relationships": len(links),
            "data_date": fmt_date(dd), "forecast_finish": fmt_date(forecast), "must_finish_by": fmt_date(project.must_finish_by),
        },
    )
