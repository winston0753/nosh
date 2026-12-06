"""Build data.json for the lunch-pick prototype.

Run from the repository root:

    python3 prototypes/lunch-pick/build_data.py data/pilot san-mateo-downtown

Inputs (kept outside this public repository, under the given pilot folder):
  catalog.json                       the full dish catalog
  <area>/restaurants.csv, hours.csv  restaurants and opening hours from the gathering skills
  <area>/menus/*.json                captured menus, one file per restaurant
  <area>/dish_matches.csv            menu lines matched to catalog dishes

Output: prototypes/lunch-pick/data.json (git-ignored). It holds no raw catalog
records: only each offered dish's name, country, role, meal fit and description,
plus a precomputed list of its 40 most similar offered dishes. The page ranks
from that list at "meal time" with no model call.

Similarity matches the catalog explorer: weighted Jaccard over ingredients
(centrality x rarity) and over tag attributes (rarity), plus spice and heaviness.
"""
import collections
import csv
import glob
import json
import math
import os
import re
import sys

pilot, area = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
catalog = json.load(open(os.path.join(pilot, "catalog.json"), encoding="utf-8"))["dishes"]
cat = {d["n"]: d for d in catalog}
base = os.path.join(pilot, area)
rest = {r["slug"]: r for r in csv.DictReader(open(os.path.join(base, "restaurants.csv"), encoding="utf-8"))}
items = {}
for f in glob.glob(os.path.join(base, "menus", "*.json")):
    for it in json.load(open(f, encoding="utf-8")).get("items") or []:
        items[it["line_id"]] = it


# Opening hours are captured as written ("4:30", "9 PM"); turn each span into minutes after midnight.
def parse_time(s):
    m = re.match(r"^(\d{1,2})(?::(\d{2}))?\s*(AM|PM|NOON)?", (s or "").strip().upper().replace(".", ""))
    if not m:
        return None, None
    ap = "PM" if m.group(3) == "NOON" else m.group(3)
    return (int(m.group(1)) % 12) * 60 + int(m.group(2) or 0), ap


def span(o, c):
    ov, oap = parse_time(o)
    cv, cap = parse_time(c)
    if ov is None or cv is None:
        return None
    if cap is None and oap is None:
        oap, cap = ("AM" if ov >= 360 else "PM"), "PM"
    if cap is None:
        cap = "PM" if oap == "AM" and cv <= ov else oap
    minutes = lambda v, ap: v + (720 if ap == "PM" else 0)
    if oap is None:
        oap = cap if minutes(ov, cap) < minutes(cv, cap) else "AM"
    a, b = minutes(ov, oap), minutes(cv, cap)
    return [a, b + 1440 if b <= a else b]


hours = collections.defaultdict(lambda: collections.defaultdict(list))
for h in csv.DictReader(open(os.path.join(base, "hours.csv"), encoding="utf-8")):
    for o, c in ((h["open"], h["close"]), (h["second_open"], h["second_close"])):
        if h["day"] and o and c and (s := span(o, c)):
            hours[h["slug"]][h["day"]].append(s)

# Offerings: clean matches only ("strong" from the word matcher, "judged" from review).
SKIP = re.compile(r"cater|party|tray|kids|children|family|bundle|extra|side|sauce|topping|add|suplement|drink|beverage", re.I)
offers = collections.defaultdict(dict)
for r in csv.DictReader(open(os.path.join(base, "dish_matches.csv"), encoding="utf-8")):
    if r["tier"] not in ("strong", "judged") or SKIP.search(r["section"] or ""):
        continue
    n = int(r["dish_n"])
    o = offers[r["restaurant"]].setdefault(n, dict(d=n, names=[], price=None))
    name = re.sub(r"\s+", " ", r["menu_name"]).strip()
    if name not in o["names"] and len(o["names"]) < 2:
        o["names"].append(name)
    price = items.get(r["line_id"], {}).get("price")
    if o["price"] is None and price:
        o["price"] = str(price)[:12]

used = sorted({n for rs in offers.values() for n in rs})

# Similarity between offered dishes, weighted by rarity across the whole catalog.
TAGS = ["format", "role", "protein", "starch", "method", "temp", "flavour", "texture"]
as_list = lambda v: v if isinstance(v, list) else [v]
ing_keys = lambda d: {k: max(c or 2 for nm, _, c in d["ing"] if nm.lower() == k) / 3 for k in {nm.lower() for nm, _, _ in d["ing"]}}
tag_keys = lambda d: [f"{k}:{v}" for k in TAGS for v in as_list(d.get(k)) if v and v != "none"]
N = len(catalog)
ing_df, tag_df = collections.Counter(), collections.Counter()
for d in catalog:
    ing_df.update(ing_keys(d).keys())
    tag_df.update(tag_keys(d))
vec = {}
for n in used:
    d = cat[n]
    vec[n] = ({k: w * math.log(N / ing_df[k]) for k, w in ing_keys(d).items()},
              {t: math.log(N / tag_df[t]) for t in tag_keys(d)}, d)


def wjaccard(a, b):
    shared, s, u = [], 0.0, 0.0
    for k in a.keys() | b.keys():
        x, y = a.get(k, 0), b.get(k, 0)
        s += min(x, y)
        u += max(x, y)
        if x and y:
            shared.append((min(x, y), k))
    return (s / u if u else 0), [k for _, k in sorted(shared, reverse=True)]


def similarity(x, y):
    (ai, at, ad), (bi, bt, bd) = vec[x], vec[y]
    ing, shared = wjaccard(ai, bi)
    att, _ = wjaccard(at, bt)
    num = 1 - (abs(ad["spice"] - bd["spice"]) / 3 + abs(ad["heavy"] - bd["heavy"]) / 2) / 2
    return 0.6 * ing + 0.4 * (0.85 * att + 0.15 * num), shared[:2]


nb = {}
for x in used:
    scored = sorted(((*similarity(x, y), y) for y in used if y != x), key=lambda t: -t[0])[:40]
    nb[x] = [[y, round(s, 3), ", ".join(sh)] for s, sh, y in scored]

out = dict(
    area=area,
    restaurants=[dict(name=rest[s]["name"], address=rest[s]["street_address"].split(", San Mateo")[0],
                      cuisine=rest[s]["primary_country"], website=rest[s]["website_url"],
                      hours=dict(hours[s]), offers=list(offers[s].values()))
                 for s in sorted(offers) if s in rest],
    dishes={n: dict(name=cat[n]["name"], country=cat[n]["primary"], role=cat[n]["role"], meal=cat[n]["meal"],
                    desc=cat[n]["desc"], fam=cat[n]["fam"]) for n in used},
    nb=nb,
)
with open(os.path.join(HERE, "data.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"{len(out['restaurants'])} restaurants, {sum(len(r['offers']) for r in out['restaurants'])} offerings, {len(used)} dishes")
