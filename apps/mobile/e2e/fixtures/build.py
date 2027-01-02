"""Builds the invented data of the browser tests from dishes.txt and restaurants.txt.

    python3 e2e/fixtures/build.py      # from apps/mobile; needs only Python

It writes pilot-data.json: what the app bundles in place of assets/pilot/data.json, in the same shape
(src/personal/types.ts). Commit it, so that the phone's own mode needs no Python. The test database gets the same
restaurants, and the same dishes beside the catalog's 500-dish sample (e2e/server/prepare.py calls `build`).

No restaurant, address, menu or price in them is real. How alike two dishes are is worked out as in
prototypes/lunch-pick/build_data.py; the food marks come from prototypes/lunch-pick/add_limits.py itself.
"""

import collections
import importlib.util
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
USUAL = {day: [[660, 1260]] for day in DAYS}


def rows(name):
    for line in (HERE / name).read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            yield [cell.strip() for cell in line.split("|")]


def words(cell):
    return [word.strip() for word in cell.split(",") if word.strip()]


def read_dish(cells):
    n, name, country, kind, protein, starch, method, fam, spice, flavour, texture, contains, ings, desc = cells
    protein = words(protein) or ["none"]
    marks = [p for p in protein if p in ("pork", "beef", "fish", "shellfish", "egg")] + words(contains)
    if "cheese" in protein:
        marks.append("dairy")
    if "tofu" in protein:
        marks.append("soy")
    if starch in ("bread", "wheat dough", "wheat noodle", "flatbread"):
        marks.append("gluten")
    if starch == "flatbread":  # the catalog has no such starch
        starch = "bread"
    return {
        "n": int(n), "name": name, "aliases": [], "primary": country, "secondary": "", "tags": [], "parent": "",
        "adapt": [], "orderable": True, "format": kind, "role": "main", "protein": protein, "starch": starch,
        "method": words(method), "spice": int(spice), "heavy": 2, "temp": "cold" if method == "raw" else "hot",
        "flavour": words(flavour), "texture": words(texture), "contains": list(dict.fromkeys(marks)),
        "fam": int(fam), "meal": "either",
        "ing": [[i.lstrip("*"), "base", 3] if i.startswith("*") else [i, "seasoning", 2] for i in words(ings)],
        "desc": desc, "note": "",
    }  # fmt: skip


def read_restaurant(cells):
    name, area, point, address, cuisine, hours, chain, offers = cells
    if hours == "usual":
        open_ = USUAL
    else:
        open_ = {d: [[int(m) for m in span.split("-")]] for d, _, span in (h.partition("=") for h in hours.split())}
    menu = [offer.split(":") for offer in offers.split()]
    return {
        "name": name, "area": area, "address": address, "at": [float(x) for x in point.split(",")],
        "cuisine": cuisine, "website": f"https://restaurant-{address.split()[0]}.example/", "hours": open_,
        "offers": [{"d": int(d), "price": None if price == "-" else price} for d, price in menu],
        **({"chain": True} if chain else {}),
    }  # fmt: skip


TAGS = ("format", "role", "protein", "starch", "method", "temp", "flavour", "texture")


def likeness(catalog, used):
    """Each dish's 40 most alike, as [dish, 0 to 1, what they share]: weighted Jaccard over ingredients and tags."""

    def as_list(value):
        return value if isinstance(value, list) else [value]

    ings = {d["n"]: {i[0].lower(): i[2] / 3 for i in d["ing"]} for d in catalog}
    tags = {d["n"]: {f"{k}:{v}" for k in TAGS for v in as_list(d[k]) if v != "none"} for d in catalog}
    by_id = {d["n"]: d for d in catalog}
    size = len(catalog)
    ing_count = collections.Counter(k for v in ings.values() for k in v)
    tag_count = collections.Counter(k for v in tags.values() for k in v)
    ing_w = {n: {k: w * math.log(size / ing_count[k]) for k, w in ings[n].items()} for n in used}
    tag_w = {n: {k: math.log(size / tag_count[k]) for k in tags[n]} for n in used}

    def jaccard(a, b):
        keys = a.keys() | b.keys()
        most = sum(max(a.get(k, 0), b.get(k, 0)) for k in keys)
        return sum(min(a.get(k, 0), b.get(k, 0)) for k in keys) / most if most else 0

    def score(x, y):
        a, b = by_id[x], by_id[y]
        near = 1 - (abs(a["spice"] - b["spice"]) / 3 + abs(a["heavy"] - b["heavy"]) / 2) / 2
        value = 0.6 * jaccard(ing_w[x], ing_w[y]) + 0.4 * (0.85 * jaccard(tag_w[x], tag_w[y]) + 0.15 * near)
        shared = sorted(ing_w[x].keys() & ing_w[y].keys(), key=lambda k: (-min(ing_w[x][k], ing_w[y][k]), k))
        return round(value, 3), ", ".join(shared[:2])

    nb = {}
    for x in used:
        scored = sorted(((*score(x, y), y) for y in used if y != x), key=lambda t: (-t[0], t[2]))
        nb[str(x)] = [[y, s, shared] for s, shared, y in scored[:40]]
    return nb


def load_module(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def build():
    """The app's data, and a catalog file for the API."""
    mine = [read_dish(cells) for cells in rows("dishes.txt")]
    taken = {d["n"] for d in mine}, {d["name"].casefold() for d in mine}
    sample = json.loads((REPO / "catalog/catalog-sample.json").read_text(encoding="utf-8"))
    kept = [
        d
        for d in sample["dishes"]
        if d["n"] not in taken[0] and not taken[1] & {x.casefold() for x in (d["name"], *d["aliases"])}
    ]
    # A base dish must be in the file, and only its own dishes name it.
    names = {d["name"] for d in kept}
    kept = [d if d["parent"] in names else d | {"parent": ""} for d in kept]
    catalog = mine + kept
    by_id = {d["n"]: d for d in catalog}

    restaurants = [read_restaurant(cells) for cells in rows("restaurants.txt")]
    used = sorted({o["d"] for r in restaurants for o in r["offers"]} | taken[0])
    for r in restaurants:
        r["offers"] = [{"d": o["d"], "names": [by_id[o["d"]]["name"]], "price": o["price"]} for o in r["offers"]]
    data = {
        "area": "Invented Bay",
        "built": "2027-01-01",
        "credits": ["Invented data for tests. No restaurant, menu or price here is real."],
        "restaurants": restaurants,
        "dishes": {
            str(n): {
                "name": by_id[n]["name"], "country": by_id[n]["primary"], "role": by_id[n]["role"],
                "meal": by_id[n]["meal"], "desc": by_id[n]["desc"], "fam": by_id[n]["fam"],
            }
            for n in used
        },
        "nb": likeness(catalog, used),
    }  # fmt: skip
    limits = load_module(REPO / "prototypes/lunch-pick/add_limits.py")
    data = limits.add_limits(data, catalog, limits.load_rule())
    return data, {"version": sample["version"], "sample_of": "browser tests: invented", "dishes": catalog}


def main():
    data, catalog = build()
    (HERE / "pilot-data.json").write_text(json.dumps(data, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(data['restaurants'])} restaurants, {len(data['dishes'])} dishes ({len(catalog['dishes'])} in the catalog)")


if __name__ == "__main__":
    main()
