"""The lunch-pick data build, run on a small invented pilot folder."""

import csv
import gzip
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
    """Returns build(lines, hours, name): the built restaurant "Alpha" and the whole file.

    A line is (dish number, menu, section, name, price, page); an hours row is (page, open, close, open, close, note).
    """

    def run(lines, hours=(("hours", "11 AM", "9 PM", "", "", ""),), name="area"):
        area = tmp_path / name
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
        subprocess.run([sys.executable, str(SCRIPT), str(tmp_path), name, str(out)], check=True, capture_output=True)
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


def test_spring_roll_sections_are_starters(build):
    r, _ = build([(4, "all-day", "Fresh and Fried Spring Rolls", "Roll", "8", "menu"), (1, "all-day", "Spring Specials", "Curry", "9", "menu")])
    got = offers(r)
    assert got[4]["lunch"] is False
    assert "lunch" not in got[1]


@pytest.mark.parametrize(
    ("section", "name"),
    [("Combo Dinners", "Curry and soup"), ("Package Offers", "Curry and soup"), ("Mains", "combo b curry and soup"),
     ("Mains", "#4 Soup, Rice, and Curry"), ("Mains", "Curry Meal Deal")],
)
def test_a_combo_comes_after_the_dish_by_itself(build, section, name):
    r, _ = build([(1, "all-day", section, name, "20", "menu"), (1, "takeout", "Mains", "Curry", "9", "order"),
                  (2, "all-day", section, name, "20", "menu")])
    got = offers(r)
    assert names_and_price(got[1]) == (["Curry", name], "9")
    assert names_and_price(got[2]) == ([name], "20")  # nothing else to show


def test_a_name_that_only_looks_like_a_combo_keeps_its_place(build):
    names = ["Combination curry", "# F - Curry", "#4 Curry"]
    r, _ = build([line for n, name in enumerate(names, 1) for line in
                  ((n, "all-day", "Mains", name, "20", "menu"), (n, "all-day", "Mains", "Other", "9", "menu"))])
    assert [o["names"][0] for o in offers(r).values()] == names


def test_a_priced_line_comes_before_one_at_market_price(build):
    r, _ = build([(1, "all-day", "Mains", "Big curry", "(MP)", "menu"), (1, "all-day", "Mains", "Curry", "9", "menu"),
                  (2, "all-day", "Mains", "Stew", "Market Price", "menu")])
    got = offers(r)
    assert names_and_price(got[1]) == (["Curry", "Big curry"], "9")
    assert got[2]["price"] == "Market Price"


@pytest.mark.parametrize(
    ("folder", "name"),
    [("example-town-downtown", "Downtown Example Town"), ("example-town", "Example Town"), ("downtown", "Downtown")],
)
def test_the_area_is_written_as_a_name(build, folder, name):
    _, data = build([ONE], name=folder)
    assert data["area"] == name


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


def names_and_price(offer):
    return offer["names"], offer["price"]


