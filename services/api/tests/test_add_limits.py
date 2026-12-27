"""The step that writes food limits into the personal build's data file (D077).  Invented data."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPT = Path(__file__).parents[3] / "prototypes" / "lunch-pick" / "add_limits.py"


def _script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("add_limits", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _dish(n: int, name: str, protein: str, contains: list[str], spice: int = 0) -> dict[str, Any]:
    return {
        "n": n,
        "name": name,
        "desc": "Invented.",
        "protein": [protein],
        "contains": contains,
        "spice": spice,
        "ing": [["rice", "base", 3]],
    }


CATALOG = [
    _dish(1, "Test pork bowl", "pork", ["pork"], spice=2),
    _dish(2, "Test greens", "none", []),
    _dish(3, "Not in the data", "beef", ["beef"]),
]


def _data(*ids: int) -> dict[str, Any]:
    return {
        "area": "Testville",
        "restaurants": [
            {
                "name": "A",
                "offers": [
                    {"d": 1, "names": ["Pork bowl"], "price": "12"},
                    {"d": 2, "names": ["Greens with shrimp"], "price": None},
                    {"d": 2, "names": ["Greens"], "price": None},
                ],
            }
        ],
        "dishes": {str(n): {"name": f"Dish {n}", "fam": 1} for n in ids},
        "nb": {},
    }


def test_marks_dishes_by_their_facts_and_offers_by_their_menu_line() -> None:
    script = _script()
    data = _data(1, 2)
    out = script.add_limits(data, CATALOG, script.load_rule())
    assert out["limits"] == [
        "meat_and_fish", "pork", "beef", "fish", "shellfish", "dairy", "spicy",
    ]  # fmt: skip
    assert out["dishes"]["1"]["no"] == ["meat_and_fish", "pork", "spicy"]
    assert out["dishes"]["2"] == {"name": "Dish 2", "fam": 1}
    pork, shrimp, plain = out["restaurants"][0]["offers"]
    assert pork == {"d": 1, "names": ["Pork bowl"], "price": "12"}  # the dish already says it
    assert shrimp["no"] == ["meat_and_fish", "shellfish"]
    assert "no" not in plain
    assert "limits" not in data and "no" not in data["dishes"]["1"]  # the input is not changed


def test_running_it_twice_gives_the_same_file() -> None:
    script = _script()
    once = script.add_limits(_data(1, 2), CATALOG, script.load_rule())
    assert script.add_limits(once, CATALOG, script.load_rule()) == once


def test_refuses_a_catalog_without_the_datas_dishes() -> None:
    script = _script()
    with pytest.raises(SystemExit, match="Not in this catalog: 9"):
        script.add_limits(_data(1, 2, 9), CATALOG, script.load_rule())
