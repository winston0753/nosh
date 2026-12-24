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

With --decisions, dishes decided on one by one are taken from a delivery-menu pull:

    python3 prototypes/lunch-pick/build_data.py data/pilot san-mateo-downtown out.json \
        --catalog catalog-1.4.json.gz --decisions decisions.csv --pull menus-load --hours hours-extra.csv \
        --line-fixes line-fixes.csv

  --catalog    another catalog file, plain or gzipped
  --decisions  a CSV with the columns store ("<area>/<slug>"), dish_id, decision (approve or reject) and
               menu_says ("Name: description", several joined by " | "); decisions_csv.py makes it
               It may be given twice: a later file corrects the earlier ones, dish by dish
  --pull       the pull the decisions were made on: <area>/restaurants.csv and <area>/menus/<slug>.json
  --line-fixes a small CSV of corrections that no rule can find, with the columns store, dish_id, menu_says,
               lunch and, optionally, own_line.  For an approved dish, menu_says is the pull's line to show instead
               of the reviewed one, written the same way, and own_line the line_id of the line to show on the
               restaurant's own menu; the dish's other lines there are then left out.  lunch is "no" when the dish
               is not a lunch there, for any dish offered; with an empty dish_id, no dish of the restaurant is
  --hours      a further hours file with the columns of hours.csv; it may use the pull's slugs

An approved dish becomes an offering, a rejected one is left out, and every other match stays as it was,
unless the review gave its menu line to another dish.  An approved dish shows the line that was reviewed: the
restaurant's own copy of it first, then the pull's, then the restaurant's other lines for the dish.
With decisions, a line that says it serves two or more gives no price.
A pull says nothing about when or how a dish is served: its "section" is a list of option groups
("Choose a size / Extra sauce").  So the section rules below are never applied to it, only to the
restaurant's own menu when that lists the dish too; a tray, a half pan or a children's portion in the
pull is recognized by the line's name.