@pytest.fixture
def decide(tmp_path):
    """Returns decide(own, pull, decisions, extra_hours, fixes, later): builds from decisions and a pull; gives restaurants by name, all data, the log.

    "Alpha" (slug "alpha") has the own menu lines (dish, menu, section, name, price, tier).  The pull has four stores:
    "alpha-77", the same place under another slug; "beta-1", at the same address with another name; "alpha-88", with
    the same name at another address; "gamma-2", new.  A pull line is (store, section, name, description, price); a
    decision is (store, dish, decision, menu words); a line fix is (store, dish, menu words, lunch) and maybe an own
    line's id ("a-0" is the first).  "later" holds the decisions of a second file.
    """

    def run(own, pull, decisions, extra_hours=(), fixes=(), later=()):
        area = tmp_path / "area"
        (area / "menus").mkdir(parents=True)
        (tmp_path / "catalog.json").write_text(json.dumps(dict(dishes=[dish(1, "Old name")])))
        with gzip.open(tmp_path / "new.json.gz", "wt") as f:
            json.dump(dict(dishes=[dish(n, name) for n, name in DISHES.items()]), f)
        write_csv(area / "restaurants.csv", [dict(slug="alpha", name="Alpha", street_address="1 E Example Ave, San Mateo, CA 1",
                                                  primary_country="Japan", website_url=SITE)])
        hour = dict(slug="alpha", day="mon", open="11 AM", close="9 PM", second_open="", second_close="", source_url=SITE, note="")
        write_csv(area / "hours.csv", [hour])
        items = [dict(line_id=f"a-{i}", menu=menu, price=price, source_url=f"{SITE}/menu")
                 for i, (_, menu, _, _, price, _) in enumerate(own)]
        (area / "menus" / "alpha.json").write_text(json.dumps(dict(items=items)))
        write_csv(area / "dish_matches.csv", [dict(line_id=f"a-{i}", restaurant="alpha", section=section, menu_name=name,
                                                   dish_n=n, tier=tier) for i, (n, _, section, name, _, tier) in enumerate(own)])
        folder = tmp_path / "pull" / "town"
        (folder / "menus").mkdir(parents=True)
        stores = {"alpha-77": ("Alpha Restaurant San Mateo", "1 East Example Avenue, San Mateo, CA"),
                  "beta-1": ("Beta", "1 E Example Ave, San Mateo, CA"), "gamma-2": ("Gamma", "2 Example St, San Mateo, CA"),
                  "alpha-88": ("Alpha", "8 Example St, San Mateo, CA")}
        write_csv(folder / "restaurants.csv", [dict(slug=s, name=name, street_address=address, primary_country="", status="captured")
                                               for s, (name, address) in stores.items()])
        for s in stores:
            lines = [dict(section=section, name=name, description=text, price=price, menu="mealme-delivery")
                     for store, section, name, text, price in pull if store == s]
            (folder / "menus" / f"{s}.json").write_text(json.dumps(dict(items=lines)))
        write_csv(tmp_path / "decisions.csv", [dict(store=f"town/{s}", dish_id=n, decision=choice, menu_says=says)
                                               for s, n, choice, says in decisions])
        more = []
        if extra_hours:
            write_csv(tmp_path / "extra.csv", [{**hour, "slug": s, "open": o, "close": c} for s, o, c in extra_hours])
            more = ["--hours", str(tmp_path / "extra.csv")]
        if fixes:
            write_csv(tmp_path / "fixes.csv", [dict(store=f"town/{s}", dish_id=n, menu_says=says, lunch=lunch, own_line="".join(own_line))
                                               for s, n, says, lunch, *own_line in fixes])
            more += ["--line-fixes", str(tmp_path / "fixes.csv")]
        if later:
            write_csv(tmp_path / "later.csv", [dict(store=f"town/{s}", dish_id=n, decision=choice, menu_says=says)
                                               for s, n, choice, says in later])
            more += ["--decisions", str(tmp_path / "later.csv")]
        out = tmp_path / "out.json"
        done = subprocess.run([sys.executable, str(SCRIPT), str(tmp_path), "area", str(out), "--catalog", str(tmp_path / "new.json.gz"),
                               "--decisions", str(tmp_path / "decisions.csv"), "--pull", str(tmp_path / "pull"), *more],
                              capture_output=True, text=True)
        if done.returncode:
            raise BuildError(done.stderr)
        data = json.loads(out.read_text())
        return {r["name"]: r for r in data["restaurants"]}, data, done.stdout

    return run


class BuildError(Exception):
    """The build stopped; holds what it printed."""


OWN = (1, "all-day", "Mains", "Curry", "12", "strong")


def test_approved_dishes_come_in_rejected_ones_go_and_the_rest_stay(decide):
    shops, data, log = decide(
        [OWN, (2, "all-day", "Mains", "Stew", "13", "strong"), (3, "all-day", "Mains", "Rice", "9", "judged")],
        [("alpha-77", "", "Roll: large", "with egg | and rice", "$21.50"), ("alpha-77", "", "Stew", "", "15"),
         ("gamma-2", "", "Caterpillar curry", "", "0.00")],
        [("alpha-77", 4, "approve", "Roll: large: with egg | and rice"), ("alpha-77", 2, "reject", "Stew"),
         ("gamma-2", 1, "approve", "Caterpillar curry"), ("beta-1", 5, "reject", "Eggs")],
    )
    # One Alpha under the name the phone already knows; Beta, with nothing approved, is not listed.
    assert set(shops) == {"Alpha", "Gamma"}
    alpha = offers(shops["Alpha"])
    assert set(alpha) == {1, 3, 4}
    assert names_and_price(alpha[4]) == (["Roll: large"], "$21.50")
    assert names_and_price(offers(shops["Gamma"])[1]) == (["Caterpillar curry"], None)  # 0.00 is no price
    assert shops["Gamma"]["website"] is None
    assert data["dishes"]["1"]["name"] == "Alpha Curry"  # from the given catalog
    assert "2" in data["dishes"]  # rejected here, but a saved taste for it still works
    assert "2 approved, 0 of them without an offering; 2 rejected" in log
    assert "  alpha: 2\n" in log


