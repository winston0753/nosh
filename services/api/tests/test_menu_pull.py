"""Reading a pull from disk.  No database."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.core.database import Base
from app.core.errors import NoshError
from app.menus.pull import (
    EMPTY,
    NO_LOCATION,
    NOT_MATCHED,
    OTHER_SERVICE,
    REVIEW,
    SHARED_ID,
    UNREADABLE,
    parse_price,
    read_pull,
)
from app.menus.service import DERIVED_FROM_MENUS, PILOT_FACTS, PLACE_REFERENCES
from tests.menu_samples import line, write_store


@pytest.fixture
def area(tmp_path: Path) -> Path:
    return tmp_path / "north"


def _skipped(root: Path, **options) -> dict[str, str]:
    return {key: reason for key, reason, _ in read_pull(root, **options).skipped}


def test_reads_a_store_with_its_location_ids_and_matches(area: Path) -> None:
    lines = [
        line("Moon Soup", "9.50", section="Soups", description="Warm", matched=(7, "strong")),
        line("Box", "0.00"),
        line("Moon Soup", "9.50", section="Soups", description="Warm"),
        line("Moon Soup", "11.00", section="Soups"),
        line("  "),
        line("Odd", "abc"),
    ]
    write_store(area, "a", "100", lines, retry=True, raw=False)
    write_store(area, "b", "200", [line("Sun Rice", matched=(8, "weak"))])
    pull = read_pull(area.parent)

    first, second = pull.stores
    assert (first.key, first.name, first.address) == ("north/a", "Store a", "1 Invented St")
    assert (first.longitude, first.latitude) == (-122.4, 37.79)  # the store's field
    assert first.retrieved_at.isoformat() == "2026-12-01T00:00:00+00:00"
    assert [(i.name, i.section, i.price_cents, i.dish_id, i.match_tier) for i in first.items] == [
        ("Moon Soup", "Soups", 950, 7, "strong"),
        ("Box", None, None, None, None),
        ("Moon Soup", "Soups", 1100, None, None),
        ("Odd", None, None, None, None),
    ]
    assert {item.provider_item_id for item in first.items} == {None}  # no menus_raw
    assert second.items[0].provider_item_id == "200001"
    assert pull.dish_ids == {7, 8}
    assert (pull.duplicate_lines, pull.unnamed_lines) == (1, 1)
    assert (pull.zero_prices, pull.unreadable_prices) == (1, 1)


def test_stores_that_cannot_be_used_are_skipped_and_listed(area: Path) -> None:
    items = [line("Moon Soup")]
    write_store(area, "good", "1", items)
    write_store(area, "review", "2", items, verdict="review")
    write_store(area, "none", "3", items, verdict="none")
    write_store(area, "empty", "4", [])
    write_store(area, "nowhere", "5", items, location={})
    write_store(area, "zero", "6", items, location={"latitude": 0, "longitude": 0})
    write_store(area, "twin-1", "7", items)
    write_store(area.parent / "south", "twin-2", "7", items)
    write_store(area, "broken", "8", items)
    (area / "menus" / "broken.json").write_text("{")
    write_store(area, "wrong-menu", "9", items)
    raw = area / "menus_raw" / "wrong-menu.json"
    raw.write_text(raw.read_text().replace('"restaurantId": "9"', '"restaurantId": "10"'))
    with (area / "restaurants.csv").open("a", encoding="utf-8") as file:
        file.write("not-pulled,x\r\n")

    pull = read_pull(area.parent)
    assert [store.key for store in pull.stores] == ["north/good"]
    assert (pull.restaurants, pull.without_menu_file) == (11, 1)
    assert _skipped(area.parent) == {
        "north/review": REVIEW,
        "north/none": NOT_MATCHED,
        "north/empty": EMPTY,
        "north/nowhere": NO_LOCATION,
        "north/zero": NO_LOCATION,
        "north/twin-1": SHARED_ID,
        "south/twin-2": SHARED_ID,
        "north/broken": UNREADABLE,
        "north/wrong-menu": UNREADABLE,
    }


def test_review_store_loads_only_when_named(area: Path) -> None:
    write_store(area, "a", "1", [line("Moon Soup")], verdict="review")
    write_store(area, "b", "2", [line("Moon Soup")])
    assert _skipped(area.parent) == {"north/a": REVIEW}
    pull = read_pull(area.parent, accept_review=["north/a"])
    assert [store.key for store in pull.stores] == ["north/a", "north/b"]
    for wrong in ("north/b", "a"):
        with pytest.raises(NoshError) as error:
            read_pull(area.parent, accept_review=[wrong])
        assert error.value.code == "menu_review_unneeded"


def test_matches_must_exist_and_fit_the_menu(area: Path) -> None:
    write_store(area, "a", "1", [line("Moon Soup", matched=(7, "strong"))])
    path = area / "dish_matches.csv"
    good = path.read_text()
    for text, code in [
        (good.replace("Moon Soup", "Other"), "menu_matches_stale"),
        (good.splitlines()[0], "menu_matches_stale"),
        (good.replace("strong", "sure"), "menu_matches_invalid"),
        (good.replace(",7,", ",,"), "menu_matches_invalid"),
        (None, "menu_matches_missing"),
    ]:
        path.unlink()
        if text is not None:
            path.write_text(text)
        with pytest.raises(NoshError) as error:
            read_pull(area.parent)
        assert error.value.code == code
        pull = read_pull(area.parent, with_matches=False)
        assert (pull.stores[0].items[0].dish_id, pull.dish_ids) == (None, set())
        path.touch()


def test_folder_that_is_not_a_pull_is_refused(area: Path) -> None:
    with pytest.raises(NoshError) as error:
        read_pull(area)
    assert error.value.code == "menu_pull_empty"
    write_store(area, "a", "1", [line("Moon Soup")])
    (area / "restaurants.csv").unlink()
    with pytest.raises(NoshError) as error:
        read_pull(area.parent)
    assert error.value.code == "menu_pull_incomplete"


def test_text_postgres_cannot_hold_is_cleaned(area: Path) -> None:
    write_store(area, "a", "1", [line("Moon Soup")], raw=False)
    path = area / "menus" / "a.json"
    menu = json.loads(path.read_text())
    menu["items"][0]["description"] = "Warm\x00\ud800"
    path.write_text(json.dumps(menu))
    assert read_pull(area.parent).stores[0].items[0].description == "Warm"


def test_only_exact_repeats_are_duplicates(area: Path) -> None:
    lines = [
        line("Bowl", "ask", description="With tofu"),
        line("Bowl", "ask", description="With egg"),
        line("Bowl", "varies", description="With egg"),
        line("Bowl", None, description="With egg"),
        line("Bowl", "ask", description="With egg"),
    ]
    write_store(area, "a", "1", lines, raw=False)
    pull = read_pull(area.parent)
    assert (len(pull.stores[0].items), pull.duplicate_lines) == (4, 1)


def test_lines_marked_unreadable_are_left_out(area: Path) -> None:
    write_store(area, "a", "1", [line("Smudge", unreadable=True), line("Rice", unreadable=False)])
    write_store(area, "b", "2", [line("Smudge", unreadable=True)])
    pull = read_pull(area.parent)
    assert [[item.name for item in store.items] for store in pull.stores] == [["Rice"]]
    assert pull.unreadable_lines == 2
    assert _skipped(area.parent) == {"north/b": EMPTY}


def test_store_from_another_service_is_skipped(area: Path) -> None:
    write_store(area, "a", "1", [line("Rice")], service="otherdash")
    write_store(area, "b", "2", [line("Rice")], service=None)
    write_store(area, "c", "3", [line("Rice")])
    path = area / "search" / "c.json"
    answer = json.loads(path.read_text())
    answer["response"]["data"]["service"] = {"id": "otherdash"}
    path.write_text(json.dumps(answer))
    pull = read_pull(area.parent)
    assert [store.key for store in pull.stores] == ["north/b"]
    assert _skipped(area.parent) == {"north/a": OTHER_SERVICE, "north/c": OTHER_SERVICE}


@pytest.mark.parametrize("cents", [[1250], {"amount": 1250}])
def test_price_cents_that_is_not_a_number_skips_the_store(area: Path, cents: object) -> None:
    write_store(area, "a", "1", [line("Rice")])
    write_store(area, "b", "2", [line("Rice")])
    path = area / "menus_raw" / "a.json"
    raw = json.loads(path.read_text())
    raw["response"]["data"]["items"][0]["priceCents"] = cents
    path.write_text(json.dumps(raw))
    assert [store.key for store in read_pull(area.parent).stores] == ["north/b"]
    assert _skipped(area.parent) == {"north/a": UNREADABLE}


def test_retrieval_date_in_the_future_skips_the_store(area: Path) -> None:
    write_store(area, "a", "1", [line("Rice")], retrieved_on="9999-12-31")
    assert _skipped(area.parent) == {"north/a": UNREADABLE}


@pytest.mark.parametrize(
    ("name", "code"),
    [("restaurants.csv", "menu_pull_invalid"), ("dish_matches.csv", "menu_matches_invalid")],
)
def test_csv_encodings(area: Path, name: str, code: str) -> None:
    write_store(area, "a", "1", [line("Rice", matched=(7, "strong"))])
    path = area / name
    good = path.read_bytes()
    path.write_bytes(b"\xef\xbb\xbf" + good)  # a byte order mark
    assert read_pull(area.parent).stores[0].items[0].dish_id == 7
    path.write_bytes(good + "x,Caf\u00e9,,none\r\n".encode("latin-1"))
    with pytest.raises(NoshError) as error:
        read_pull(area.parent)
    assert error.value.code == code


def test_restaurant_list_without_slugs_is_refused(area: Path) -> None:
    write_store(area, "a", "1", [line("Rice")])
    (area / "restaurants.csv").write_text("name\r\na\r\n")
    with pytest.raises(NoshError) as error:
        read_pull(area.parent)
    assert error.value.code == "menu_pull_invalid"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("18.00", (1800, True)),
        ("0.07", (7, True)),
        ("0.00", (0, True)),
        (None, (None, True)),
        ("", (None, True)),
        ("-1", (None, False)),
        ("1.005", (None, False)),
        ("12+", (None, False)),
        ("NaN", (None, False)),
        ("Infinity", (None, False)),
        ("1e99", (None, False)),
    ],
)
def test_price(text: str | None, expected: tuple[int | None, bool]) -> None:
    assert parse_price(text) == expected


def test_a_purge_knows_everything_that_can_refer_to_a_place() -> None:
    """A new table with a link to places must be added to one of these lists."""
    known = {
        (column.class_.__tablename__, column.key)
        for column in (*PLACE_REFERENCES, *DERIVED_FROM_MENUS, *PILOT_FACTS)
    }
    actual = {
        (table.name, key.parent.name)
        for table in Base.metadata.tables.values()
        for key in table.foreign_keys
        if key.column.table.name == "places"
    }
    assert actual == known | {("place_sources", "place_id")}
