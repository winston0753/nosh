"""Write each restaurant's own point into the pilot data, so the app can work out the walk (D070).

    python3 scripts/add_places.py DATA.json PLACES.csv

PLACES.csv has the columns name, address, latitude, longitude: one row per restaurant
whose street address was geocoded.  A row belongs to the restaurant with the same name
and address.  A restaurant without a row, or with an empty latitude and longitude, gets
no point: the app can still pick it, but shows no walking time.  Nothing is written if
a point is outside the Bay Area.

Both files are private.  Never commit them, or a list of restaurants made from them.
"""

import csv
import json
import os
import sys

LATITUDES = (36.8, 39.0)
LONGITUDES = (-123.7, -121.2)


def key(name, address):
    """Name and address without differences in case or spacing."""
    return tuple(" ".join((text or "").split()).casefold() for text in (name, address))


def read_places(path):
    """{key: (name, address, [latitude, longitude] or None)}, and what is wrong with the file."""
    places, problems = {}, []
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = csv.DictReader(f)
        missing = {"name", "address", "latitude", "longitude"} - set(rows.fieldnames or [])
        if missing:
            return {}, [f"no column {', '.join(sorted(missing))}"]
        for row in rows:
            name, address = row["name"], row["address"]
            where = f"line {rows.line_num}, {name}, {address}"
            latitude, longitude = ((row[c] or "").strip() for c in ("latitude", "longitude"))
            at = None
            if latitude or longitude:
                try:
                    at = [round(float(latitude), 5), round(float(longitude), 5)]
                except ValueError:
                    problems.append(f"{where}: not a point")
                    continue
                if not (LATITUDES[0] <= at[0] <= LATITUDES[1] and LONGITUDES[0] <= at[1] <= LONGITUDES[1]):
                    problems.append(f"{where}: outside the Bay Area")
                    continue
            k = key(name, address)
            if k in places and places[k][2] != at:
                problems.append(f"{where}: a second row with another point")
                continue
            places[k] = (name, address, at)
    return places, problems


def add_places(data, places):
    """Set `at` on every restaurant.  Returns those left without one, and the rows nobody used."""
    used, without = set(), []
    for r in data["restaurants"]:
        k = key(r["name"], r["address"])
        r.pop("at", None)  # from an earlier run
        at = places[k][2] if k in places else None
        if k in places:
            used.add(k)
        if at:
            r["at"] = at
        else:
            without.append((r["name"], r["address"]))
    return without, [place[:2] for k, place in places.items() if k not in used]


def main():
    if len(sys.argv) != 3:
        sys.exit("Usage: python3 scripts/add_places.py DATA.json PLACES.csv")
    data_path, places_path = sys.argv[1:]
    places, problems = read_places(places_path)
    if problems:
        sys.exit("Nothing written.\n" + "\n".join(f"  {p}" for p in problems))
    with open(data_path, encoding="utf-8") as f:
        data = json.load(f)
    without, unused = add_places(data, places)
    # Written beside the old file and then moved, so a failure never leaves half a file.
    part = data_path + ".part"
    with open(part, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(part, data_path)

    print(f"{len(data['restaurants']) - len(without)} of {len(data['restaurants'])} restaurants have a point.")
    for title, rows in (("Restaurants without a point", without), ("Rows without a restaurant", unused)):
        if rows:
            print(f"{title}:")
            for name, address in rows:
                print(f"  {name}, {address}")


if __name__ == "__main__":
    main()
