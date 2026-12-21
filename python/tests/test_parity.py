"""The Python checker must give exactly the same results as the web version (js/)."""
import json
import shutil
import subprocess
import unittest
from datetime import datetime
from pathlib import Path

from schedule_health import load_xer, run_checks
from schedule_health.cpm import critical_path_test, schedule

REPO = Path(__file__).resolve().parents[2]
SAMPLE = REPO / "samples" / "riverside-community-center.xer"


def js_results(path, mutate=None):
    cmd = ["node", str(REPO / "tools" / "dump-results.mjs"), str(path)] + ([json.dumps(mutate)] if mutate else [])
    return json.loads(subprocess.run(cmd, check=True, capture_output=True, text=True, encoding="utf-8").stdout)


def py_results(project):
    r = run_checks(project)
    stats = r.stats
    return {
        "passed": r.passed, "scored": r.scored,
        "stats": {"activities": stats["activities"], "incomplete": stats["incomplete"], "relationships": stats["relationships"],
                  "dataDate": stats["data_date"], "forecastFinish": stats["forecast_finish"], "mustFinishBy": stats["must_finish_by"]},
        "checks": [{"n": c.n, "status": c.status, "value": c.value, "count": c.count, "total": c.total, "note": c.note,
                    "rows": [[x["code"], x["detail"]] for x in c.rows]} for c in r.checks],
    }


@unittest.skipUnless(shutil.which("node"), "needs Node.js to run the web version")
class Parity(unittest.TestCase):
    def assertSame(self, js, py):
        self.assertEqual(js["stats"], py["stats"])
        for a, b in zip(js["checks"], py["checks"]):
            with self.subTest(check=a["n"]):
                self.assertEqual(a, b)
        self.assertEqual((js["passed"], js["scored"]), (py["passed"], py["scored"]))

    def test_sample(self):
        self.assertSame(js_results(SAMPLE), py_results(load_xer(SAMPLE)))

    def test_mandatory_constraint_breaks_path(self):
        mutate = [{"code": "A9010", "constraint": "CS_MANDSTART", "date": "2027-03-29T08:00:00"}]
        project = load_xer(SAMPLE)
        t = next(t for t in project.tasks if t.code == "A9010")
        t.constraint, t.constraint_date = "CS_MANDSTART", datetime(2027, 3, 29, 8)
        py = py_results(project)
        self.assertSame(js_results(SAMPLE, mutate), py)
        self.assertEqual(py["checks"][11]["status"], "fail")


class Python(unittest.TestCase):
    def test_finds_planted_problems(self):
        r = run_checks(load_xer(SAMPLE))
        codes = {c.n: sorted(x["code"] for x in c.rows) for c in r.checks}
        self.assertEqual(codes[1], ["A5050", "A6120", "A8070", "A9050"])
        self.assertEqual(codes[5], ["A6080", "A7100"])
        self.assertEqual(codes[9], ["A2020"])
        self.assertEqual((r.passed, r.scored), (5, 13))

    def test_critical_path_test(self):
        cp = critical_path_test(load_xer(SAMPLE))
        self.assertTrue(cp.passed)
        self.assertEqual(cp.moved, 600)
        self.assertEqual(cp.task.code, "A7020")

    def test_schedule_finish_matches_export(self):
        project = load_xer(SAMPLE)
        s = schedule(project)
        from schedule_health.cpm import idx_to_date
        self.assertEqual(idx_to_date(s.finish, True).date(), project.forecast_finish.date())

    def test_cp1252_and_several_projects(self):
        xer = "\r\n".join([
            "ERMHDR\t19.12\t2026-01-01\tProject\tadmin",
            "%T\tPROJECT", "%F\tproj_id\tproj_short_name\tlast_recalc_date\tplan_start_date",
            "%R\t1\tCaf\u00e9 fit-out\t2026-03-02 08:00\t2026-01-05 08:00",
            "%R\t2\tSecond\t2026-03-02 08:00\t2026-01-05 08:00",
            "%T\tTASK", "%F\ttask_id\tproj_id\ttask_code\ttask_name\ttask_type\tstatus_code\tremain_drtn_hr_cnt\ttotal_float_hr_cnt",
            "%R\t10\t1\tA1\tDemo\u2013wall\tTT_Task\tTK_NotStart\t40\t400",
            "%R\t20\t2\tB1\tOther\tTT_Task\tTK_NotStart\t8\t0", "%E"]).encode("cp1252")
        p1, p2 = load_xer(xer), load_xer(xer, "2")
        self.assertEqual(p1.name, "Caf\u00e9 fit-out")
        self.assertEqual(p1.tasks[0].name, "Demo\u2013wall")
        self.assertEqual(p1.tasks[0].total_float, 50)
        self.assertEqual(p2.tasks[0].code, "B1")
        with self.assertRaises(ValueError):
            load_xer(b"hello")

    def test_cli_writes_reports(self):
        import tempfile
        from schedule_health.cli import main
        import openpyxl
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "r.xlsx"
            self.assertEqual(main([str(SAMPLE), "--excel", str(out), "--json", str(Path(d) / "r.json")]), 0)
            self.assertEqual(main([str(SAMPLE), "--strict"]), 1)
            wb = openpyxl.load_workbook(out)
            self.assertEqual(wb.sheetnames, ["Summary", "Findings", "Project"])
            self.assertEqual(wb["Summary"].max_row, 15)
            data = json.loads((Path(d) / "r.json").read_text())
            self.assertEqual(data["passed"], 5)


if __name__ == "__main__":
    unittest.main()