def test_a_pulls_option_groups_are_not_menu_sections(decide):
    shops, _, _ = decide([OWN], [("gamma-2", "Choose a size / Extra sauce / Side dish", "Stew", "", "14")],
                         [("gamma-2", 2, "approve", "Stew")])
    assert offers(shops["Gamma"])[2] == dict(d=2, names=["Stew"], price="14")


def test_the_restaurants_own_menu_gives_the_price_and_says_whether_it_is_lunch(decide):
    pull = [("alpha-77", "", name, "", "20") for name in ("CURRY", "Small stew", "Rice", "Roll", "Eggs")]
    shops, _, _ = decide(
        [OWN, (2, "all-day", "Starters", "Small Stew", "7", "none"), (3, "dinner", "Mains", "Rice", "", "strong"),
         (4, "all-day", "Side orders", "Roll", "5", "strong"), (5, "other", "Party trays", "Eggs", "90", "strong")],
        pull, [("alpha-77", n, "approve", p[2]) for n, p in enumerate(pull, 1)],
    )
    got = offers(shops["Alpha"])
    assert got[1] == dict(d=1, names=["Curry"], price="12")
    assert got[2] == dict(d=2, names=["Small Stew"], price="7", lunch=False)
    assert got[3] == dict(d=3, names=["Rice"], price="20", lunch=False)
    # Served as a side: not a lunch, but its own price still wins.
    assert got[4] == dict(d=4, names=["Roll"], price="5", lunch=False)
    # A tray on its own menu says nothing about the single portion.
    assert got[5] == dict(d=5, names=["Eggs"], price="20")


def test_trays_and_childrens_portions_in_a_pull_are_left_out_and_reported(decide):
    shops, _, log = decide(
        [OWN],
        [("gamma-2", "", "Kids Stew", "", "6"), ("gamma-2", "", "Stew (1/2 Pan)", "", "50"), ("gamma-2", "", "Stew", "", "14"),
         ("gamma-2", "", "Rice (Party Tray)", "", "60")],
        [("gamma-2", 2, "approve", "Kids Stew | Stew (1/2 Pan) | Stew"), ("gamma-2", 3, "approve", "Rice (Party Tray)"),
         ("gamma-2", 4, "approve", "Not on the menu"), ("gamma-2", 99, "approve", "Stew")],
    )
    assert {n: names_and_price(o) for n, o in offers(shops["Gamma"]).items()} == {2: (["Stew"], "14")}
    assert "4 approved, 3 of them without an offering" in log
    assert "town/gamma-2 3 (Gamma Rice): its menu lines are all trays or children's portions" in log
    assert "town/gamma-2 4 (Delta Roll): no menu line has this wording" in log
    assert "town/gamma-2 99 (?): not in the catalog" in log


