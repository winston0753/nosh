"""Mapping one menu line (D054), and scoring the mapping.  No database."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from app.core.errors import NoshError
from app.offerings.evaluation import failures, parse_labelled_set, score_mapping
from app.offerings.mapping import Catalog, CatalogDish, Mapping, Method, Outcome, line_key, words
from tests.catalog_samples import file_bytes
from tests.mapping_samples import mapping_dishes

EXAMPLE = Path(__file__).parent / "data" / "menu-mapping-example.json"
API_ROOT = Path(__file__).resolve().parents[1]


def _catalog(dishes: list[dict[str, Any]] | None = None) -> Catalog:
    return Catalog(
        CatalogDish(
            dish["n"],
            dish["name"],
            tuple(dish["aliases"]),
            tuple(dish["tags"]),
            tuple(name for name, _, _ in dish["ing"]),
            tuple(dish["protein"]),
        )
        for dish in dishes or mapping_dishes()
    )


CATALOG = _catalog()
NOT_IN_CATALOG = Mapping(Outcome.NOT_IN_CATALOG)


@pytest.mark.parametrize(
    ("name", "dish_id", "method"),
    [
        ("Pad Thai", 4, Method.NAME),
        ("PAD THAI (GF)", 4, Method.NAME),
        ("L12. Pad Thai Lunch Special", 4, Method.NAME),
        ("S6.Pad Thai", 4, Method.NAME),
        ("Mapo Tofu 麻婆豆腐", 7, Method.NAME),
        ("麻婆豆腐", 7, Method.ALIAS),
        ("Khao Pàd", 1, Method.ALIAS),
        ("Fish & Chips", 6, Method.NAME),
    ],
)
def test_whole_name_or_alias_is_the_dish(name: str, dish_id: int, method: Method) -> None:
    assert CATALOG.map_line(name) == Mapping(Outcome.MAPPED, dish_id, method)


@pytest.mark.parametrize(
    "name",
    ["Pad Thai Fries", "Pad Tha", "Thai Iced Tea", "Rice", "Chips", "Chicken", "Large", "!!", ""],
)
def test_a_line_that_only_resembles_a_dish_is_not_mapped(name: str) -> None:
    assert CATALOG.map_line(name, cuisines=["Thai"]) == NOT_IN_CATALOG


@pytest.mark.parametrize(
    "name", ["Chicken Pad Thai", "Pad Thai with Chicken", "Pad Thai - Chicken"]
)
def test_protein_is_the_restaurants_version(name: str) -> None:
    assert CATALOG.map_line(name) == Mapping(Outcome.MAPPED, 4, Method.NAME, "chicken")


def test_another_protein_than_the_dish_is_named_after_is_not_that_dish() -> None:
    assert CATALOG.map_line("Balti").dish_id == 5
    assert CATALOG.map_line("Vegetable Balti").dish_id is None
    # The catalog says that mapo tofu has pork.
    assert CATALOG.map_line("Pork Mapo Tofu").dish_id == 7
    assert CATALOG.map_line("Shrimp Mapo Tofu").dish_id is None


@pytest.mark.parametrize(
    "name",
    [
        *("Balti (Vegetable)", "Balti [Prawns]", "B2. Balti (Vegetable)", "Balti (Crab)"),
        *("Balti (our own vegetable recipe)", "Mapo Tofu (Shrimp)"),
    ],
)
def test_brackets_do_not_hide_another_protein(name: str) -> None:
    assert CATALOG.map_line(name).dish_id is None


def test_protein_in_brackets_is_reported_like_any_other() -> None:
    assert CATALOG.map_line("Balti (Chicken)") == Mapping(
        Outcome.MAPPED, 5, Method.ALIAS, "chicken"
    )
    assert CATALOG.map_line("Balti (mild)") == Mapping(Outcome.MAPPED, 5, Method.ALIAS)
    long = CATALOG.map_line("Pad Thai (rice noodles, shrimp)")
    assert long == Mapping(Outcome.MAPPED, 4, Method.NAME, "shrimp")
    asked = CATALOG.map_line("Korma (slow cooked shrimp)")
    assert (asked.outcome, asked.kind, asked.protein) == (Outcome.ASK_OWNER, "korma", "shrimp")


def test_kind_of_dish_follows_the_owners_order() -> None:
    # 1. The line's own words come before the restaurant's cuisine.
    own = CATALOG.map_line("Fried Rice", "Our Yangzhou fried rice", ["Thai"])
    assert (own.dish_id, own.method) == (2, Method.DESCRIPTION)
    assert CATALOG.map_line("Fried Rice (Yangzhou Style)").method is Method.DESCRIPTION
    # 2. The cuisine points to the dish named after it, or to its only dish.
    inferred = CATALOG.map_line("Chicken Fried Rice", "With egg", ["Thai"])
    assert inferred == Mapping(Outcome.MAPPED, 1, Method.INFERRED, "chicken")
    assert CATALOG.map_line("Fried Rice", cuisines=["Chinese"]).dish_id == 2
    # 3. Otherwise the owner is asked, with one question for every protein.
    for name in ("Fried Rice", "Shrimp Fried Rice"):
        asked = CATALOG.map_line(name, "With egg", ["Italian"])
        assert (asked.outcome, asked.dish_id) == (Outcome.ASK_OWNER, None)
        assert (asked.kind, asked.candidates) == ("fried rice", (1, 2, 3))


def test_two_dishes_described_are_not_one() -> None:
    both = CATALOG.map_line("Fried Rice", "Thai fried rice or Yangzhou fried rice")
    assert both.outcome is Outcome.ASK_OWNER


def test_an_ingredient_in_the_description_does_not_name_the_dish() -> None:
    assert CATALOG.map_line("Fried Rice", "With pineapple").outcome is Outcome.ASK_OWNER


def test_cuisine_does_not_choose_a_dish_known_only_by_an_alias() -> None:
    assert CATALOG.map_line("Lamb Sandwich", cuisines=["Indian"]).outcome is Outcome.ASK_OWNER


def test_name_that_two_dishes_share_is_asked() -> None:
    dishes = mapping_dishes()
    dishes[1]["aliases"] = ["House rice plate"]
    dishes[2]["aliases"] = ["house rice plates"]
    shared = _catalog(dishes).map_line("House Rice Plate")
    assert (shared.outcome, shared.candidates) == (Outcome.ASK_OWNER, (2, 3))


def test_mapping_does_not_depend_on_the_catalogs_order() -> None:
    backwards = _catalog(mapping_dishes()[::-1])
    for name in ("Fried Rice", "Shrimp Pad Thai", "Sandwich"):
        assert backwards.map_line(name, "Thai style") == CATALOG.map_line(name, "Thai style")


def test_words_and_line_keys() -> None:
    assert words("Crème Brûlée’s & Cookies") == words("creme brulees and cookie")
    assert words("Pies") == words("Pie")
    assert words("Hummus") == ("hummus",)
    assert line_key("A", None) == line_key("A", "") != line_key("A", "B")
    assert line_key("AB", "C") != line_key("A", "BC")


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------

IDS = {dish["n"] for dish in mapping_dishes()}


def test_score_counts_right_wrong_and_missed_lines() -> None:
    labelled = parse_labelled_set(
        {
            "labelled_by": "test",
            "lines": [
                {"name": "Pad Thai", "expected": 4},
                {"name": "Pad Thai", "expected": 1},
                {"name": "Pad Thai", "expected": "not_in_catalog"},
                {"name": "Noodles Bangkok", "expected": 4},
                {"name": "Fried Rice", "expected": "ask_owner"},
            ],
        },
        IDS,
    )
    score = score_mapping(CATALOG, labelled)
    assert (score.precision.right, score.precision.total) == (1, 3)
    assert (score.recall.right, score.recall.total) == (1, 3)
    assert (score.asked.right, score.asked.total) == (1, 1)
    assert [line.expected for line, _ in score.wrong] == [1, "not_in_catalog", 4]
    assert len(failures(score, min_precision=0.5, min_recall=0.3)) == 1
    assert failures(score) == []


def test_nothing_mapped_does_not_meet_a_mark() -> None:
    labelled = parse_labelled_set(
        {"labelled_by": "test", "lines": [{"name": "Cola", "expected": "not_in_catalog"}]}, IDS
    )
    score = score_mapping(CATALOG, labelled)
    assert score.precision.share is None
    assert len(failures(score, min_precision=0.1, min_recall=0.1)) == 2


@pytest.mark.parametrize(
    ("document", "code"),
    [
        ([], "labelled_set_invalid"),
        ({"labelled_by": "x", "lines": []}, "labelled_set_invalid"),
        ({"labelled_by": "x", "lines": [{"name": "A", "expected": "?"}]}, "labelled_set_invalid"),
        ({"labelled_by": "x", "lines": [{"name": "A", "expected": True}]}, "labelled_set_invalid"),
        (
            {"labelled_by": "x", "lines": [{"name": "A", "expected": 99}]},
            "labelled_set_unknown_dish",
        ),
    ],
)
def test_unusable_labelled_set_is_refused(document: object, code: str) -> None:
    with pytest.raises(NoshError) as caught:
        parse_labelled_set(document, IDS)
    assert caught.value.code == code


def test_job_reports_without_a_mark_and_fails_below_one(tmp_path: Path) -> None:
    catalog = tmp_path / "catalog.json"
    catalog.write_bytes(file_bytes(mapping_dishes()))

    def run(*arguments: str, labelled: Path = EXAMPLE) -> subprocess.CompletedProcess[str]:
        command = [sys.executable, "-m", "jobs.evaluate_menu_mapping.evaluate"]
        files = ["--catalog", str(catalog), "--labelled", str(labelled)]
        return subprocess.run(
            [*command, *files, *arguments], capture_output=True, text=True, cwd=API_ROOT
        )

    report = run()
    assert report.returncode == 0, report.stderr
    assert "Precision, right among the lines given a dish: 5/5 (100.0%)" in report.stdout
    assert "Recall, right among the lines that have a dish: 5/6 (83.3%)" in report.stdout
    assert "not a pass" in report.stdout
    assert run("--min-precision", "1", "--min-recall", "0.8").returncode == 0
    assert run("--min-recall", "0.9").returncode == 1
    assert run(labelled=tmp_path / "missing.json").returncode == 2


def test_example_is_a_valid_labelled_set() -> None:
    assert parse_labelled_set(json.loads(EXAMPLE.read_text()), IDS).lines
