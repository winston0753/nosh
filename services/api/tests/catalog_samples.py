"""Raw catalog records for tests, in the catalog file's own format."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

CATALOG_DIR = Path(__file__).resolve().parents[3] / "catalog"
SAMPLE_PATH = CATALOG_DIR / "catalog-sample.json"
VERSION = "rules v1.1 · test"


def raw_dish(n: int | None, name: str, **changes: Any) -> dict[str, Any]:
    dish: dict[str, Any] = {
        "n": n,
        "name": name,
        "aliases": [],
        "primary": "Italy",
        "secondary": "",
        "tags": ["Italian"],
        "parent": "",
        "adapt": [],
        "orderable": True,
        "format": "dry noodles",
        "role": "main",
        "protein": ["pork"],
        "starch": "wheat noodle",
        "method": ["boiled"],
        "spice": 1,
        "heavy": 2,
        "temp": "hot",
        "flavour": ["cheesy"],
        "texture": ["creamy"],
        "contains": ["pork", "gluten"],
        "fam": 2,
        "meal": "either",
        "ing": [["pasta", "base", 3], ["guanciale", "base", 2]],
        "desc": "A test dish.",
        "note": "",
    }
    if n is None:
        del dish["n"]
    return {**dish, **changes}


def file_bytes(dishes: list[dict[str, Any]], version: str = VERSION) -> bytes:
    return json.dumps({"version": version, "dishes": dishes}).encode()
