"""Rebuilds ui/demo.json, the sample result the browser preview of the window uses."""
import json
from pathlib import Path

import core

d = core.analyze(core.sample_path())
d["path"] = d["file"]  # no local paths in the repo
Path(__file__).with_name("ui").joinpath("demo.json").write_text(json.dumps(d, ensure_ascii=False, default=str), encoding="utf-8")
print("ui/demo.json updated")
