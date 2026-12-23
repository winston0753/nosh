"""The lunch-pick data build, run on a small invented pilot folder."""

import csv
import json
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parent.parent / "prototypes" / "lunch-pick" / "build_data.py"
SITE = "https://alpha.example"
DISHES = {1: "Alpha Curry", 2: "Beta Stew", 3: "Gamma Rice", 4: "Delta Roll", 5: "Epsilon Eggs"}


def dish(n, name):
    tags = dict(format="bowl", role="main", protein="none", starch="rice", method="boiled", temp="hot", flavour=[], texture=[])
    return dict(n=n, name=name, primary="Japan", meal="either", desc="Invented.", fam=2, spice=0, heavy=1,
                ing=[["rice", "", 3], [f"item {n}", "", 2]], **tags)


def write_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


@pytest.fixture
def build(tmp_path):
    """Returns build(lines, hours): the built restaurant "Alpha" and the whole file.

    A line is (dish number, menu, section, name, price, page); an hours row is (page, open, close, open, close, note).
    """

    def run(lines, hours=(("hours", "11 AM", "9 PM", "", "", ""),)):
        area = tmp_path / "area"
        (area / "menus").mkdir(parents=True)
        (tmp_path / "catalog.json").write_text(json.dumps(dict(dishes=[dish(n, name) for n, name in DISHES.items()])))
        write_csv(area / "restaurants.csv", [dict(slug="alpha", name="Alpha", street_address="1 Example St",
                                                  primary_country="Japan", website_url=SITE)])
        write_csv(area / "hours.csv", [dict(slug="alpha", day="mon", open=o, close=c, second_open=o2, second_close=c2,
                                            source_url=f"{SITE}/{page}", note=note)
                                       for page, o, c, o2, c2, note in hours])
        items = [dict(line_id=f"a-{i}", menu=menu, price=price, source_url=f"{SITE}/{page}")
                 for i, (_, menu, _, _, price, page) in enumerate(lines)]
        (area / "menus" / "alpha.json").write_text(json.dumps(dict(items=items)))
        write_csv(area / "dish_matches.csv", [dict(line_id=f"a-{i}", restaurant="alpha", section=section,
                                                   menu_name=name, dish_n=n, tier="strong")
                                              for i, (n, _, section, name, _, _) in enumerate(lines)])
        out = tmp_path / "out.json"
        subprocess.run([sys.executable, str(SCRIPT), str(tmp_path), "area", str(out)], check=True, capture_output=True)
        data = json.loads(out.read_text())
        return data["restaurants"][0], data

    return run


def offers(restaurant):
    return {o["d"]: o for o in restaurant["offers"]}


ONE = (1, "all-day", "Mains", "Curry", "12", "menu")


def test_trays_kids_menus_and_happy_hour_are_not_offers(build):
    r, data = build([
        ONE,
        (2, "other", "ENTREES", "STEW", "106", "menu/party-tray/"),
        (3, "other", "LITTLE ONES", "Rice", "9", "Kids-Menu.pdf"),
        (4, "other", "tapas", "Roll", "8", "menu/happy-hour/"),
    ])
    assert set(offers(r)) == {1}
    assert "2" in data["dishes"]  # its record stays, so a saved taste for it still works


def test_a_dish_only_on_a_dinner_or_breakfast_menu_is_not_for_lunch(build):
    r, _ = build([
        ONE,
        (2, "dinner", "Mains", "Stew", "30", "dinner"),
        (3, "dinner", "Mains", "Rice", "25", "dinner"),
        (3, "lunch", "Mains", "Rice (lunch)", "15", "lunch"),
        (5, "all-day", "Traditional Breakfast", "Eggs", "10", "menu"),
        (4, "all-day", "Breakfast & Lunch", "Roll", "11", "menu"),
    ])
    got = offers(r)
    assert got[2]["lunch"] is False
    assert got[5]["lunch"] is False
    assert "lunch" not in got[1]
    assert "lunch" not in got[4]
    # On both menus: fine for lunch, with the lunch menu's wording and price.
    assert got[3] == dict(d=3, names=["Rice (lunch)", "Rice"], price="15")


def test_a_dish_listed_only_as_a_starter_is_not_for_lunch(build):
    r, _ = build([
        (1, "all-day", "Salads & Appetizers", "Curry", "8", "menu"),
        (2, "all-day", "Starters", "Small stew", "7", "menu"),
        (2, "takeout", "Mains", "Stew", "14", "order"),
    ])
    got = offers(r)
    assert got[1]["lunch"] is False
    # Also a main there: fine, with the main's wording and price.
    assert got[2] == dict(d=2, names=["Stew", "Small stew"], price="14")


def test_prices_stored_in_cents_become_dollars(build):
    r, _ = build([(1, "all-day", "Mains", "Curry", "1111", "menu"), (2, "all-day", "Mains", "Stew", "333", "menu"),
                  (3, "all-day", "Mains", "Rice", "2220", "menu")])
    assert [o["price"] for o in offers(r).values()] == ["11.11", "3.33", "22.20"]


def test_a_price_is_never_cut_in_the_middle(build):
    r, _ = build([
        (1, "all-day", "Mains", "Curry", "small 3oz $1.11 | large 9oz $2.22", "menu"),
        (2, "all-day", "Mains", "Stew", "cone: 3 / roll: 4.5", "menu"),
        (3, "all-day", "Mains", "Rice", "11 / 22", "menu"),
        (4, "all-day", "Mains", "Roll", "$1,111.50 a table (add egg $2)", "menu"),
    ])
    assert [o["price"] for o in offers(r).values()] == ["from $1.11", None, "11 / 22", "from $1111.50"]


@pytest.mark.parametrize(
    ("hours", "expected"),
    [
        # One page has no afternoon break and the other does: closed in the break, and at the earlier closing time.
        ([("a", "10 AM", "8 PM", "", "", ""), ("b", "10 AM", "1 PM", "5 PM", "10 PM", "")], [[600, 780], [1020, 1200]]),
        # One page says closed that day.
        ([("a", "10 AM", "8 PM", "", "", ""), ("b", "closed", "", "", "", "")], []),
        # A page that lists only dinner says nothing about lunch.
        ([("a", "11 AM", "2 PM", "5 PM", "9:30 PM", ""), ("b", "5 PM", "10 PM", "", "", "")], [[660, 840], [1020, 1290]]),
        # When breakfast is served is not when the restaurant is open.
        ([("a", "10 AM", "1 PM", "", "", "Breakfast service only."), ("b", "10:30 AM", "9 PM", "", "", "")], [[630, 1260]]),
        ([("a", "9 AM", "8 PM", "", "", ""), ("b", "9 AM", "7:30 PM", "", "", "")], [[540, 1170]]),
    ],
)
def test_conflicting_hours_keep_only_what_every_page_agrees_on(build, hours, expected):
    r, _ = build([ONE], hours)
    assert r["hours"]["mon"] == expected
