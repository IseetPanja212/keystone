# schedule-health (Python)

The same DCMA 14-point assessment as the [web version](https://iseetpanja212.github.io/schedule-health-check/), as a Python package and command-line tool. Useful for checking many schedules at once, or for adding a schedule quality gate to an automated process.

```
pip install ./python
schedule-health path/to/schedule.xer --details --excel report.xlsx
```

Or without installing, from the `python` folder:

```
python -m schedule_health ../samples/riverside-community-center.xer --details
```

Options:

| Option | What it does |
| --- | --- |
| `--details` | List the activities behind each failed check |
| `--excel PATH` | Write the Excel report (Summary, Findings, Project sheets). With several files, PATH is a folder. |
| `--json PATH` | Write the results as JSON |
| `--project ID` | Which project to check when a file holds several |
| `--strict` | Exit with code 1 if any check fails |

From Python:

```python
from schedule_health import load_xer, run_checks

result = run_checks(load_xer("schedule.xer"))
for check in result.checks:
    print(check.n, check.name, check.status, check.display)
```

`tests/test_parity.py` runs the web version's JavaScript on the same files and checks that every result, count, activity and note matches.

Needs Python 3.10+ and `openpyxl` for Excel output.
