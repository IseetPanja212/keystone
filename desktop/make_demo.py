"""Rebuilds ui/demo.json, the sample result the browser preview of the window uses,
with the follow-up views (comparison with November, trend, fix lists, review)."""
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ["APPDATA"] = tempfile.mkdtemp()  # keep this run out of your real Keystone history
sys.path.insert(0, str(Path(__file__).resolve().parent))
import core  # noqa: E402
import followup  # noqa: E402

old = core.analyze(core.previous_sample_path())
d = core.analyze(core.sample_path())
followup.remember(old)
hist = followup.remember(d)
cmp = followup.compare(d, old)
areas = followup.fix_lists(d)
extra = {
    "compare": cmp,
    "trend": followup.trend(hist, d["checks"]),
    "fixes": {"areas": [dict(a, text=followup.fix_text(d["project"], a, d["stats"]["data_date"])) for a in areas]},
    "review": {"text": followup.review(d, cmp)},
}
del d["codes"]  # only Python needs these
d["path"] = d["file"]  # no local paths in the repo
d["updates"], d["previous"] = len(hist), {"file": old["file"], "data_date": old["stats"]["data_date"]}
d["demo"] = json.loads(json.dumps(extra, default=str).replace(str(core.sample_path().parent), "samples"))
Path(__file__).with_name("ui").joinpath("demo.json").write_text(json.dumps(d, ensure_ascii=False, default=str), encoding="utf-8")
print("ui/demo.json updated")