Similarity matches the catalog explorer: weighted Jaccard over ingredients
(centrality x rarity) and over tag attributes (rarity), plus spice and heaviness.
"""
import argparse
import collections
import csv
import datetime
import glob
import gzip
import json
import math
import os
import re
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
parser = argparse.ArgumentParser(description="Build data.json for the lunch-pick prototype.")
parser.add_argument("pilot")
parser.add_argument("area")
parser.add_argument("output", nargs="?", default=os.path.join(HERE, "data.json"))
parser.add_argument("--catalog")
parser.add_argument("--decisions", action="append", default=[])
parser.add_argument("--pull")
parser.add_argument("--line-fixes")
parser.add_argument("--hours", action="append", default=[])
args = parser.parse_args()
if bool(args.decisions) != bool(args.pull):
    parser.error("--decisions and --pull go together")
if args.line_fixes and not args.decisions:
    parser.error("--line-fixes needs --decisions")
pilot, area, out_path = args.pilot, args.area, args.output
catalog_path = args.catalog or os.path.join(pilot, "catalog.json")
with (gzip.open if catalog_path.endswith(".gz") else open)(catalog_path, "rt", encoding="utf-8") as f:
    catalog = json.load(f)["dishes"]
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


# The decisions, and the pull they were made on.  The pull has its own slug for some restaurants we already know.
squash = lambda s: re.sub(r"\s+", " ", s or "").strip()
LATIN_WORD = re.compile(r"[^\W\d_]{2}")
latin_only = lambda s: re.sub(r"[^\W\d_]", lambda m: m[0] if "LATIN" in unicodedata.name(m[0], "") else " ", s)


# A final s that is not a plural: "bass", "swiss", "asparagus", "hummus", "debris".
one = lambda word: word[:-1] if len(word) > 3 and re.search(r"[^\W\d_](?<![sui])s$", word) else word


def plain(s):
    """The words of a menu line's name, to tell whether two menus mean the same line.

    Leaves out capitals, punctuation, a leading item code ("Z2.", "14)") and, beside Latin words, any other script:
    "Z2.月亮湯 Moon Soup" is "moon soup".  A plural s does not count.  A number without "." or ")" is part of the name ("2 pcs").
    """
    s = unicodedata.normalize("NFKC", s or "").strip()
    if code := re.match(r"[A-Za-z]{0,2}\d+[.)](?!\d)", s):  # some menus repeat the code before the second language
        s = re.sub(rf"(?<!\w){re.escape(code[0])}(?!\d)", " ", s)
    s = latin_only(s) if LATIN_WORD.search(latin_only(s)) else s
    return " ".join(map(one, re.findall(r"\w+", s.replace("&", " and ").casefold()))) or squash(s).casefold()


STREET = {"avenue": "ave", "street": "st", "east": "e", "west": "w", "north": "n", "south": "s"}
street = lambda r: " ".join(STREET.get(w, w) for w in re.findall(r"\w+", r["street_address"].lower().split(",")[0]))
name_words = lambda r: set(re.findall(r"\w+", r["name"].lower())) - {"san", "mateo", "restaurant", "the", "and", "of"}


def known_slug(r):
    """The slug we already use for a pulled restaurant: the same slug, or the same address and name."""
    if r["slug"] in rest:
        return r["slug"]
    for k in rest.values():
        a, b = name_words(k), name_words(r)
        if street(k) == street(r) and a and b and (a <= b or b <= a):
            return k["slug"]
    return r["slug"]


decided, decided_in, pulled_lines, slug_of, ever_approved = {}, {}, {}, {}, set()
for path, d in ((path, d) for path in args.decisions for d in csv.DictReader(open(path, encoding="utf-8-sig"))):
    store, choice = d["store"], d["decision"].strip().lower()
    pull_area, pull_slug = store.split("/")
    if choice not in ("approve", "reject"):
        raise SystemExit(f"{store} {d['dish_id']}: the decision must be approve or reject, not {choice!r}")
    if store not in pulled_lines:
        with open(os.path.join(args.pull, pull_area, "restaurants.csv"), encoding="utf-8") as f:
            r = next((r for r in csv.DictReader(f) if r["slug"] == pull_slug), None)
        if r is None:
            raise SystemExit(f"{store} is not in the pull's restaurants.csv")
        slug_of[pull_slug] = known_slug(r)
        rest.setdefault(slug_of[pull_slug], {**r, "website_url": None})
        with open(os.path.join(args.pull, pull_area, "menus", f"{pull_slug}.json"), encoding="utf-8") as f:
            pulled_lines[store] = json.load(f)["items"]
    key = slug_of[pull_slug], int(d["dish_id"])
    if key in decided and decided_in[key] == path:
        if decided[key][0] != choice:
            raise SystemExit(f"{store} {d['dish_id']}: both approved and rejected")
        continue
    if choice == "approve":
        ever_approved.add(key[1])
    decided[key], decided_in[key] = (choice, store, d["menu_says"]), path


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
hour_rows = [(path, h) for path in (os.path.join(base, "hours.csv"), *args.hours)
             for h in csv.DictReader(open(path, encoding="utf-8-sig"))]
for path, h in hour_rows:
    h["slug"] = slug_of.get(h["slug"], h["slug"])
    source = path, h["source_url"]
    # "Breakfast service only" is when one menu is served, not when the restaurant is open.
    if re.search(r"(breakfast|brunch|lunch|dinner) service only", h["note"] or "", re.I):
        continue
    if h["day"] and "closed" in (h["open"] or "").lower():
        by_source[h["slug"]][h["day"]][source] = []
    for o, c in ((h["open"], h["close"]), (h["second_open"], h["second_close"])):
        if h["day"] and o and c and (s := span(o, c)):
            by_source[h["slug"]][h["day"]][source].append(s)
hours = {slug: {day: agreed_hours(list(src.values())) for day, src in days.items()} for slug, days in by_source.items()}

# Offerings: clean matches only ("strong" from the word matcher, "judged" from review).
SKIP = re.compile(r"cater|party|tray|kids|children|family|bundle|extra|side|sauce|topping|add|suplement|drink|beverage", re.I)
# Some menus give away what they are only in their address: a tray for ten, a children's menu, a 4 PM happy hour.
SKIP_SOURCE = re.compile(r"cater|party|tray|kids|children|happy.?hour", re.I)
BREAKFAST = re.compile(r"^(?!.*lunch).*(breakfast|desayuno)", re.I | re.S)
STARTER = re.compile(r"appeti[sz]er|starter|\bapp -|\bspring rolls?\b", re.I)
# A combo or a package holds more than the dish ("Combo B: soup and rice", "#4 Soup, Rice, and Stew"), so its price and
# wording come after those of the dish by itself.
COMBO = re.compile(r"\bcombos?\b|\bpackages?\b|\bmeal deals?\b|^#\s?\d+\b.*,.*\band\b", re.I)
MARKET_PRICE = re.compile(r"\W*(mp|market price)\W*", re.I)
# Which menu's wording and price to show when a dish is on several: the one served at lunch first.
MENU_ORDER = {"lunch": 0, "all-day": 1, "takeout": 2, "other": 3, "specials": 4, "brunch": 5, "dinner": 6, "delivery": 7}
# A side order says nothing about lunch, but its price is the restaurant's own.
SIDE = re.compile(r"\bsides?\b", re.I)
# In a pull only the name gives a tray, a half pan or a children's portion away.
SKIP_NAME = re.compile(r"\b(cater(ing|ed)?|party|trays?|kids?|children|(1/2|half|full) pan)\b", re.I)


def short_price(price):
    """The price as written; a long list of sizes becomes "from $1.11", or None if no amount is marked with $."""
    p = re.sub(r"\s+", " ", str(price or "")).strip()
    if len(p) <= 12:
        return p or None
    amounts = re.findall(r"\$ ?(\d+(?:\.\d+)?)", re.sub(r"\([^()]*\badd\b[^()]*\)|(?<=\d),(?=\d{3})", "", p, flags=re.I))
    return f"from ${min(amounts, key=float)}" if amounts else None


own_lines = list(csv.DictReader(open(os.path.join(base, "dish_matches.csv"), encoding="utf-8")))
matched = [r for r in own_lines if r["tier"] in ("strong", "judged")]
matches = [r for r in matched if not SKIP.search(r["section"] or "")]
line = lambda r: items.get(r["line_id"], {})
page = lambda r: (line(r).get("source_url") or "").rsplit("//", 1)[-1].partition("/")[2]


def for_lunch(r):
    """Whether this menu line is a lunch by itself: not on a dinner or breakfast menu, and not a starter."""
    if "lunch" in r:  # from a pull
        return r["lunch"]
    return (line(r).get("menu") != "dinner" and not BREAKFAST.search(f"{r['section']} {page(r)}")
            and not STARTER.search(r["section"] or ""))


def amount(price):
    """A pull's price as a number; 0 when there is none, which is also how a pull writes a missing price."""
    p = str(price or "").strip().lstrip("$").strip()
    return float(p) if re.fullmatch(r"\d+(\.\d*)?|\.\d+", p) else 0


