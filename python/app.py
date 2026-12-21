"""Schedule Health Check for Windows: double-click to pick .xer files, or drag them onto the app.
Writes an Excel report next to each file and opens it."""
import os
import subprocess
import sys
from pathlib import Path

from schedule_health import load_xer, run_checks
from schedule_health.report import write_excel

MARK = {"pass": "PASS", "fail": "FAIL", "info": "INFO", "na": " N/A"}


def pick_files() -> list[str]:
    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        files = filedialog.askopenfilenames(title="Choose one or more P6 .xer files", filetypes=[("Primavera P6 export", "*.xer"), ("All files", "*.*")])
        root.destroy()
        return list(files)
    except Exception:  # no display available
        return []


def open_path(p: Path) -> None:
    if os.environ.get("NO_OPEN"):
        return
    try:
        if sys.platform == "win32":
            os.startfile(p)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(p)])
        else:
            subprocess.Popen(["xdg-open", str(p)])
    except OSError:
        pass


def pause() -> None:
    if not os.environ.get("NO_PAUSE"):
        input("\nPress Enter to close.")


def main(argv: list[str]) -> int:
    print("Schedule Health Check: the DCMA 14-point assessment for Primavera P6 schedules\n")
    files = argv or pick_files()
    if not files:
        print("No file chosen. Drag a .xer file onto this app, or double-click it and pick one.")
        pause()
        return 1
    failed = False
    for f in map(Path, files):
        try:
            project = load_xer(f)
        except FileNotFoundError:
            print(f"Couldn't find {f}.")
            failed = True
            continue
        except (OSError, ValueError) as e:
            print(f"{f.name}: {e}")
            failed = True
            continue
        result = run_checks(project)
        s = result.stats
        print(f"{project.name}  ({f.name})")
        print(f"Data date {s['data_date']}, forecast finish {s['forecast_finish']}, {s['activities']} activities")
        print(f"Passed {result.passed} of {result.scored} checks")
        for c in result.checks:
            print(f"  {MARK[c.status]}  {c.n:>2}. {c.name:<36} {c.display}")
        out = f.with_name(f"{f.stem} health check.xlsx")
        try:
            write_excel(out, project, result, f.name)
        except PermissionError:
            out = f.with_name(f"{f.stem} health check (new).xlsx")  # the old report is open in Excel
            write_excel(out, project, result, f.name)
        print(f"\nExcel report: {out}\n")
        open_path(out)
    pause()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
