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


if __name__ == "__main__":
    unittest.main()