MANY = r"([2-9]|\d{2,}|two|three|four|five|six)\b"
SERVES_MANY = re.compile(rf"\b(serves|feeds)\s+(up to\s+)?{MANY}|\b{MANY}\s*(servings?|people|persons)\b", re.I)
FOR_MANY = re.compile(rf"\bfor\s+{MANY}\s*(\)|$)", re.I)


def serves_many(it, section=""):
    """Whether a menu line says in words that it serves two or more: "(3 servings)", "Serves 5-7", "(for two)"."""
    words = (section, it.get("name"), it.get("description"), it.get("options"))
    return bool(FOR_MANY.search(squash(it.get("name")))) or any(SERVES_MANY.search(squash(str(w or ""))) for w in words)


def own_price(r):
    """The price of a line on the restaurant's own menu; with decisions, none when the line serves two or more."""
    if args.decisions and serves_many({**line(r), "name": r["menu_name"]}, r["section"]):
        return None
    return short_price(line(r).get("price"))


def single_price(it, store):
    """The line's price, or that of one portion when the line is a tray or serves several; None if there is none.

    Some trays carry the dish's plain name; only a price over three times that of the same name elsewhere
    in the pull gives them away.
    """
    same = [x for x in pulled_lines[store]
            if amount(x.get("price")) and plain(x["name"]) == plain(it["name"]) and not serves_many(x)]
    least = min(same, key=lambda x: amount(x["price"]), default=None)
    if least and amount(it.get("price")) > (1 if serves_many(it) else 3) * amount(least["price"]):
        return least["price"]
    return it.get("price") if amount(it.get("price")) and not serves_many(it) else None


