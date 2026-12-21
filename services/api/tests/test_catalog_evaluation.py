"""The D053 pass mark for a generated batch."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest

from app.catalog.evaluation import BatchResult, MissedAllergen, Score, score_batch
from app.catalog.records import DishRecord
from jobs.evaluate_catalog import evaluate
from tests.catalog_samples import file_bytes, raw_dish

_KEY = [DishRecord.model_validate(raw_dish(n, f"Key {n}")) for n in range(1, 13)]
_NAMES = [*(dish.name for dish in _KEY), "Carbonara"]


def _score(
    count: int, changes: dict[int, dict[str, Any]] | None = None, *extra: Any
) -> BatchResult:
    """Score a batch holding the first ``count`` key dishes, some of them changed."""
    batch = [raw_dish(None, f"KEY {n}", **(changes or {}).get(n, {})) for n in range(1, count + 1)]
    return score_batch([*batch, *extra], _KEY, _NAMES)


def test_perfect_batch_with_new_dishes_passes() -> None:
    result = _score(8, None, raw_dish(None, "New one", parent="Carbonara"))
    assert result.passed
    assert result.judgement_pooled == Score(48, 48)


@pytest.mark.parametrize(("count", "passes"), [(7, False), (8, True), (10, True), (11, False)])
def test_number_of_key_dishes(count: int, passes: bool) -> None:
    assert _score(count).passed is passes


@pytest.mark.parametrize(
    ("score", "percent", "reached"),
    [
        (Score(9, 10), 90, True),
        (Score(8, 9), 90, False),
        (Score(89, 100), 90, False),
        (Score(57, 60), 95, True),
        (Score(56, 60), 95, False),
        (Score(0, 0), 90, False),
    ],
)
def test_thresholds_are_exact(score: Score, percent: int, reached: bool) -> None:
    assert score.reaches(percent) is reached


@pytest.mark.parametrize(
    "wrong",
    [
        {"format": "soup"},
        {"role": "snack"},
        {"protein": ["pork", "egg"]},
        {"starch": "rice"},
        {"primary": "France"},
        {"contains": ["pork", "gluten", "egg"]},
    ],
)
def test_each_must_be_right_field_stands_alone(wrong: dict[str, Any]) -> None:
    assert _score(10, {1: wrong}).passed
    assert not _score(9, {1: wrong}).passed
    result = _score(10, {1: wrong, 2: wrong})
    assert not result.passed
    assert len(result.failures) == 1


def test_lists_compare_as_sets() -> None:
    assert _score(8, {1: {"contains": ["gluten", "pork"]}}).passed


def test_missed_allergen_is_listed_even_when_the_batch_passes() -> None:
    result = _score(10, {3: {"contains": ["pork"]}})
    assert result.passed
    assert result.missed_allergens == [MissedAllergen("Key 3", "gluten")]


@pytest.mark.parametrize(
    ("change", "matched"),
    [
        ({"spice": 2}, True),
        ({"spice": 3}, False),
        ({"fam": 4}, False),
        ({"flavour": ["sweet", "cheesy"]}, True),
        ({"flavour": []}, False),
        ({"texture": ["soft"]}, False),
        ({"meal": "dinner"}, True),
        ({"meal": "breakfast"}, False),
    ],
)
def test_judgement_rules(change: dict[str, Any], matched: bool) -> None:
    assert _score(8, {1: change}).judgement_pooled.matched == (48 if matched else 47)


def test_empty_lists_agree_and_lunch_is_not_dinner() -> None:
    key = [DishRecord.model_validate(raw_dish(1, "Key 1", flavour=[], meal="lunch"))]
    result = score_batch([raw_dish(1, "Key 1", flavour=[], meal="dinner")], key, [])
    assert result.judgement["flavours"] == Score(1, 1)
    assert result.judgement["meal_fit"] == Score(0, 1)


def test_judgement_fields_are_pooled_but_reported_one_by_one() -> None:
    wrong = {"flavour": ["sweet"]}
    result = _score(10, {n: wrong for n in (1, 2, 3)})
    assert result.judgement["flavours"] == Score(7, 10)
    assert result.passed  # 57 of 60
    assert not _score(10, {n: wrong for n in (1, 2, 3, 4)}).passed


@pytest.mark.parametrize(
    "extra",
    [
        raw_dish(None, "New", format="noodles"),
        raw_dish(None, "New", parent="Nothing"),
        raw_dish(None, "carbonara"),
        raw_dish(None, "Key 1"),
    ],
)
def test_one_failed_automatic_check_fails_the_batch(extra: dict[str, Any]) -> None:
    result = _score(8, None, extra)
    assert result.failures == ["1 automatic check(s) failed"]


@pytest.mark.parametrize(
    ("batch", "exit_code"),
    [
        ({}, 2),
        ({"dishes": None}, 2),
        ({"dishes": {}}, 2),
        ({"dishes": []}, 2),
        ({"dishes": [raw_dish(None, "New")]}, 1),
    ],
)
def test_exit_code_tells_an_unusable_batch_from_a_failing_one(
    batch: dict[str, Any], exit_code: int, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = {
        "catalog": file_bytes([raw_dish(n, f"Key {n}") for n in range(1, 209)]),
        "batch": json.dumps(batch).encode(),
        "corrections": b'{"corrections": []}',
    }
    arguments = ["evaluate"]
    for name, content in files.items():
        (tmp_path / name).write_bytes(content)
        arguments += [f"--{name}", str(tmp_path / name)]
    monkeypatch.setattr(sys, "argv", arguments)
    with pytest.raises(SystemExit) as stopped:
        evaluate.main()
    assert stopped.value.code == exit_code