def test_a_line_the_review_gave_to_another_dish_leaves_its_earlier_match(decide):
    shops, data, log = decide(
        [(1, "all-day", "Mains", "Red  bowl", "12", "strong"), (2, "all-day", "Soups", "C7. Moon soup", "13", "judged"),
         (2, "all-day", "Soups", "C8. Star soup", "14", "judged"), (5, "all-day", "Mains", "Eggs", "8", "strong")],
        [("alpha-77", "", "4. RED BOWL", "", "15"), ("alpha-77", "", "Star Soup", "", "16"), ("alpha-77", "", "Eggs", "", "9"),
         ("gamma-2", "", "Eggs", "", "9")],
        # Rejecting a line for one dish gives it to no other; nor does another restaurant's approval.
        [("alpha-77", 3, "approve", "4. RED BOWL"), ("alpha-77", 4, "approve", "Star Soup"),
         ("alpha-77", 1000, "reject", "Eggs"), ("gamma-2", 4, "approve", "Eggs")],
    )
    alpha = offers(shops["Alpha"])
    assert set(alpha) == {2, 3, 4, 5}
    assert names_and_price(alpha[2]) == (["C7. Moon soup"], "13")  # it keeps the line that is its own
    assert alpha[3]["price"] == "12"  # the own menu's price moves with the line
    assert "1" in data["dishes"]
    assert "1 earlier matches left out" in log
    assert "  alpha: 1 (Alpha Curry)" in log


def test_a_tray_under_the_dishs_plain_name_gets_the_price_of_one_portion(decide):
    shops, _, _ = decide(
        [OWN],
        [("gamma-2", "", "Stew", "", "50.00"), ("gamma-2", "", "31. Stew", "", "12.50"), ("gamma-2", "", "Stew", "free?", "0"),
         ("gamma-2", "", "Rice", "", "20"), ("gamma-2", "", "Rice", "small", "10"), ("gamma-2", "", "Roll", "", "0")],
        [("gamma-2", 2, "approve", "Stew"), ("gamma-2", 3, "approve", "Rice"), ("gamma-2", 4, "approve", "Roll")],
    )
    assert {n: o["price"] for n, o in offers(shops["Gamma"]).items()} == {2: "12.50", 3: "20", 4: None}


def test_further_hours_may_use_the_pulls_slugs(decide):
    shops, _, log = decide(
        [OWN], [("gamma-2", "", "Stew", "", "14")], [("gamma-2", 2, "approve", "Stew"), ("alpha-77", 1, "approve", "Curry")],
        extra_hours=[("gamma-2", "10 AM", "8 PM"), ("alpha-77", "12 PM", "8 PM")],
    )
    assert shops["Gamma"]["hours"]["mon"] == [[600, 1200]]
    assert shops["Alpha"]["hours"]["mon"] == [[720, 1200]]  # what both files agree on
    assert "never suggested: none" in log


def test_a_restaurant_is_known_only_by_its_address_and_its_name(decide):
    _, data, _ = decide(
        [OWN], [(s, "", "Stew", "", "14") for s in ("alpha-77", "beta-1", "alpha-88")],
        [("alpha-77", 2, "approve", "Stew"), ("beta-1", 3, "approve", "Stew"), ("alpha-88", 4, "approve", "Stew")],
    )
    got = {(r["name"], r["address"]): set(offers(r)) for r in data["restaurants"]}
    assert got == {("Alpha", "1 E Example Ave"): {1, 2}, ("Beta", "1 E Example Ave"): {3}, ("Alpha", "8 Example St"): {4}}


@pytest.mark.parametrize(
    ("decisions", "message"),
    [
        ([(2, "approve"), (2, "reject")], "town/gamma-2 2: both approved and rejected"),
        ([(2, "maybe")], "town/gamma-2 2: the decision must be approve or reject, not 'maybe'"),
    ],
)
def test_a_decision_that_makes_no_sense_stops_the_build(decide, decisions, message):
    with pytest.raises(BuildError, match=message):
        decide([OWN], [("gamma-2", "", "Stew", "", "14")], [("gamma-2", n, choice, "Stew") for n, choice in decisions])


def test_an_earlier_match_that_is_only_likely_is_not_an_offer(decide):
    shops, data, _ = decide([OWN, (2, "all-day", "Mains", "Stew", "13", "likely")], [("gamma-2", "", "Eggs", "", "9")],
                            [("gamma-2", 5, "approve", "Eggs")])
    assert set(offers(shops["Alpha"])) == {1}
    assert "2" not in data["dishes"]


