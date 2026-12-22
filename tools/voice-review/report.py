"""Sums up measure.py's output. usage: python report.py out/clips.json > table.json   (a readable table goes to stderr)"""
import json, sys
from collections import defaultdict
import numpy as np
groups = defaultdict(list)
for r in json.load(open(sys.argv[1])): groups[r["voice"], r["pitch"]].append(r)
table = {}
for (v, p), rs in sorted(groups.items()):
    words, secs = sum(r["words"] for r in rs), sum(r["secs"] for r in rs)
    table[f"{v}|{p}"] = dict(f0=round(float(np.median([r["f0"] for r in rs])), 1), range=round(float(np.mean([r["f0range"] for r in rs])), 1),
        wpm=round(words / secs * 60), wer=round(100 * sum(r["err"] for r in rs) / words, 1), werRoad=round(100 * sum(r["errNoise"] for r in rs) / words, 1),
        mos=round(float(np.mean([r["mos"] for r in rs])), 2), worst=round(min(r["mos"] for r in rs), 2), clipped=sum(r["clipped"] for r in rs), peak=round(max(r["peak"] for r in rs), 2), jump=round(max(r["jump"] for r in rs), 2))
    print(f"{v:12}{p:5}", *(f"{k} {x:<6}" for k, x in table[f"{v}|{p}"].items()), file=sys.stderr)
json.dump(table, sys.stdout)
