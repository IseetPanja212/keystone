"""Excel and JSON output for a set of check results."""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from .dcma import Result
from .xer import Project

LABEL = {"pass": "Pass", "fail": "Fail", "info": "Info", "na": "N/A"}
FILL = {"pass": "E2F2E9", "fail": "FBE8E3", "info": "FBF2D8", "na": "EEF1F3"}


def to_dict(project: Project, result: Result, file_name: str = "") -> dict:
    return {
        "project": project.name,
        "file": file_name,
        "stats": result.stats,
        "passed": result.passed,
        "scored": result.scored,
        "checks": [
            {"n": c.n, "name": c.name, "status": c.status, "value": c.value, "display": c.display, "limit": c.limit,
             "count": c.count, "total": c.total, "note": c.note, "fix": c.fix, "rows": c.rows}
            for c in result.checks
        ],
    }


def write_json(path: str | Path, project: Project, result: Result, file_name: str = "") -> None:
    Path(path).write_text(json.dumps(to_dict(project, result, file_name), indent=2, ensure_ascii=False), encoding="utf-8")


def write_excel(path: str | Path, project: Project, result: Result, file_name: str = "") -> None:
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
    except ImportError as e:  # pragma: no cover
        raise SystemExit("Excel output needs openpyxl: pip install openpyxl") from e

    head_font = Font(bold=True, color="FFFFFF")
    head_fill = PatternFill("solid", fgColor="16324A")
    wrap = Alignment(wrap_text=True, vertical="top")

    def sheet(ws, header, rows, widths, autofilter=True):
        ws.append(header)
        for c in ws[1]:
            c.font, c.fill = head_font, head_fill
        for r in rows:
            ws.append(r)
        for row in ws.iter_rows(min_row=2):
            for c in row:
                if c.data_type == "f":  # an activity name that starts with "=" is text, not a formula
                    c.data_type = "s"
                c.alignment = wrap
        for i, w in enumerate(widths):
            ws.column_dimensions[chr(65 + i)].width = w
        ws.freeze_panes = "A2"
        if autofilter and rows:
            ws.auto_filter.ref = ws.dimensions

    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    sheet(ws, ["#", "Check", "Result", "Value", "Target", "Count", "Out of", "Notes"],
          [[c.n, c.name, LABEL[c.status], c.display, c.limit, c.count, c.total, c.note] for c in result.checks],
          [5, 34, 9, 16, 26, 8, 8, 60], autofilter=False)
    for i, c in enumerate(result.checks, start=2):
        ws.cell(i, 3).fill = PatternFill("solid", fgColor=FILL[c.status])
        ws.cell(i, 3).font = Font(bold=True)

    findings = [[f"{c.n}. {c.name}", r["code"], r["name"], r["wbs"], r["detail"], c.fix]
                for c in result.checks if c.status != "pass" for r in c.rows]
    sheet(wb.create_sheet("Findings"), ["Check", "ID", "Activity", "WBS", "Finding", "How to fix"], findings, [30, 18, 38, 22, 40, 60])

    s = result.stats
    info = [["Project", project.name], ["File", file_name], ["Data date", s["data_date"]], ["Forecast finish", s["forecast_finish"]],
            ["Must finish by", s["must_finish_by"] or "Not set"], ["Activities", s["activities"]], ["Incomplete activities", s["incomplete"]],
            ["Checks passed", f"{result.passed} of {result.scored}"], ["Generated", datetime.now().strftime("%Y-%m-%d %H:%M")]]
    sheet(wb.create_sheet("Project"), ["Item", "Value"], info, [22, 50], autofilter=False)
    wb.save(path)
