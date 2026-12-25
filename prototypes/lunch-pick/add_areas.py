"""Add restaurants outside downtown San Mateo to the app's data file.

    python3 prototypes/lunch-pick/add_areas.py BASE.json OUT.json --catalog catalog.json --loads FOLDER \
        --decisions decisions.csv --lines lines.csv --areas restaurant-areas.csv --points restaurants.csv \
        --atp m_atp.csv --osm osm_matches.csv [--sites sites.csv] [--skip-dishes 12,34] [--report report.csv]

  BASE         the downtown San Mateo file, points included; its restaurants stay as they are
  --loads      the unpacked menu pulls, <area>/restaurants.csv and <area>/menus/<slug>.json
  --decisions  the review sheet: store, dish_id, decision
  --lines      the menu lines behind the reviewed dishes: store, dish_n, line_id, price
  --areas      store, area
  --points     store, lat, lon, exact (1 when the street address was geocoded)
  --atp, --osm hours matched to our restaurants, from All The Places (CC0) and OpenStreetMap (ODbL)
  --sites      store, hours, read from the restaurants' own websites

A restaurant goes in when it has an area, known hours and an approved dish that can be a lunch main.
The restaurant's own website wins, then All The Places.  Which source each restaurant's hours came from is in the
report, so that the OpenStreetMap ones can be taken out or shared under their license.
Everything read and written here is private: never commit it.
"""
import argparse
import collections
import csv
import datetime
import glob
import json
import math
import os
import re

DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
NEIGHBORS = 40
AREA_NEIGHBORS = 8
MIN_OPEN, MIN_MAINS = 8, 15
AREAS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../apps/mobile/src/personal/area/areas.json")
SKIP_NAME = re.compile(r"\b(cater(ing|ed)?|party|trays?|kids?|children|(1/2|half|full) pan)\b", re.I)
MANY = r"([2-9]|\d{2,}|two|three|four|five|six)\b"
SERVES_MANY = re.compile(rf"\b(serves|feeds)\s+(up to\s+)?{MANY}|\b{MANY}\s*(servings?|people|persons)\b|\bfor\s+{MANY}\s*(\)|$)", re.I)
squash = lambda s: re.sub(r"\s+", " ", s or "").strip()
letters = lambda s: re.sub(r"[^a-z0-9]", "", re.sub(r"\(.*?\)", "", (s or "").lower()))


def days_of(text):
    """{0..6} for "Mo-We,Fr"; None when it names anything else (holidays, months, "Mo[3]")."""
    out = set()
    for part in re.split(r"\s*,\s*", text.strip()):
        m = re.fullmatch(r"(Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(Mo|Tu|We|Th|Fr|Sa|Su))?", part)
        if not m:
            return None
        a = DAYS.index(m[1])
        b = DAYS.index(m[2]) if m[2] else a
        out |= {(a + i) % 7 for i in range((b - a) % 7 + 1)}
    return out


def parse_hours(text):
    """Weekly spans in minutes from an opening_hours value, or None when any weekly part is not understood.

    Rules for single dates and public holidays are dropped: the app knows no holidays.
    Spans that overlap on one day are different services (dining room, drive-through); only what they share is kept.
    """
    text = squash(text)
    if text == "24/7":
        return {k: [[0, 1440]] for k in KEYS}
    # "Mo-Th 11:00-21:00, Fr 11:00-22:00": after a comma a new day adds to the week instead of replacing it.
    text = re.sub(r"(\d:\d\d|closed|off)\s*,\s*(?=(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)", r"\1;+", text)
    week = {}
    for rule in filter(None, (r.strip() for r in text.split(";"))):
        adds, rule = rule.startswith("+"), rule.lstrip("+ ")
        if re.match(r"((PH|SH)(?!\s*,)|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|(Mo|Tu|We|Th|Fr|Sa|Su)\[)", rule):
            continue
        m = re.fullmatch(r"((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)[\s,-]*)*)(.*)", rule)
        names = re.sub(r",?\s*PH\b\s*,?", "", m[1]).strip(" ,")
        days = days_of(re.sub(r"\s*([,-])\s*", r"\1", names)) if names else set(range(7))
        rest = m[2].strip()
        if days is None:
            return None
        if rest.lower() in ("off", "closed"):
            spans = []
        else:
            spans = []
            for s in re.split(r"\s*,\s*", rest):
                t = re.fullmatch(r"(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)", s)
                if not t:
                    return None
                a, b = int(t[1]) * 60 + int(t[2]), int(t[3]) * 60 + int(t[4])
                if a >= 1440 or b > 2880 or int(t[2]) > 59 or int(t[4]) > 59:
                    return None
                spans.append([a, b + 1440 if b <= a else b])
        for d in days:
            week[d] = shared(week.get(d, []) + spans if adds else spans)
    return {KEYS[d]: week.get(d, []) for d in range(7)} if any(week.values()) else None


