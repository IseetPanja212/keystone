"""Command line: python -m schedule_health schedule.xer [--excel report.xlsx] [--json out.json]"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .dcma import run_checks
from .report import LABEL, write_excel, write_json
from .xer import list_projects, load_xer

MARK = {"pass": "PASS", "fail": "FAIL", "info": "INFO", "na": " N/A"}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="schedule-health", description="Run the DCMA 14-point assessment on Primavera P6 .xer files.")
    ap.add_argument("files", nargs="+", type=Path, help="one or more .xer files")
    ap.add_argument("--project", help="project ID to check when a file holds several (default: the first)")
    ap.add_argument("--excel", type=Path, help="write an Excel report (for several files, a folder)")
    ap.add_argument("--json", type=Path, help="write results as JSON (for several files, a folder)")
    ap.add_argument("--details", action="store_true", help="list the activities behind each failed check")
    ap.add_argument("--strict", action="store_true", help="exit with code 1 if any check fails (useful in automated QA)")
    args = ap.parse_args(argv)

    many = len(args.files) > 1
    any_fail = False
    for f in args.files:
        try:
            project = load_xer(f, args.project)
        except (OSError, ValueError) as e:
            print(f"{f}: {e}", file=sys.stderr)
            any_fail = True
            continue
        result = run_checks(project)
        s = result.stats
        print(f"\n{project.name}  ({f.name})")
        print(f"Data date {s['data_date']} | forecast finish {s['forecast_finish']} | {s['activities']} activities, {s['incomplete']} incomplete")
        print(f"Passed {result.passed} of {result.scored} checks\n")
        for c in result.checks:
            print(f"  {MARK[c.status]}  {c.n:>2}. {c.name:<36} {c.display:<18} target {c.limit}")
            if args.details and c.status == "fail":
                for r in c.rows[:25]:
                    print(f"          {r['code']:<16} {r['name'][:40]:<40} {r['detail']}")
                if len(c.rows) > 25:
                    print(f"          ...and {len(c.rows) - 25} more")
        any_fail |= any(c.status == "fail" for c in result.checks)

        stem = f.stem + "-health-check"
        if args.excel:
            out = (args.excel / f"{stem}.xlsx") if many or args.excel.is_dir() else args.excel
            out.parent.mkdir(parents=True, exist_ok=True)
            write_excel(out, project, result, f.name)
            print(f"\nExcel report: {out}")
        if args.json:
            out = (args.json / f"{stem}.json") if many or args.json.is_dir() else args.json
            out.parent.mkdir(parents=True, exist_ok=True)
            write_json(out, project, result, f.name)
            print(f"JSON: {out}")
    return 1 if (args.strict and any_fail) else 0
