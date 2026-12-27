"""Mark which dishes the app's food limits leave out, in a finished data file of the personal build (D077).

    python3 prototypes/lunch-pick/add_limits.py DATA.json OUT.json --catalog catalog.json

It uses the server's own rule (services/api/app/recommendations/food_limits.py) on the catalog's facts and on each
restaurant's menu wording.  A dish gets `no`, the limits that leave it out everywhere; an offer gets `no` for what only
its menu line shows.  `limits` at the top says which limits the file knows about: the app offers no others.
Every catalog fact is generated and unreviewed, so this is a guess and never an allergy check.
Run it last, after build_data.py or add_areas.py.  The files are private: never commit them.
"""
import argparse
import collections
import importlib.util
import json
import os
import sys

RULE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../services/api/app/recommendations/food_limits.py")


def load_rule():
    spec = importlib.util.spec_from_file_location("nosh_food_limits", RULE)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # its dataclass looks itself up here
    spec.loader.exec_module(module)
    return module


def add_limits(data, catalog, rule):
    """A copy of `data` with the limits in it.  `catalog` is the list of dishes, by `n`."""
    by_id = {str(d["n"]): d for d in catalog}
    missing = sorted(set(data["dishes"]) - set(by_id), key=int)
    if missing:
        raise SystemExit(f"Not in this catalog: {', '.join(missing[:10])}. Use the one the data was built from.")
    facts = {
        n: rule.CatalogFacts(
            texts=(d["name"], d["desc"], *(i[0] for i in d["ing"])),
            proteins=frozenset(d["protein"]), contains=frozenset(d["contains"]), spice=d["spice"],
        )
        for n, d in by_id.items() if n in data["dishes"]
    }
    left_out = lambda n, words: [limit for limit in rule.FOOD_LIMITS if rule.shows_limited_food([limit], facts[n], words)]
    nothing = rule.CatalogFacts(texts=(), proteins=frozenset(), contains=frozenset(), spice=0)
    dishes = {}
    for n, dish in data["dishes"].items():
        no = left_out(n, ())
        dishes[n] = {k: v for k, v in dish.items() if k != "no"} | ({"no": no} if no else {})
    restaurants = []
    for r in data["restaurants"]:
        offers = []
        for o in r["offers"]:
            always = dishes[str(o["d"])].get("no", [])
            menu = [limit for limit in rule.FOOD_LIMITS if limit not in always and rule.shows_limited_food([limit], nothing, o["names"])]
            offers.append({k: v for k, v in o.items() if k != "no"} | ({"no": menu} if menu else {}))
        restaurants.append(r | {"offers": offers})
    return data | {"limits": list(rule.FOOD_LIMITS), "dishes": dishes, "restaurants": restaurants}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("data")
    p.add_argument("out")
    p.add_argument("--catalog", required=True)
    args = p.parse_args()
    with open(args.data, encoding="utf-8") as f:
        data = json.load(f)
    with open(args.catalog, encoding="utf-8") as f:
        catalog = json.load(f)["dishes"]
    out = add_limits(data, catalog, load_rule())
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    count = collections.Counter(limit for d in out["dishes"].values() for limit in d.get("no", []))
    print(f"{len(out['dishes'])} dishes; left out by", {limit: count[limit] for limit in out["limits"]})


if __name__ == "__main__":
    main()
