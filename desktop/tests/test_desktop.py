"""Checks the data the Keystone window gets, and that the browser preview copy is current."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
os.environ["APPDATA"] = tempfile.mkdtemp()

import core  # noqa: E402
import app  # noqa: E402


class Desktop(unittest.TestCase):
    def setUp(self):
        self.d = core.analyze(core.sample_path())

    def test_sample_result(self):
        self.assertEqual((self.d["passed"], self.d["scored"]), (5, 13))
        self.assertEqual(len(self.d["checks"]), 14)

    def test_gantt_marks(self):
        g = {c["n"]: c["gantt"] for c in self.d["checks"]}
        kinds = lambda n: {m["type"] for r in g[n]["rows"] for m in r["marks"]}
        self.assertEqual(kinds(1), {"openR"})
        self.assertEqual(kinds(2), {"lead"})
        self.assertEqual(kinds(3), {"gap"})
        self.assertEqual(kinds(5), {"pin"})
        self.assertEqual(kinds(6), {"tail"})
        for gg in g.values():
            if gg:
                for r in gg["rows"]:
                    for b in r["bars"]:
                        self.assertTrue(-1 <= b["x"] <= 101 and b["w"] > 0)

    def test_preview_copy_matches(self):
        demo = json.loads((HERE / "ui" / "demo.json").read_text(encoding="utf-8"))
        strip = lambda d: [(c["n"], c["status"], c["display"], len(c["rows"])) for c in d["checks"]]
        self.assertEqual(strip(demo), strip(self.d), "ui/demo.json is out of date: run python desktop/make_demo.py")

    def test_api_calls(self):
        api = app.Api()
        d = api.open_sample()
        self.assertNotIn("error", d)
        self.assertEqual(d["recent"][0]["activities"], 74)
        bad = Path(tempfile.mkdtemp()) / "not a schedule.xer"
        bad.write_text("hello", encoding="utf-8")
        self.assertIn("error", api.open_path(str(bad)))
        self.assertIn("error", api.open_path(str(bad.with_name("missing.xer"))))
        out = api.save_excel(d["path"])
        self.assertTrue(Path(out["path"]).exists())
        Path(out["path"]).unlink()
        self.assertTrue(api.set_theme("sky"))
        self.assertEqual(api.get_state()["theme"], "sky")


class FirstRun(unittest.TestCase):
    def setUp(self):
        self.old = core.load_settings()
        core.save_settings({})

    def tearDown(self):
        core.save_settings(self.old)

    def test_walkthrough_shows_once(self):
        self.assertTrue(app.Api().get_state()["first"])
        app.Api().toured()
        self.assertFalse(app.Api().get_state()["first"])

    def test_people_already_using_keystone_are_left_alone(self):
        app.Api().open_sample()
        self.assertFalse(app.Api().get_state()["first"])

    def test_opening_a_file_from_windows_goes_straight_to_it(self):
        self.assertFalse(app.Api(str(core.sample_path())).get_state()["first"])


if __name__ == "__main__":
    unittest.main()


class FollowUp(unittest.TestCase):
    """Comparing updates, the trend, fix lists and the written review."""

    @classmethod
    def setUpClass(cls):
        import shutil
        import followup
        cls.f = followup
        d = Path(tempfile.mkdtemp())
        for p in (core.sample_path(), core.previous_sample_path()):
            shutil.copy(p, d / p.name)
        cls.old = core.analyze(d / core.previous_sample_path().name)
        cls.new = core.analyze(d / core.sample_path().name)

    def test_compare_with_november(self):
        c = self.f.compare(self.new, self.old)
        self.assertEqual((c["moved"], c["margin"], c["done"]), (3, 7, 9))
        self.assertEqual((c["old"]["passed"], c["new"]["passed"]), (6, 5))
        leads = next(x for x in c["checks"] if x["n"] == 2)
        self.assertEqual([x["code"] for x in leads["fixed"]], ["A7050 → A7090"])
        self.assertEqual([x["code"] for x in leads["new"]], ["A7050 → A7060"])
        cons = next(x for x in c["checks"] if x["n"] == 5)
        self.assertEqual([x["code"] for x in cons["fixed"]], ["A7070"])
        self.assertEqual(c["slips"][0]["code"], "A8070")

    def test_history_and_trend(self):
        self.f.remember(self.new)
        rows = self.f.remember(self.old)
        self.assertEqual([r["data_date"] for r in rows], ["2026-11-16", "2026-12-14"], "kept in date order")
        self.assertEqual(self.f.previous(self.new)["data_date"], "2026-11-16")
        self.assertIsNone(self.f.previous(self.old))
        t = self.f.trend(rows, self.new["checks"])
        lags = next(x for x in t["checks"] if x["n"] == 3)
        self.assertEqual((lags["values"], lags["direction"]), ([9, 7], "better"))
        self.assertEqual([u["finish"] for u in t["updates"]], ["2027-04-13", "2027-04-16"])

    def test_fix_lists_by_area(self):
        areas = self.f.fix_lists(self.new)
        self.assertEqual(areas[0]["area"], "Mechanical, electrical and plumbing")
        self.assertTrue(all(i["n"] not in (4, 12, 13, 14) for a in areas for i in a["items"]))
        text = self.f.fix_text(self.new["project"], areas[0], "2026-12-14")
        self.assertIn("A6080 Set rooftop units: Start on 2027-01-11", text)
        out = self.f.save_fix_lists(self.new)
        from openpyxl import load_workbook
        wb = load_workbook(out)
        self.assertEqual(wb.sheetnames[0], "By area")
        self.assertEqual(len(wb.sheetnames), len(areas) + 1)

    def test_written_review(self):
        r = self.f.review(self.new, self.f.compare(self.new, self.old))
        self.assertTrue(r.startswith("The December 2026 update of RCC-2026 Riverside Community Center"))
        self.assertIn("7 days inside the 23 Apr 2027 deadline", r)
        self.assertIn("moved 3 days later", r)
        self.assertNotIn("((", r.replace(" ", ""))
        self.assertIn("Most of the fixes sit in Mechanical", self.f.review(self.new))


class Clipboard(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "win32", "Windows clipboard")
    def test_copy_text(self):
        self.assertTrue(core.copy_text("Copied by the Windows build check"))


class RealFiles(unittest.TestCase):
    """How monthly updates and baselines arrive in practice."""

    def setUp(self):
        import shutil
        shutil.rmtree(core.settings_dir(), ignore_errors=True)
        self.now = core.sample_path().read_bytes()
        self.before = core.previous_sample_path().read_bytes()

    @staticmethod
    def b64(b):
        import base64
        return base64.b64encode(b).decode()

    def test_monthly_copies_have_a_new_project_id(self):
        """P6 won't allow two projects with one ID, so November's copy is called something else."""
        api = app.Api()
        api.open_dropped("nov.xer", self.b64(self.before.replace(b"RCC-2026", b"RCC-UP05")))
        d = api.open_dropped("dec.xer", self.b64(self.now))
        self.assertEqual(d["previous"]["data_date"], "2026-11-16")
        self.assertEqual(api.compare()["moved"], 3)
        self.assertEqual(len(api.trend()["updates"]), 2)

    def test_a_different_project_is_refused(self):
        api = app.Api()
        d = api.open_dropped("dec.xer", self.b64(self.now))
        other = Path(tempfile.mkdtemp()) / "other.xer"
        import re
        other.write_bytes(re.sub(rb"\tA(\d{4})\t", rb"\tZ\1\t", self.now))
        self.assertIn("different project", api.compare(str(other))["error"])
        self.assertIn("baseline", api._set_baseline("other.xer", other.read_bytes())["error"])
        self.assertNotIn("codes", d)

    def test_same_file_name_every_month(self):
        api = app.Api()
        a = api.open_dropped("project.xer", self.b64(self.before))
        b = api.open_dropped("project.xer", self.b64(self.now))
        self.assertNotEqual(a["path"], b["path"])
        self.assertEqual(api.compare()["moved"], 3)

    def test_a_real_baseline_changes_the_answer(self):
        """The update's planned dates were pushed out a year, so nothing looks late until the baseline is added."""
        import re
        lines, out, fields = self.now.decode("cp1252").split("\r\n"), [], []
        for line in lines:
            parts = line.split("\t")
            if parts[0] == "%F":
                fields = parts
            if parts[0] == "%R" and "target_end_date" in fields:
                i = fields.index("target_end_date")
                parts[i] = re.sub(r"^2026", "2027", parts[i])
            out.append("\t".join(parts))
        drifted = "\r\n".join(out).encode("cp1252")
        api = app.Api()
        d = api.open_dropped("update.xer", self.b64(drifted))
        missed = lambda d: next(c for c in d["checks"] if c["n"] == 11)
        self.assertEqual(missed(d)["status"], "na", "no planned date falls before the data date any more")
        self.assertIsNone(d["baseline"])
        d = api._set_baseline("baseline.xer", (core.sample_path().parent / "riverside-community-center-baseline.xer").read_bytes())
        self.assertEqual(missed(d)["status"], "fail")
        self.assertEqual((d["baseline"]["matched"], d["baseline"]["dropped"]), (74, []))
        self.assertIsNotNone(app.Api().open_dropped("update.xer", self.b64(drifted))["baseline"], "remembered for next time")
        self.assertIsNone(api.clear_baseline()["baseline"])

    def test_driving_path(self):
        d = core.analyze(core.sample_path())
        self.assertGreater(len(d["driving"]), 5)
        self.assertEqual(d["driving"][-1]["finish"], d["stats"]["forecast_finish"])
        starts = [t["start"] for t in d["driving"]]
        self.assertEqual(starts, sorted(starts))

    def test_names_that_look_like_formulas(self):
        from openpyxl import load_workbook
        api = app.Api()
        d = api.open_dropped("x.xer", self.b64(self.now.replace(b"Brick veneer", b"=SUM(1,2)")))
        for path in (api.save_excel(d["path"])["path"], api.save_fixes()["path"]):
            for ws in load_workbook(path).worksheets:
                self.assertFalse([c.value for r in ws.iter_rows() for c in r if c.data_type == "f"])


class Launch(unittest.TestCase):
    def test_nothing_public_for_the_window_library_to_walk(self):
        """pywebview scans public attributes when the window opens. A window object there froze every launch."""
        api = app.Api()
        api._window = object()
        import inspect
        for name in dir(api):
            if name.startswith("_"):
                continue
            v = getattr(api, name)
            self.assertTrue(inspect.ismethod(v) or type(v).__module__ == "builtins", f"{name} would be scanned at launch")