def shared(spans):
    """Spans in order, with those that overlap cut down to what they share."""
    kept = []
    for a, b in sorted(spans):
        if kept and a < kept[-1][1]:
            kept[-1] = [max(a, kept[-1][0]), min(b, kept[-1][1])]
        else:
            kept.append([a, b])
    return kept


def fill_weekday(hours):
    """A chain open on four weekdays but not the fifth is a gap in its store finder (Burger King's leaves out
    every Thursday, checked against OpenStreetMap), so the day before or after stands in for it."""
    empty = [i for i in range(5) if not hours[KEYS[i]]]
    if len(empty) == 1:
        hours[KEYS[empty[0]]] = hours[KEYS[empty[0] - 1 if empty[0] else 1]]
    return hours


def short_address(address, city):
    """The street, and the town only where it is not `city`: the app adds that one to an address without ", CA"."""
    parts = [squash(p) for p in address.split(",")]
    if len(parts) > 1:
        parts[0] = re.sub(rf"(?<=[a-z]){re.escape(parts[-2])}$", "", parts[0])  # "2068 Center StreetBerkeley"
    return parts[0] if len(parts) < 3 or parts[-2].lower() == city.lower() else f"{parts[0]}, {parts[-2]}, CA"


def lunch_days(hours):
    """Weekdays open at 12:30 for at least 30 minutes more."""
    return sum(any(a <= 750 and b >= 780 for a, b in hours[d]) for d in KEYS[:5])


def rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def similarity_of(catalog):
    """The measure of build_data.py: ingredients, tags, spice and heaviness."""
    tags = ["format", "role", "protein", "starch", "method", "temp", "flavour", "texture"]
    as_list = lambda v: v if isinstance(v, list) else [v]
    ing = lambda d: {k: max(c or 2 for nm, _, c in d["ing"] if nm.lower() == k) / 3 for k in {nm.lower() for nm, _, _ in d["ing"]}}
    tag = lambda d: [f"{k}:{v}" for k in tags for v in as_list(d.get(k)) if v and v != "none"]
    n, ing_df, tag_df = len(catalog), collections.Counter(), collections.Counter()
    for d in catalog:
        ing_df.update(ing(d).keys())
        tag_df.update(tag(d))
    vec = {d["n"]: ({k: w * math.log(n / ing_df[k]) for k, w in ing(d).items()}, {t: math.log(n / tag_df[t]) for t in tag(d)}, d) for d in catalog}

    def jaccard(a, b):
        both = a.keys() & b.keys()
        s = sum(min(a[k], b[k]) for k in both)
        u = sum(a.values()) + sum(b.values()) - s
        return s / u if u else 0, [k for _, k in sorted(((min(a[k], b[k]), k) for k in both if a[k] and b[k]), reverse=True)]

    def similarity(x, y):
        (ai, at, ad), (bi, bt, bd) = vec[x], vec[y]
        i, shared = jaccard(ai, bi)
        t, _ = jaccard(at, bt)
        num = 1 - (abs(ad["spice"] - bd["spice"]) / 3 + abs(ad["heavy"] - bd["heavy"]) / 2) / 2
        return 0.6 * i + 0.4 * (0.85 * t + 0.15 * num), shared[:2]

    return similarity


