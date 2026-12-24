# Keystone: DCMA 14-point schedule checks for Primavera P6

[![Tests](https://github.com/IseetPanja212/keystone/actions/workflows/tests.yml/badge.svg)](https://github.com/IseetPanja212/keystone/actions/workflows/tests.yml)

Drop in a Primavera P6 `.xer` file and get the DCMA 14-point schedule assessment. Every failed check lists the activities behind it, explains why it matters and says how to fix it. The file is read in your browser and never uploaded.

**Try it:** https://iseetpanja212.github.io/keystone/ (there's a sample schedule if you don't have an XER handy)

![Keystone results for the sample schedule](docs/screenshot.png)

## Why I built it

The DCMA 14-point assessment is the standard first look at whether a CPM schedule can be trusted. Knowing that a schedule failed "Logic" or "Hard constraints" is only half the job, though. The scheduler still has to find which activities caused it and what to change. This tool puts the score, the activities and the fix on one screen, and exports all of it to Excel so it can go straight into a schedule review.

## What it checks

| # | Check | Target |
| --- | --- | --- |
| 1 | Logic: missing predecessors or successors | 5% or less |
| 2 | Leads (negative lag) | 0 |
| 3 | Lags | 5% or less |
| 4 | Relationship types | 90% or more finish-to-start |
| 5 | Hard constraints | 5% or less |
| 6 | High float (over 44 working days) | 5% or less |
| 7 | Negative float | 0 |
| 8 | High duration (over 44 working days) | 5% or less |
| 9 | Invalid dates | 0 |
| 10 | Resources | Reported only |
| 11 | Missed tasks | 5% or less |
| 12 | Critical path test | Finish moves by the full delay |
| 13 | Critical path length index (CPLI) | 0.95 or more |
| 14 | Baseline execution index (BEI) | 0.95 or more |

These are the commonly published thresholds. GAO and DCMA both describe them as a starting point for questions, not a pass or fail verdict on the schedule.

## How it reads the file

- **Float, dates and progress** come straight from the P6 export, so they match what you see in P6.
- **Durations and float** are converted from hours to days using each activity's calendar.
- **Baseline:** checks 11 and 14 use the activity's Planned dates from the export.
- **Which activities count:** WBS summary and level of effort activities are left out, as DCMA does. For the logic check, the project's start milestone and finish milestone are each allowed one open end.
- **Hard constraints** are Start on, Start on or before, Finish on, Finish on or before, Mandatory start and Mandatory finish.
- **Critical path test:** the tool reschedules the remaining work with its own small CPM engine (`js/cpm.js`), traces the path that drives the finish date, adds 600 days to the first activity on it, and checks that the finish moves by 600 days. It also fails if that path doesn't start at the data date, which is what happens when a mandatory constraint cuts it off. The engine uses a Monday to Friday calendar and ignores holidays, which doesn't affect this test because only the change in the finish date matters.

## Windows app

![Keystone for Windows showing the checks, the failing Logic check and a small Gantt chart of the activities behind it](docs/desktop-app.png)

**[Get Keystone from the Microsoft Store](https://apps.microsoft.com/detail/9NBTJ1FRGWX7)**. It's free, and it's called Keystone Schedule there. Open or drop a P6 `.xer` export and the checks run in front of you. Click any check to see why it matters, how to fix it, and a small Gantt chart of the exact activities behind it. Save Excel report writes the full report next to your file. It follows your Windows light or dark setting, or pick Dark, Light or Sky in the corner. The first time you open it, a one-minute tour walks you through the sample schedule. It shows once, and "Take the one-minute tour" in the sidebar brings it back.

After the check comes the monthly routine, so Keystone covers that too:

- **Driving path:** the chain of activities that sets the finish date, in order, so you know what to chase first.
- **Your real baseline.** A P6 `.xer` never contains baselines ([Oracle's file format notes](https://docs.oracle.com/cd/F25600_01/English/admin/p6_pro_importing_exporting/import_export_file_formats.htm)), so checkers fall back on the update's planned dates, which can move and make late work look on time. Add your baseline as its own `.xer` once, and Keystone uses it for high duration, missed tasks and BEI in every update after that. Without one, it tells you it's using planned dates.
- **Since last update:** Keystone remembers each update of a project you open. It shows what got fixed, what's new, how far the forecast finish moved and which activities' finish dates slipped most. You can also pick any earlier `.xer` to compare against. Updates are matched by activity ID, because P6 gives each monthly copy a new project ID.
- **Trend:** every check across all the updates you've opened, with the forecast finish plotted against the deadline.
- **Fix lists:** the flagged activities grouped by WBS area, so each lead gets only their list. Copy one into an email, or save all of them to Excel with a sheet per area.
- **Review:** a plain-English paragraph for the monthly report, covering the score, the finish against the deadline, what changed since last month and the main problems. Edit it, then copy it.

The sample includes November's update as well as December's, so the comparison and trend work straight away.

You don't need to install anything, Python included. GitHub builds it from this code, then opens the real window on Windows and checks it before publishing.

## Python version

`python/` has the same checker as a Python package and command-line tool. It's handy for checking a folder of schedules at once, or for stopping a bad update in an automated process with `--strict`:

```
pip install ./python
schedule-health update-14.xer update-15.xer --excel reports/ --strict
```

A parity test runs the JavaScript and Python versions side by side on the same files and checks that every result matches, down to the activity list. See [python/README.md](python/README.md).

## Optional: a written summary from your own AI model

If you run LM Studio or Ollama, the tool can ask your local model to turn the results into a short write-up for a schedule review. Only the check results are sent, and only to `localhost`. The page's Content Security Policy blocks every other address, so neither the schedule nor the results can leave your computer.

## The sample schedule

`samples/riverside-community-center.xer` is a made-up 74-activity building project, generated by `tools/make-sample.mjs`. The script builds the network, runs it through the CPM engine to set the baseline, applies progress up to a data date, then reschedules. That way the dates and float in the file agree with each other the way a real export does. It also plants specific problems (open ends, a lead, lags, two hard constraints, late activities and an actual date in the future), and the tests check that each one is caught.

## Files

| File | What it does |
| --- | --- |
| `js/xer.js` | Reads XER files, including Windows-1252 text, several projects in one file and missing tables |
| `js/dcma.js` | The 14 checks, with the explanation and fix for each |
| `js/cpm.js` | Working-day CPM: forward and backward pass, all four relationship types, lags, constraints and the critical path test |
| `js/xlsx.js` | Excel export with no libraries |
| `try.html`, `web/` | The app in a browser tab. `try.html` is made from the app's own page by `tools/make-try.mjs`; `web/engine.js` gives the same answers as the Python side |

There's no build step and no dependencies.

## Tests

```
npm test                                          # unit tests (Node 20+)
cd python && python -m unittest discover tests    # Python tests, including parity with the web version
python3 tests/e2e.py                              # browser test (needs Playwright)
```

The unit and Python tests run on every push through GitHub Actions.

The unit tests check every planted problem in the sample, the critical path test against a mandatory constraint, CPM math for each relationship type, and XER parsing edge cases. The browser test loads the sample, clicks through the checks, uploads a file, checks that a bad file shows an error, downloads the Excel report and opens it, and makes sure the page fits on a phone.

## Limits

- It checks one project at a time. If the file has several, you can switch between them.
- It reads XER only, not P6 XML or Microsoft Project files.
- Holidays in P6 calendars aren't read. This only affects the critical path test's own engine, not the float and dates taken from the export.

## License

MIT. Built by [Iseet Panja](https://www.linkedin.com/in/iseetpanja/).