@pytest.mark.parametrize(
    ("own", "pulled", "same"),
    [
        ("Z2.月亮湯 Moon & Star Soup", "2. Moon and Star Soup", True),  # a code without a space, and another script
        ("moon soup | 月亮湯", "Moon Soup 月亮湯", True),
        ("Moon Soup", "Moon Soup –", True),
        ("Ｍoon Soup（6）", "Moon Soup (6)", True),  # full-width characters
        ("14) Moon-Soup", "MOON SOUP", True),
        ("Moon Soup", "31. Moon Soup 31. 月亮湯", True),
        ("Z2.月亮湯", "月亮湯", True),
        ("月亮湯", "星星湯", False),
        ("7 Moons", "Moons", False),
        ("Moon Soup 2 pcs", "Moon Soup", False),
        ("2 pcs Moon Soup", "Moon Soup", False),
        ("1.5 Moon Soup", "5 Moon Soup", False),
        ("Moon Soup", "Moon Soup with Star", False),
        ("Moon Noodles", "Moon Noodle", True),  # a plural
        ("Moon Bass", "Moon Bas", False),  # not plurals
        ("Moon Asparagus", "Moon Asparagu", False),
        ("Moon Swiss", "Moon Swis", False),
        ("Moon Soup", "Moons Oup", False),
    ],
)
def test_two_menus_mean_the_same_line_when_the_words_are_the_same(decide, own, pulled, same):
    shops, _, _ = decide([OWN, (2, "all-day", "Mains", own, "7", "none")], [("alpha-77", "", pulled, "", "9")],
                         [("alpha-77", 2, "approve", pulled)])
    assert names_and_price(offers(shops["Alpha"])[2]) == (([own], "7") if same else ([pulled], "9"))


def test_an_approved_dish_shows_the_reviewed_line_before_other_matches(decide):
    shops, _, _ = decide(
        [(1, "lunch", "Mains", "Hand curry", "6", "strong"), (1, "takeout", "Mains", "Curry bowl", "10", "strong"),
         (2, "lunch", "Mains", "Small stew", "6", "strong")],
        [("alpha-77", "", "Curry Bowl", "", "12"), ("alpha-77", "", "Big stew", "", "15")],
        [("alpha-77", 1, "approve", "Curry Bowl"), ("alpha-77", 2, "approve", "Big stew")],
    )
    got = offers(shops["Alpha"])
    assert names_and_price(got[1]) == (["Curry bowl", "Hand curry"], "10")
    assert names_and_price(got[2]) == (["Big stew", "Small stew"], "15")


def test_a_line_that_serves_several_gives_no_price(decide):
    shops, _, _ = decide(
        [(1, "all-day", "Mains", "Curry (for two)", "40", "strong"), (2, "all-day", "Mains (serves 5)", "Stew", "50", "strong"),
         (2, "takeout", "Mains", "Small stew", "11", "strong"), (3, "all-day", "Mains", "Rice for two seasons", "8", "strong")],
        [("gamma-2", "", "Stew", "9oz (3 servings)", "30"), ("gamma-2", "", "Rice", "Serves 6-8", "25"),
         ("gamma-2", "", "Rice", "Serves 1", "10"), ("gamma-2", "", "Eggs", "served with 2 sauces", "9")],
        [("gamma-2", 2, "approve", "Stew: 9oz (3 servings)"), ("gamma-2", 3, "approve", "Rice: Serves 6-8"),
         ("gamma-2", 5, "approve", "Eggs: served with 2 sauces")],
    )
    assert {n: o["price"] for n, o in offers(shops["Alpha"]).items()} == {1: None, 2: "11", 3: "8"}
    assert {n: o["price"] for n, o in offers(shops["Gamma"]).items()} == {2: None, 3: "10", 5: "9"}


def test_without_decisions_a_line_that_serves_several_keeps_its_price(build):
    r, _ = build([(1, "all-day", "Mains", "Curry (for two)", "40", "menu")])
    assert offers(r)[1]["price"] == "40"


def test_a_line_fix_names_another_line_or_takes_a_dish_off_lunch(decide):
    pull = [("gamma-2", "", "Stew", "small, with fruit", "6"), ("gamma-2", "", "Stew plate", "", "15"), ("gamma-2", "", "Rice", "", "6")]
    decisions = [("gamma-2", 2, "approve", "Stew: small, with fruit"), ("gamma-2", 3, "approve", "Rice")]
    shops, _, _ = decide([OWN], pull, decisions, fixes=[("gamma-2", 2, "Stew plate", ""), ("gamma-2", 3, "", "no")])
    assert offers(shops["Gamma"]) == {2: dict(d=2, names=["Stew plate"], price="15"), 3: dict(d=3, names=["Rice"], price="6", lunch=False)}


