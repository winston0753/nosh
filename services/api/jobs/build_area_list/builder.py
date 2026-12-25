"""Copy the app's list of areas to the server (D072).

Supported invocation (from ``services/api``; no database needed)::

    uv run --frozen python -m jobs.build_area_list.builder /path/to/the/app's/areas.json

The app's list is ``apps/mobile/src/personal/area/areas.json``.  It is the source;
run this again after it changes.  Area ids are permanent: this refuses a list
that has lost one the server knows.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from app.places.areas import AREAS_FILE


def convert(areas: list[dict[str, Any]], known: set[str]) -> list[dict[str, Any]]:
    """Keep what the server uses, and add each area's center: the mean of its points."""
    ids = [area["id"] for area in areas]
    if len(set(ids)) != len(ids):
        raise ValueError("an area id is there twice")
    if lost := known - set(ids):
        raise ValueError(f"area ids are permanent; missing: {', '.join(sorted(lost))}")
    return [
        {
            **{key: area[key] for key in ("id", "name", "group", "city")},
            "center": [
                round(sum(axis) / len(area["points"]), 4)
                for axis in zip(*area["points"], strict=True)
            ],
            "points": area["points"],
        }
        for area in areas
    ]


def main() -> None:
    """Rewrite the server's list from the file named on the command line."""
    parser = argparse.ArgumentParser(description="Copy the app's list of areas to the server.")
    parser.add_argument("path", type=Path, help="the app's areas.json")
    source = parser.parse_args().path
    stored = json.loads(AREAS_FILE.read_text("utf-8")) if AREAS_FILE.exists() else []
    try:
        areas = convert(json.loads(source.read_text("utf-8")), {area["id"] for area in stored})
    except (OSError, ValueError) as exc:
        sys.exit(f"Nothing was written: {exc}")
    lines = ",\n".join(json.dumps(area, ensure_ascii=False) for area in areas)
    AREAS_FILE.write_text(f"[\n{lines}\n]\n", "utf-8")
    print(f"Areas: {len(areas)}")


if __name__ == "__main__":
    main()
