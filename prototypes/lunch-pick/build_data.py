"""Build data.json for the lunch-pick prototype.

Run from the repository root:

    python3 prototypes/lunch-pick/build_data.py data/pilot san-mateo-downtown [output.json]

Inputs (kept outside this public repository, under the given pilot folder):
  catalog.json                       the full dish catalog
  <area>/restaurants.csv, hours.csv  restaurants and opening hours from the gathering skills
  <area>/menus/*.json                captured menus, one file per restaurant
  <area>/dish_matches.csv            menu lines matched to catalog dishes

Output: prototypes/lunch-pick/data.json (git-ignored) unless a path is given. It holds no raw catalog
records: only each matched dish's name, country, role, meal fit and description,
plus a precomputed list of its 40 most similar matched dishes. The page ranks
from that list at "meal time" with no model call.

Similarity matches the catalog explorer: weighted Jaccard over ingredients
(centrality x rarity) and over tag attributes (rarity), plus spice and heaviness.
"""
import collections
import csv
import datetime
import glob
import json
import math
import os
import re
import sys

pilot, area = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
out_path = sys.argv[3] if len(sys.argv) > 3 else os.path.join(HERE, "data.json")
catalog = json.load(open(os.path.join(pilot, "catalog.json"), encoding="utf-8"))["dishes"]
cat = {d["n"]: d for d in catalog}
base = os.path.join(pilot, area)
rest = {r["slug"]: r for r in csv.DictReader(open(os.path.join(base, "restaurants.csv"), encoding="utf-8"))}
items = {}
for f in glob.glob(os.path.join(base, "menus", "*.json")):
    lines = json.load(open(f, encoding="utf-8")).get("items") or []
    # A menu whose every price is a bare number of three digits or more ("1111") is written in cents.
    prices = [str(it["price"]) for it in lines if it.get("price")]
    if len(prices) >= 3 and all(re.fullmatch(r"\d{3,}", p) for p in prices):
        for it in lines:
            if it.get("price"):
                it["price"] = f"{int(it['price']) / 100:.2f}"
    for it in lines:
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


def overlap(xs, ys):
    return sorted([max(a, c), min(b, d)] for a, b in xs for c, d in ys if max(a, c) < min(b, d))


DAYTIME_END = 16 * 60


def agreed_hours(sources):
    """The spans every source agrees on, so a place is never called open when one of its own pages says closed.

    A source that says closed (no spans) closes the day.  One that lists only evening hours says
    nothing about the daytime, so it does not close it.
    """
    daytime = any(a < DAYTIME_END for spans in sources for a, _ in spans)
    merged = None
    for spans in sources:
        if daytime and spans and all(a >= DAYTIME_END for a, _ in spans):
            spans = [[0, DAYTIME_END], *spans]
        merged = sorted(spans) if merged is None else overlap(merged, spans)
    return merged or []


by_source = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(list)))
for h in csv.DictReader(open(os.path.join(base, "hours.csv"), encoding="utf-8")):
    # "Breakfast service only" is when one menu is served, not when the restaurant is open.
    if re.search(r"(breakfast|brunch|lunch|dinner) service only", h["note"] or "", re.I):
        continue
    if h["day"] and "closed" in (h["open"] or "").lower():
        by_source[h["slug"]][h["day"]][h["source_url"]] = []
    for o, c in ((h["open"], h["close"]), (h["second_open"], h["second_close"])):
        if h["day"] and o and c and (s := span(o, c)):
            by_source[h["slug"]][h["day"]][h["source_url"]].append(s)
hours = {slug: {day: agreed_hours(list(src.values())) for day, src in days.items()} for slug, days in by_source.items()}

# Offerings: clean matches only ("strong" from the word matcher, "judged" from review).
SKIP = re.compile(r"cater|party|tray|kids|children|family|bundle|extra|side|sauce|topping|add|suplement|drink|beverage", re.I)
# Some menus give away what they are only in their address: a tray for ten, a children's menu, a 4 PM happy hour.
SKIP_SOURCE = re.compile(r"cater|party|tray|kids|children|happy.?hour", re.I)
BREAKFAST = re.compile(r"^(?!.*lunch).*(breakfast|desayuno)", re.I | re.S)
STARTER = re.compile(r"appeti[sz]er|starter|\bapp -", re.I)
# Which menu's wording and price to show when a dish is on several: the one served at lunch first.
MENU_ORDER = {"lunch": 0, "all-day": 1, "takeout": 2, "other": 3, "specials": 4, "brunch": 5, "dinner": 6}


def short_price(price):
    """The price as written; a long list of sizes becomes "from $1.11", or None if no amount is marked with $."""
    p = re.sub(r"\s+", " ", str(price or "")).strip()
    if len(p) <= 12:
        return p or None
    amounts = re.findall(r"\$ ?(\d+(?:\.\d+)?)", re.sub(r"\([^()]*\badd\b[^()]*\)|(?<=\d),(?=\d{3})", "", p, flags=re.I))
    return f"from ${min(amounts, key=float)}" if amounts else None


matches = [r for r in csv.DictReader(open(os.path.join(base, "dish_matches.csv"), encoding="utf-8"))
           if r["tier"] in ("strong", "judged") and not SKIP.search(r["section"] or "")]
line = lambda r: items.get(r["line_id"], {})
page = lambda r: (line(r).get("source_url") or "").rsplit("//", 1)[-1].partition("/")[2]


def for_lunch(r):
    """Whether this menu line is a lunch by itself: not on a dinner or breakfast menu, and not a starter."""
    return (line(r).get("menu") != "dinner" and not BREAKFAST.search(f"{r['section']} {page(r)}")
            and not STARTER.search(r["section"] or ""))


offers = collections.defaultdict(dict)
for r in sorted(matches, key=lambda r: (not for_lunch(r), MENU_ORDER.get(line(r).get("menu"), 3))):
    if SKIP_SOURCE.search(page(r)):
        continue
    n = int(r["dish_n"])
    o = offers[r["restaurant"]].setdefault(n, dict(d=n, names=[], price=None, lunch=False))
    name = re.sub(r"\s+", " ", r["menu_name"]).strip()
    if name not in o["names"] and len(o["names"]) < 2:
        o["names"].append(name)
    if o["price"] is None:
        o["price"] = short_price(line(r).get("price"))
    if for_lunch(r):
        o["lunch"] = True
# "lunch" is written only when false: there the dish is only a starter, or only on a dinner or breakfast menu.
for o in (o for rs in offers.values() for o in rs.values()):
    if o["lunch"]:
        del o["lunch"]

# Every matched dish keeps its record, even one offered nowhere now, so a taste already saved still works.
used = sorted({int(r["dish_n"]) for r in matches})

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
    built=datetime.date.today().isoformat(),
    restaurants=[dict(name=rest[s]["name"], address=rest[s]["street_address"].split(", San Mateo")[0],
                      cuisine=rest[s]["primary_country"], website=rest[s]["website_url"],
                      hours=hours.get(s, {}), offers=list(offers[s].values()))
                 for s in sorted(offers) if s in rest],
    dishes={n: dict(name=cat[n]["name"], country=cat[n]["primary"], role=cat[n]["role"], meal=cat[n]["meal"],
                    desc=cat[n]["desc"], fam=cat[n]["fam"]) for n in used},
    nb=nb,
)
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"{len(out['restaurants'])} restaurants, {sum(len(r['offers']) for r in out['restaurants'])} offerings, {len(used)} dishes")
