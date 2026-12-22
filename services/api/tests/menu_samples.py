"""An invented MealMe pull for tests, laid out like a real one.  No real menu content."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

# In a real pull this equals the store's location.  Here it differs, so that a test
# can tell which of the two was read.
SEARCH_CENTRE = {"latitude": 37.0, "longitude": -122.0}


def line(name: str, price: str | None = "12.50", **changes: Any) -> dict[str, Any]:
    return {"section": "", "name": name, "description": "", "price": price, **changes}


def _write(path: Path, document: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document), encoding="utf-8")


def write_store(
    area: Path,
    slug: str,
    provider_id: str,
    lines: list[dict[str, Any]],
    *,
    verdict: str = "match",
    retrieved_on: str = "2026-12-01",
    location: dict[str, float] | None = None,
    raw: bool = True,
    retry: bool = False,
    name: str | None = None,
    service: object = "grubhub",
) -> None:
    """Write one store's files.  ``matched`` on a line is its (dish number, tier)."""
    items = [
        {
            "line_id": f"{slug}-mm-{n:04}",
            "source_url": f"https://menus.example/{provider_id}",
            "retrieved_on": retrieved_on,
            **{key: value for key, value in item.items() if key != "matched"},
        }
        for n, item in enumerate(lines, start=1)
    ]
    menu = {
        "slug": slug,
        "name": slug,
        "match_verdict": verdict,
        "mealme_id": provider_id,
        "retrieved_on": retrieved_on,
        "items": items,
    }
    _write(area / "menus" / f"{slug}.json", menu)

    store = {"id": provider_id, "name": name or f"Store {slug}", "address": "1 Invented St"}
    store["location"] = {"latitude": 37.79, "longitude": -122.4} if location is None else location
    store["service"] = {"id": service}
    answer = {"data": {"location": SEARCH_CENTRE, "restaurants": [store]}}
    if retry:
        _write(area / "search" / f"{slug}.json", {"response": {"data": {"restaurants": []}}})
    file_name = f"{slug}.retry.json" if retry else f"{slug}.json"
    _write(area / "search" / file_name, {"response": answer})

    if raw:
        raw_items = [
            {
                "id": f"{provider_id}{n:03}",
                "name": item["name"],
                "description": item["description"],
                "priceCents": round(float(item["price"] or 0) * 100),
                "imageUrl": "https://images.example/never-stored.jpg",
            }
            for n, item in enumerate(items, start=1)
        ]
        data = {"restaurantId": provider_id, "items": raw_items}
        _write(area / "menus_raw" / f"{slug}.json", {"response": {"data": data}})

    _append(area / "restaurants.csv", ["slug", "name"], [[slug, slug]])
    _append(
        area / "dish_matches.csv",
        ["line_id", "menu_name", "dish_n", "tier"],
        [
            [item["line_id"], item["name"], *source.get("matched", ("", "none"))]
            for item, source in zip(items, lines, strict=True)
        ],
    )


def _append(path: Path, header: list[str], rows: list[list[Any]]) -> None:
    """Add rows, replacing those that start with the same value."""
    kept: list[list[Any]] = []
    if path.exists():
        with path.open(newline="", encoding="utf-8") as file:
            new = {row[0] for row in rows}
            kept = [row for row in list(csv.reader(file))[1:] if row[0] not in new]
    with path.open("w", newline="", encoding="utf-8") as file:
        csv.writer(file).writerows([header, *kept, *rows])
