"""Automatic checks on catalog files, and the answer-key corrections file."""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.catalog.evaluation import KEY_IDS, build_answer_key, parse_corrections
from app.catalog.loading import parse_catalog_file, parse_release_number
from app.catalog.records import clean_aliases, find_cycle_members, parse_dishes
from app.catalog.service import redirect_base_links
from app.core.errors import NoshError
from tests.catalog_samples import CATALOG_DIR, SAMPLE_PATH, file_bytes, raw_dish


def test_committed_sample_passes_every_check() -> None:
    catalog = parse_catalog_file(SAMPLE_PATH.read_bytes(), "1.0", allow_sample=True)
    assert (len(catalog.dishes), catalog.rules_version) == (500, "1.1")


@pytest.mark.parametrize(
    "changes",
    [
        {"n": 0},
        {"n": "7"},
        {"name": " Carbonara"},
        {"aliases": [""]},
        {"name": "Carbo\0nara"},
        {"aliases": ["Carbo\0nara"]},
        {"desc": "A\0B"},
        {"tags": ["\ud800"]},
        {"primary": ""},
        {"primary": "Atlantis"},
        {"secondary": "Atlantis"},
        {"format": "noodles"},
        {"protein": []},
        {"protein": ["none", "pork"]},
        {"contains": ["pork", "pork"]},
        {"spice": 4},
        {"spice": True},
        {"heavy": 0},
        {"fam": 5},
        {"texture": []},
        {"flavour": ["sweet", "sour", "smoky", "nutty"]},
        {"adapt": ["technique"]},
        {"ing": []},
        {"ing": [[f"item {i}", "base", 1] for i in range(13)]},
        {"ing": [["egg", "base", 3], ["Egg", "fat", 1]]},
        {"ing": [["egg", "base"]]},
        {"ing": [["egg", "main", 3]]},
        {"ing": [["egg", "base", 4]]},
        {"confidence": "high"},
    ],
)
def test_bad_field_is_reported(changes: dict[str, Any]) -> None:
    parsed = parse_dishes([{**raw_dish(1, "Carbonara"), **changes}])
    assert parsed.problems
    assert parsed.records == []


def test_identity_problems_are_all_reported() -> None:
    parsed = parse_dishes(
        [
            raw_dish(1, "Carbonara"),
            raw_dish(2, "carbonara"),
            raw_dish(2, "Gricia"),
            raw_dish(3, "A", parent="B"),
            raw_dish(4, "B", parent="A"),
            raw_dish(5, "Orphan", parent="Nothing"),
            raw_dish(None, "Unnumbered"),
        ]
    )
    assert sorted(p.code for p in parsed.problems) == [
        "duplicate_id",
        "duplicate_name",
        "id",
        "parent_cycle",
        "parent_cycle",
        "unknown_parent",
    ]


@pytest.mark.parametrize("raw", [None, [], {}, ["text"], [None]])
def test_wrong_shape_is_a_problem_not_a_crash(raw: object) -> None:
    assert parse_dishes(raw).problems


@pytest.mark.parametrize(
    ("content", "number", "code"),
    [
        (b"not json", "1.0", "catalog_invalid"),
        (b"[]", "1.0", "catalog_invalid"),
        (file_bytes([raw_dish(1, "A")], version="unknown"), "1.0", "catalog_invalid"),
        (file_bytes([raw_dish(1, "A")]), "2.0", "catalog_invalid"),
        (SAMPLE_PATH.read_bytes(), "1.0", "catalog_is_sample"),
    ],
)
def test_file_refused(content: bytes, number: str, code: str) -> None:
    with pytest.raises(NoshError) as error:
        parse_catalog_file(content, number)
    assert error.value.code == code


def test_release_numbers() -> None:
    assert parse_release_number("1.10") > parse_release_number("1.9")
    for text in ("1", "1.", "0.1", "1.0.0", "-1.0", "v1.0"):
        with pytest.raises(NoshError):
            parse_release_number(text)


def test_clean_aliases_ignores_case() -> None:
    cleaned = clean_aliases("Fan tuan", ["fan tuan", "Rice roll", "rice roll", "飯糰"])
    assert (cleaned.kept, cleaned.same_as_name, cleaned.repeated) == (["Rice roll", "飯糰"], 1, 1)


