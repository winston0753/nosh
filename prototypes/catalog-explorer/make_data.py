"""Build catalog.json for the catalog explorer from the public 500-dish sample.

Run from the repository root:

    python3 prototypes/catalog-explorer/make_data.py

Writes prototypes/catalog-explorer/catalog.json (git-ignored). The explorer page
loads it with fetch(), so serve the folder over HTTP rather than opening the file
directly, for example:

    python3 -m http.server -d prototypes/catalog-explorer 8000
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SAMPLE = os.path.join(HERE, "..", "..", "catalog", "catalog-sample.json")

sample = json.load(open(SAMPLE, encoding="utf-8"))
out = {
    "version": f"{sample['version']} · {len(sample['dishes'])}-dish sample",
    "pairs": [],  # hand-labelled identity pairs belong to the full catalog, not the sample
    "dishes": sample["dishes"],
}
with open(os.path.join(HERE, "catalog.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"Wrote catalog.json with {len(out['dishes'])} dishes")
