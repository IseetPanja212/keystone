"""Writes what the Windows app's Python says about the samples, for tests/engine.test.js to compare the browser version with."""
import json, os, sys, tempfile
from pathlib import Path
os.environ["APPDATA"] = tempfile.mkdtemp()
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "desktop"))
import core, followup  # noqa: E402
out = {}
for name, base in (("plain", None), ("baseline", str(ROOT / "samples/riverside-community-center-baseline.xer"))):
    now, old = core.analyze(core.sample_path(), None, base), core.analyze(core.previous_sample_path(), None, base)
    cmp = followup.compare(now, old)
    areas = followup.fix_lists(now)
    out[name] = {"now": {k: v for k, v in now.items() if k != "path"}, "compare": cmp, "trend": followup.trend([followup.snapshot(old), followup.snapshot(now)], now["checks"]),
                 "fixes": areas, "texts": [followup.fix_text(now["project"], a, now["stats"]["data_date"]) for a in areas], "review": followup.review(now, cmp)}
(ROOT / "tests/fixtures").mkdir(exist_ok=True)
(ROOT / "tests/fixtures/app-answers.json").write_text(json.dumps(out, default=str, ensure_ascii=False), encoding="utf-8")