def lines_said(store, menu_says):
    """The pull's lines that a decision was made on."""
    says = f" | {squash(menu_says)} | "
    text = lambda it: ": ".join(filter(None, (squash(it["name"]), squash(it.get("description")))))
    return [it for it in pulled_lines[store] if f" | {text(it)} | " in says]


def approved_rows(slug, n, store, menu_says):
    """The menu lines behind an approved dish, with a rank: the restaurant's own copy of the reviewed line first,
    then the pull's, then the restaurant's other lines matched to the dish."""
    fix_says, own_line = fixes.get((slug, n), ("", ""))
    pulled = lines_said(store, fix_says or menu_says)
    names = {plain(it["name"]) for it in pulled}
    ids = {r["line_id"] for r in matched if int(r["dish_n"]) == n}
    own = [{**r, "dish_n": n, "rank": 0 if r["line_id"] == own_line or plain(r["menu_name"]) in names else 2} for r in own_lines
           if r["restaurant"] == slug and (r["line_id"] in {*ids, own_line} or plain(r["menu_name"]) in names)]
    if own_line:
        own = [r for r in own if r["line_id"] == own_line]
    elif fix_says:
        own = [r for r in own if r["rank"] == 0]
    # A tray or a children's portion on the restaurant's own menu says nothing about the dish itself.
    own = [r for r in own if not SKIP_SOURCE.search(f"{r['section']} {page(r)}")]
    rows = [r for r in own if not SKIP.search(r["section"] or "")]
    rows += [{**r, "lunch": False} for r in own if SIDE.search(r["section"] or "")]
    for i, it in enumerate(it for it in pulled if not SKIP_NAME.search(it["name"])):
        line_id = f"pull {slug} {n} {i}"
        items[line_id] = dict(menu="delivery", price=single_price(it, store))
        # The restaurant's own menu, where it lists the dish, says whether it is a lunch; a pull cannot.
        rows.append(dict(line_id=line_id, restaurant=slug, dish_n=n, section="", menu_name=it["name"], lunch=not own, rank=1))
    if rows:
        return rows, None
    return [], "its menu lines are all trays or children's portions" if pulled or own else "no menu line has this wording"


fixes, not_lunch = {}, set()
for d in csv.DictReader(open(args.line_fixes, encoding="utf-8-sig")) if args.line_fixes else ():
    store, says, own_line, lunch = d["store"], squash(d["menu_says"]), squash(d.get("own_line")), d["lunch"].strip().lower()
    slug, n = store.split("/")[-1], int(d["dish_id"]) if d["dish_id"].strip() else None
    slug = slug_of.get(slug, slug)
    where = f"{store} {n or '(every dish)'}"
    if lunch not in ("", "no") or not (says or own_line or lunch):
        raise SystemExit(f"{where}: a line fix needs a menu line, or lunch set to no")
    if says or own_line:
        if decided.get((slug, n), ())[:2] != ("approve", store):
            raise SystemExit(f"{where}: a line fix needs an approved dish")
        if says and not lines_said(store, says):
            raise SystemExit(f"{where}: no menu line has the wording of its line fix")
        if own_line and own_line not in {r["line_id"] for r in own_lines if r["restaurant"] == slug}:
            raise SystemExit(f"{where}: the restaurant's own menu has no line {own_line}")
        fixes[slug, n] = says, own_line
    if lunch:
        not_lunch.add((slug, n, where))

