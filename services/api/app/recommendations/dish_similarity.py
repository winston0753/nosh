"""How alike two dishes eat, from their catalog facts.  Pure; no model, no database.

The same measure as ``prototypes/lunch-pick/build_data.py``: weighted Jaccard over
ingredients (how central, times how rare in the catalog) and over tags (how rare),
plus how close the spice and heaviness are.
"""

from __future__ import annotations

import math
from collections.abc import Collection, Mapping
from dataclasses import dataclass

_MAX_CENTRALITY = 3


@dataclass(frozen=True)
class Frequencies:
    """In how many of the catalog's dishes each ingredient and tag occurs."""

    dishes: int
    ingredients: Mapping[str, int]
    tags: Mapping[str, int]


@dataclass(frozen=True)
class Vector:
    ingredients: Mapping[str, float]
    tags: Mapping[str, float]
    spice: int
    heaviness: int


def build_vector(
    ingredients: Collection[tuple[str, int]],
    tags: Collection[str],
    spice: int,
    heaviness: int,
    frequencies: Frequencies,
) -> Vector:
    """``ingredients`` are (name, centrality).  Tags are ``fact:value``."""
    central: dict[str, int] = {}
    for name, centrality in ingredients:
        central[name.lower()] = max(centrality, central.get(name.lower(), 0))

    def rarity(counts: Mapping[str, int], key: str) -> float:
        return math.log(frequencies.dishes / counts.get(key, 1))

    return Vector(
        {
            name: centrality / _MAX_CENTRALITY * rarity(frequencies.ingredients, name)
            for name, centrality in central.items()
        },
        {tag: rarity(frequencies.tags, tag) for tag in tags},
        spice,
        heaviness,
    )


def similarity(a: Vector, b: Vector) -> float:
    """From 0 (nothing in common) to 1 (the same), rounded so that it never varies."""
    distance = (abs(a.spice - b.spice) / 3 + abs(a.heaviness - b.heaviness) / 2) / 2
    tags = 0.85 * _weighted_jaccard(a.tags, b.tags) + 0.15 * (1 - distance)
    return round(0.6 * _weighted_jaccard(a.ingredients, b.ingredients) + 0.4 * tags, 6)


def shared_ingredients(a: Vector, b: Vector, limit: int = 2) -> tuple[str, ...]:
    """The ingredients that say most about both, the most telling first."""
    shared = {
        name: min(weight, b.ingredients[name])
        for name, weight in a.ingredients.items()
        if weight and b.ingredients.get(name)
    }
    return tuple(sorted(shared, key=lambda name: (-shared[name], name))[:limit])


def _weighted_jaccard(a: Mapping[str, float], b: Mapping[str, float]) -> float:
    keys = a.keys() | b.keys()
    union = sum(max(a.get(key, 0), b.get(key, 0)) for key in keys)
    return sum(min(a[key], b[key]) for key in a.keys() & b.keys()) / union if union else 0.0
