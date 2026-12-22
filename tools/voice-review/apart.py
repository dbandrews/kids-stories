"""Makes the APART table in voices.js. usage: python apart.py out/ "af_heart|1" "af_sarah|1.2" ...
apart = (1 - speaker similarity in road noise) + (difference in median pitch, in octaves, at most 1).
Each entry gets one letter per earlier entry: base 36, sixteenths. Two clips of one voice score about 4; the letters go up to z (35)."""
import json, sys
import numpy as np
z, t, keys = np.load(sys.argv[1] + "/emb.npz"), json.load(open(sys.argv[1] + "/table.json")), sys.argv[2:]
def apart(a, b):
    return 1 - float((z[a + "|road"] @ z[b + "|road"].T).mean()) + min(1, abs(np.log2(t[a]["f0"] / t[b]["f0"])))
for i, k in enumerate(keys):
    print(f'  "{k}": "{"".join(np.base_repr(min(35, max(0, round(16 * apart(k, o)))), 36).lower() for o in keys[:i])}",')