def test_turkish_dotted_capital_is_the_same_letter() -> None:
    parsed = parse_dishes([raw_dish(1, "İskender"), raw_dish(2, "iskender")])
    assert [p.code for p in parsed.problems] == ["duplicate_name"]
    assert clean_aliases("İskender", ["iskender", "i\u0307skender"]).same_as_name == 2


def test_cycle_members_excludes_dishes_that_only_lead_to_a_cycle() -> None:
    assert sorted(find_cycle_members({1: 2, 2: 3, 3: 2, 4: None})) == [2, 3]


def test_base_links_follow_merges_without_loops() -> None:
    # 1 was merged into 3, and 3 descended from 1 through 2.
    links = {1: None, 2: 1, 3: 2, 4: 1}
    assert redirect_base_links(links, {1: 3}, stored=links) == {2: 3, 3: None, 4: 3}
    # The target descended directly from the dish it replaced.
    assert redirect_base_links({1: None, 2: 1}, {1: 2}, stored={}) == {2: None}


def test_which_link_in_a_loop_is_dropped() -> None:
    # 3 became 2 and 4 became 1, so 1 and 2 are both merge targets in one loop.
    links = {1: 2, 2: 4, 3: None, 4: None}
    redirects = {3: 2, 4: 1}

    def dropped(stored: dict[int, int | None], *protected: int) -> list[int]:
        result = redirect_base_links(links, redirects, stored=stored, protected=protected)
        return [d for d in (1, 2) if result[d] is None]

    assert dropped(links) == [1]
    assert dropped({**links, 2: None}) == [2]
    assert dropped({**links, 1: None}) == [1]
    assert dropped(links, 1) == [2]
    assert dropped({**links, 1: None}, 1) == [2]
    assert dropped(links, 1, 2) == [1]
    # A protected target keeps its link when another dish can lose its own.
    chain = {1: None, 2: 1, 3: 2}
    assert redirect_base_links(chain, {1: 3}, stored=chain, protected=[3]) == {2: None, 3: 2}


def test_committed_key_corrections_match_the_catalog() -> None:
    """The full catalog is not in the repository, so check the key dishes in the sample."""
    document = json.loads((CATALOG_DIR / "answer-key-v1.1.json").read_text())
    corrections = parse_corrections(document)
    assert document["mark"] == "generated"
    assert all(c.n in KEY_IDS and c.old != c.new for c in corrections)

    raw = json.loads(SAMPLE_PATH.read_text())["dishes"]
    sampled = {dish["n"] for dish in raw} & set(KEY_IDS)
    in_sample = [c for c in corrections if c.n in sampled]
    assert in_sample
    key = {dish.id: dish for dish in build_answer_key(raw, in_sample, sampled)}
    assert key.keys() == sampled
    # Every new value is valid, including for dishes outside the sample.
    for c in corrections:
        assert not parse_dishes([raw_dish(c.n, c.name, **{c.field: c.new})]).problems


def test_key_refuses_missing_dishes_and_stale_corrections() -> None:
    raw = [raw_dish(1, "A"), raw_dish(2, "B")]
    change = {"n": 1, "name": "A", "field": "role", "from": "main", "to": "snack", "reason": "x"}
    key = build_answer_key(raw, parse_corrections({"corrections": [change]}), [1, 2])
    assert [dish.role for dish in key] == ["snack", "main"]
    assert raw[0]["role"] == "main"
    # A later release that already has the new value needs no new key.
    adopted = [raw_dish(1, "A", role="snack"), raw_dish(2, "B")]
    assert build_answer_key(adopted, parse_corrections({"corrections": [change]}), [1, 2]) == key

    with pytest.raises(NoshError, match="lacks 1"):
        build_answer_key(raw, [], [1, 2, 3])
    for stale in ({"from": "side"}, {"name": "B"}, {"n": 9}, {"field": "roles"}):
        with pytest.raises(NoshError):
            build_answer_key(raw, parse_corrections({"corrections": [{**change, **stale}]}), [1, 2])