# Every matched dish keeps its record, even one offered nowhere now, so a taste already saved still works.  So does a
# dish that one decisions file approved and a later one rejected.
used = {int(r["dish_n"]) for r in matches} | (ever_approved & cat.keys())
undecided = [r for r in matches if (r["restaurant"], int(r["dish_n"])) not in decided]
# A menu line is one dish.  Where the review gave a line to another dish, the earlier match of that line goes,
# and with it the earlier dish, unless the restaurant has another line for it.
given = {(slug, plain(it["name"])) for (slug, n), (choice, store, says) in decided.items() if choice == "approve"
         for words in (says, fixes.get((slug, n), ("", ""))[0]) for it in lines_said(store, words)}
before = {(r["restaurant"], int(r["dish_n"])) for r in undecided}
given_own = {own_line for _, own_line in fixes.values()}
undecided = [r for r in undecided if (r["restaurant"], plain(r["menu_name"])) not in given and r["line_id"] not in given_own]
replaced = sorted(before - {(r["restaurant"], int(r["dish_n"])) for r in undecided})
matches, left_out = list(undecided), []
for (slug, n), (choice, store, menu_says) in decided.items():
    if choice == "approve":
        rows, reason = approved_rows(slug, n, store, menu_says) if n in cat else ([], "not in the catalog")
        matches += rows
        if reason:
            left_out.append(f"{store} {n} ({cat[n]['name'] if n in cat else '?'}): {reason}")
used = sorted(used | {int(r["dish_n"]) for r in matches})

is_combo = lambda r: bool(COMBO.search(r["section"] or "") or COMBO.search(squash(r["menu_name"])))
at_market_price = lambda r: bool(MARKET_PRICE.fullmatch(str(line(r).get("price") or "")))
offers = collections.defaultdict(dict)
for r in sorted(matches, key=lambda r: (r.get("rank", 0), not for_lunch(r), is_combo(r), at_market_price(r),
                                        MENU_ORDER.get(line(r).get("menu"), 3))):
    if SKIP_SOURCE.search(page(r)):
        continue
    n = int(r["dish_n"])
    o = offers[r["restaurant"]].setdefault(n, dict(d=n, names=[], price=None, lunch=False))
    name = squash(r["menu_name"])
    # A pull often repeats the restaurant's own wording with other capitals or item codes.
    if "lunch" in r and plain(name) in map(plain, o["names"]):
        name = o["names"][0]
    if name not in o["names"] and len(o["names"]) < 2:
        o["names"].append(name)
    if o["price"] is None:
        o["price"] = short_price(line(r)["price"]) if r.get("rank") == 1 else own_price(r)
    if for_lunch(r):
        o["lunch"] = True
for slug, n, where in not_lunch:
    found = [o for d, o in offers.get(slug, {}).items() if n in (None, d)]
    if not found:
        raise SystemExit(f"{where}: a line fix needs a dish offered there")
    for o in found:
        o["lunch"] = False
# "lunch" is written only when false: there the dish is only a starter, or only on a dinner or breakfast menu.
for o in (o for rs in offers.values() for o in rs.values()):
    if o["lunch"]:
        del o["lunch"]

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

# The app shows the area to the user: "example-town-downtown" reads "Downtown Example Town".
words = area.replace("-", " ").title().split()
area_name = " ".join(["Downtown", *words[:-1]] if words[1:] and words[-1] == "Downtown" else words)

out = dict(
    area=area_name,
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
if args.decisions:
    count = collections.Counter(choice for choice, _, _ in decided.values())
    print(f"{count['approve']} approved, {len(left_out)} of them without an offering; {count['reject']} rejected")
    for reason in left_out:
        print("  no offering:", reason)
    print(f"{len(replaced)} earlier matches left out, because the review gave their menu line to another dish:")
    for slug, n in replaced:
        print(f"  {slug}: {n} ({cat[n]['name']})")
    shops = {slug for slug, _ in decided}
    kept = collections.Counter(s for s, o in {(r["restaurant"], int(r["dish_n"])) for r in undecided} if s in shops and o in offers[s])
    print(f"{sum(kept.values())} earlier matches at decided restaurants were neither approved nor rejected, and stay:")
    for slug, k in sorted(kept.items()):
        print(f"  {slug}: {k}")
    print("no opening hours, so never suggested:", ", ".join(s for s in sorted(offers) if s in rest and not hours.get(s)) or "none")