def main():
    p = argparse.ArgumentParser()
    p.add_argument("base"), p.add_argument("out")
    for name in ("catalog", "loads", "decisions", "lines", "areas", "points", "atp", "osm"):
        p.add_argument("--" + name, required=True)
    p.add_argument("--sites")
    p.add_argument("--skip-dishes", default="")
    p.add_argument("--report")
    args = p.parse_args()
    base = json.load(open(args.base, encoding="utf-8"))
    catalog = json.load(open(args.catalog, encoding="utf-8"))["dishes"]
    cat = {d["n"]: d for d in catalog}
    skip = {int(x) for x in args.skip_dishes.split(",") if x}

    city = {a["id"]: a["city"] for a in json.load(open(AREAS, encoding="utf-8"))}
    area = {r["store"]: r["area"] for r in rows(args.areas)}
    point = {r["store"]: [round(float(r["lat"]), 5), round(float(r["lon"]), 5)] for r in rows(args.points) if r["exact"] == "1"}
    yes = {(r["store"], int(r["dish_id"])) for r in rows(args.decisions) if r["decision"] == "approve"}
    behind = collections.defaultdict(list)
    for r in rows(args.lines):
        if (r["store"], int(r["dish_n"])) in yes:
            behind[r["store"]].append((int(r["dish_n"]), r["line_id"]))

    count, hours, source = collections.Counter(), {}, {}
    for name, path in (("osm", args.osm), ("atp", args.atp)):  # the later one wins
        for r in rows(path):
            if not r["hours"]:
                continue
            if r["how"] == "near" and letters(r["name"]) != letters(r["place_name"]):
                count[name + ": same spot, other name, left out"] += 1
            elif (h := parse_hours(r["hours"])) is None:
                count[name + ": hours not understood"] += 1
            else:
                hours[r["store"]], source[r["store"]] = fill_weekday(h) if name == "atp" else h, name

    for r in rows(args.sites) if args.sites else ():
        if (h := parse_hours(r["hours"])) is None:
            raise SystemExit(f"hours not understood: {r}")
        hours[r["store"]], source[r["store"]] = h, "own website"

    names = collections.Counter()
    info = {}
    for path in glob.glob(os.path.join(args.loads, "**", "restaurants.csv"), recursive=True):
        folder = os.path.dirname(path)
        if os.path.basename(folder).startswith("nyc"):
            continue
        for r in rows(path):
            store = f"{os.path.basename(folder)}/{r['slug']}"
            info[store] = (r, os.path.join(folder, "menus", r["slug"] + ".json"))
            names[letters(r["name"])] += 1
    street = lambda a: re.sub(r"\W+", " ", a.split(",")[0].lower()).strip()
    known = {(letters(r["name"]), street(r["address"])) for r in base["restaurants"]}

    built, menus = {}, {}
    for store, rs in behind.items():
        r, path = info[store]
        if not area.get(store) or area[store] == "san-mateo-downtown":
            count["no area, or in the base file"] += 1
            continue
        if store not in hours or not lunch_days(hours[store]):
            count["no hours" if store not in hours else "never open for weekday lunch"] += 1
            continue
        if (letters(r["name"]), street(r["street_address"])) in known:
            count["already in the base file"] += 1
            continue
        items = {it["line_id"]: it for it in json.load(open(path, encoding="utf-8"))["items"]}
        menus[store] = {letters(it["name"]) for it in items.values()}
        offers = {}
        for n, line_id in rs:
            it, d = items[line_id], cat[n]
            if n in skip or SKIP_NAME.search(it["name"]) or d["meal"] in ("dinner", "breakfast"):
                continue
            o = offers.setdefault(n, dict(d=n, names=[], price=None))
            name = squash(it["name"])
            if letters(name) not in map(letters, o["names"]) and len(o["names"]) < 2:
                o["names"].append(name)
            price = str(it.get("price") or "")
            words = f"{it['name']} {it.get('description') or ''}"
            if o["price"] is None and re.fullmatch(r"\d+(\.\d+)?", price) and 0 < float(price) <= 60 and not SERVES_MANY.search(words):
                o["price"] = price
        if not offers:
            count["no lunch main"] += 1
            continue
        e = dict(name=squash(r["name"]), address=short_address(r["street_address"], city[area[store]]), cuisine=r["primary_country"] or "", website=None,
                 hours=hours[store], offers=list(offers.values()), area=area[store])
        if store in point:
            e["at"] = point[store]
        if names[letters(r["name"])] >= 5:
            e["chain"] = True
        built[store] = e

    # One kitchen under several names is one restaurant: keep the listing with the most dishes.
    by_door = collections.defaultdict(list)
    for store, e in built.items():
        by_door[street(info[store][0]["street_address"]), info[store][0]["street_address"].split(",")[-2]].append(store)
    for stores in by_door.values():
        stores.sort(key=lambda s: (-len(built[s]["offers"]), s))
        kept = []
        for s in stores:
            if any(len(menus[s] & menus[k]) >= 5 and len(menus[s] & menus[k]) > 0.6 * min(len(menus[s]), len(menus[k])) for k in kept):
                count["same kitchen as another listing"] += 1
                del built[s]
            else:
                kept.append(s)

    base_names = collections.Counter(names)
    for r in base["restaurants"]:
        r.pop("chain", None)
        r["area"] = "san-mateo-downtown"
        if base_names[letters(r["name"])] >= 5:
            r["chain"] = True
    restaurants = base["restaurants"] + [built[s] for s in sorted(built)]

    dish = {int(n): d for n, d in base["dishes"].items()}
    for r in restaurants:
        for o in r["offers"]:
            if o["d"] not in dish:
                d = cat[o["d"]]
                dish[o["d"]] = dict(name=d["name"], country=d["primary"], role=d["role"], meal=d["meal"], desc=d["desc"], fam=d["fam"])
    lunch = lambda o: o.get("lunch") is not False and dish[o["d"]]["role"] == "main" and dish[o["d"]]["meal"] not in ("dinner", "breakfast")
    in_area = collections.defaultdict(set)
    for r in restaurants:
        in_area[r["area"]] |= {o["d"] for o in r["offers"] if lunch(o) and any(r["hours"].values())}

    # The nearest dishes overall, plus the nearest in each area: otherwise an area's few dishes could all be missing.
    similarity, nb = similarity_of(catalog), {}
    for x in dish:
        scored = sorted(((*similarity(x, y), y) for y in dish if y != x), key=lambda t: (-t[0], t[2]))
        keep = {y for _, _, y in scored[:NEIGHBORS]}
        for ds in in_area.values():
            keep |= {y for s, _, y in [t for t in scored if t[2] in ds][:AREA_NEIGHBORS] if s >= 0.1}
        nb[x] = [[y, round(s, 3), ", ".join(sh)] for s, sh, y in scored if y in keep]

    report, ready = [], []
    for a in sorted(in_area):
        rs = [r for r in restaurants if r["area"] == a and lunch_days(r["hours"] if len(r["hours"]) == 7 else {k: r["hours"].get(k, []) for k in KEYS}) and any(lunch(o) for o in r["offers"])]
        mains = {o["d"] for r in rs for o in r["offers"] if lunch(o)}
        chains = sum(bool(r.get("chain")) for r in rs)
        ok = a == "san-mateo-downtown" or (len(rs) >= MIN_OPEN and len(mains) >= MIN_MAINS)
        ready += [a] * ok
        report.append(dict(area=a, ready="yes" if ok else "no", restaurants=len(rs), chains=chains, not_chains=len(rs) - chains, lunch_mains=len(mains)))
    used_osm = any(source[s] == "osm" for s in built)
    out = dict(base, built=datetime.date.today().isoformat(), restaurants=restaurants, dishes=dish, nb=nb, ready=ready,
               credits=["Some opening hours © OpenStreetMap contributors, available under the Open Database License: openstreetmap.org/copyright"] * used_osm
               + ["Some opening hours from All The Places: alltheplaces.xyz"])
    json.dump(out, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(dict(count))
    print(f"{len(restaurants)} restaurants ({len(built)} added), {len(dish)} dishes, {len(ready)} areas ready, {os.path.getsize(args.out) / 1e6:.1f} MB, nb {sum(map(len, nb.values())) / len(nb):.0f} each")
    print("hours from", collections.Counter(source[s] for s in built))
    if args.report:
        with open(args.report, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, report[0]); w.writeheader(); w.writerows(report)
        with open(args.report.replace(".csv", "") + "-hours-source.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f); w.writerow(["store", "source"]); w.writerows((s, source[s]) for s in sorted(built))


if __name__ == "__main__":
    main()