def test_a_line_fix_can_show_a_line_of_the_restaurants_own_menu_alone(decide):
    shops, _, _ = decide(
        [(1, "all-day", "Mains", "Hand curry", "6", "strong"), (2, "all-day", "Plates", "Red plate", "14", "strong"),
         (2, "all-day", "Wraps", "Red plate", "9", "strong"), (5, "all-day", "Mains", "Poor eggs", "7", "strong")],
        [("alpha-77", "", "Curry plate", "", "18"), ("alpha-77", "", "Eggs", "", "10")],
        [("alpha-77", 1, "approve", "Curry plate"), ("alpha-77", 5, "approve", "Eggs")],
        fixes=[("alpha-77", 1, "", "", "a-1"), ("alpha-77", 5, "Eggs", "")],
    )
    got = offers(shops["Alpha"])
    assert names_and_price(got[1]) == (["Red plate", "Curry plate"], "14")
    assert names_and_price(got[2]) == (["Red plate"], "9")  # the line given away is gone, the other stays
    assert got[5] == dict(d=5, names=["Eggs"], price="10")  # the restaurant's other line is left out


def test_lunch_can_be_switched_off_for_an_undecided_dish_or_a_whole_restaurant(decide):
    pull = [("gamma-2", "", "Stew", "", "14"), ("gamma-2", "", "Rice", "", "9")]
    shops, _, _ = decide([OWN, (2, "all-day", "Mains", "Stew", "13", "strong")], pull,
                         [("gamma-2", 2, "approve", "Stew"), ("gamma-2", 3, "approve", "Rice")],
                         fixes=[("alpha", 1, "", "no"), ("gamma-2", "", "", "no")])
    assert {n: o.get("lunch") for n, o in offers(shops["Alpha"]).items()} == {1: False, 2: None}
    assert {n: o.get("lunch") for n, o in offers(shops["Gamma"]).items()} == {2: False, 3: False}


def test_a_later_decisions_file_corrects_an_earlier_one(decide):
    shops, data, log = decide(
        [OWN, (2, "all-day", "Mains", "Stew", "13", "strong")],
        [("gamma-2", "", "Stew", "", "14"), ("gamma-2", "", "Rice", "", "9"), ("gamma-2", "", "Eggs", "", "8")],
        [("gamma-2", 3, "approve", "Rice"), ("gamma-2", 5, "reject", "Eggs"), ("gamma-2", 2, "approve", "Stew")],
        later=[("gamma-2", 3, "reject", "Rice"), ("gamma-2", 5, "approve", "Eggs")],
    )
    assert set(offers(shops["Gamma"])) == {2, 5}
    assert "3" in data["dishes"]  # it was offered once, so a saved taste for it still works
    assert "2 approved, 0 of them without an offering; 1 rejected" in log


@pytest.mark.parametrize(
    ("fix", "message"),
    [
        (("gamma-2", 3, "", "no"), "3: a line fix needs a dish offered there"),
        (("gamma-2", 3, "Stew", ""), "3: a line fix needs an approved dish"),
        (("gamma-2", "", "Stew", ""), "every dish.: a line fix needs an approved dish"),
        (("gamma-2", 2, "", "", "a-9"), "2: the restaurant's own menu has no line a-9"),
        (("gamma-2", 4, "", "no"), "4: a line fix needs a dish offered there"),
        (("gamma-2", 2, "Not there", ""), "2: no menu line has the wording"),
        (("gamma-2", 2, "", ""), "2: a line fix needs a menu line"),
        (("gamma-2", 2, "", "yes"), "2: a line fix needs a menu line, or lunch set to no"),
    ],
)
def test_a_line_fix_that_fits_nothing_stops_the_build(decide, fix, message):
    with pytest.raises(BuildError, match=message):
        decide([OWN], [("gamma-2", "", "Stew", "", "14")], [("gamma-2", 2, "approve", "Stew"), ("gamma-2", 3, "reject", "Stew")], fixes=[fix])
