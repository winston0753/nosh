"""Scoring a generated batch against the answer key (D053).  Pure.

Every batch hides 8 to 10 dishes from the key: the 208 seed dishes, brought up
to rules v1.1 by ``catalog/answer-key-v1.1.json``.  The key was generated too,
so a score says how well a batch agrees with it, not how true the batch is.

Key dishes are found in a batch by name, ignoring case.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any, Final

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.catalog.records import DishRecord, Problem, name_key, parse_dishes
from app.core.errors import NoshError

KEY_IDS: Final = range(1, 209)
MIN_KEY_DISHES: Final = 8
MAX_KEY_DISHES: Final = 10
MUST_BE_RIGHT_PERCENT: Final = 90
JUDGEMENT_PERCENT: Final = 95

MUST_BE_RIGHT_FIELDS: Final = (
    "format",
    "role",
    "proteins",
    "starch",
    "home_country",
    "typically_contains",
)


# ---------------------------------------------------------------------------
# Answer key
# ---------------------------------------------------------------------------


class KeyCorrection(BaseModel):
    """One change to the key.  Field names and values are as in the catalog file."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    n: int
    name: str
    field: str
    old: str | list[str] = Field(alias="from")
    new: str | list[str] = Field(alias="to")
    reason: str = Field(min_length=1)


def _key_error(message: str) -> NoshError:
    return NoshError(code="answer_key_invalid", message=message, status_code=422)


def parse_corrections(document: Mapping[str, Any]) -> list[KeyCorrection]:
    try:
        corrections = [KeyCorrection.model_validate(c) for c in document["corrections"]]
    except (KeyError, TypeError, ValidationError) as exc:
        raise _key_error(f"The corrections file cannot be read: {exc}") from exc
    if len({(c.n, c.field) for c in corrections}) != len(corrections):
        raise _key_error("The corrections file changes the same fact twice")
    return corrections


def build_answer_key(
    raw_dishes: Iterable[Mapping[str, Any]],
    corrections: Iterable[KeyCorrection],
    key_ids: Iterable[int] = KEY_IDS,
) -> list[DishRecord]:
    """Take the key dishes from raw catalog records and apply the corrections.

    A correction must match the catalog it was written for, so a changed
    catalog cannot be scored with stale corrections by accident.  One that a
    later release has already adopted is fine: there is nothing left to change.
    """
    wanted = set(key_ids)
    raw = {dish["n"]: dict(dish) for dish in raw_dishes if dish.get("n") in wanted}
    missing = sorted(wanted - raw.keys())
    if missing:
        raise _key_error(f"The catalog file lacks {len(missing)} answer-key dish(es): {missing}")
    for change in corrections:
        dish = raw.get(change.n)
        if dish is None or dish["name"] != change.name:
            raise _key_error(f"Correction for {change.n} {change.name!r} matches no key dish")
        if change.field not in dish or not any(
            _same_values(dish[change.field], value) for value in (change.old, change.new)
        ):
            raise _key_error(
                f"Correction for {change.name!r} expects {change.field} to be "
                f"{change.old!r} or {change.new!r}"
            )
        dish[change.field] = change.new
    try:
        return [DishRecord.model_validate(raw[n]) for n in sorted(raw)]
    except ValidationError as exc:
        raise _key_error(f"The answer key fails the field checks: {exc}") from exc


# ---------------------------------------------------------------------------
# Comparing fields
# ---------------------------------------------------------------------------


def _same_values(left: Any, right: Any) -> bool:
    if isinstance(left, list) and isinstance(right, list):
        return set(left) == set(right)
    return bool(left == right)


def _within_one_step(left: Any, right: Any) -> bool:
    return bool(abs(left - right) <= 1)


def _shares_a_value(left: Any, right: Any) -> bool:
    """Two empty lists agree that there is nothing to tag."""
    return bool(set(left) & set(right)) or not (left or right)


def _meal_fits(left: Any, right: Any) -> bool:
    """'either' means lunch or dinner, so it agrees with both, but not with breakfast."""
    return left == right or ({left, right} in ({"either", "lunch"}, {"either", "dinner"}))


_JUDGEMENT: Final[Mapping[str, Callable[[Any, Any], bool]]] = {
    "spice": _within_one_step,
    "heaviness": _within_one_step,
    "textures": _shares_a_value,
    "flavours": _shares_a_value,
    "us_familiarity": _within_one_step,
    "meal_fit": _meal_fits,
}
JUDGEMENT_FIELDS: Final = tuple(_JUDGEMENT)


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Score:
    matched: int
    total: int

    def reaches(self, percent: int) -> bool:
        """Whole-number comparison, so 9 of 10 is exactly 90%."""
        return self.total > 0 and self.matched * 100 >= percent * self.total

    def __str__(self) -> str:
        return f"{self.matched}/{self.total}"


@dataclass(frozen=True)
class Mismatch:
    dish: str
    field: str
    key: Any
    batch: Any


@dataclass(frozen=True)
class MissedAllergen:
    dish: str
    allergen: str


@dataclass(frozen=True)
class BatchResult:
    key_dishes: list[str]
    problems: list[Problem]
    must_be_right: dict[str, Score]
    judgement: dict[str, Score]
    mismatches: list[Mismatch] = field(default_factory=list)
    # For the owner to review, whatever the score.
    missed_allergens: list[MissedAllergen] = field(default_factory=list)

    @property
    def judgement_pooled(self) -> Score:
        """All judgement fields together.

        D053 does not say whether 95% is per field or pooled.  Pooled is the
        reading used here, awaiting the owner's confirmation.
        """
        scores = self.judgement.values()
        return Score(sum(s.matched for s in scores), sum(s.total for s in scores))

    @property
    def failures(self) -> list[str]:
        failures = []
        if not MIN_KEY_DISHES <= len(self.key_dishes) <= MAX_KEY_DISHES:
            failures.append(
                f"holds {len(self.key_dishes)} key dishes, not {MIN_KEY_DISHES} to {MAX_KEY_DISHES}"
            )
        if self.problems:
            failures.append(f"{len(self.problems)} automatic check(s) failed")
        failures += [
            f"{name} is {score}, below {MUST_BE_RIGHT_PERCENT}%"
            for name, score in self.must_be_right.items()
            if not score.reaches(MUST_BE_RIGHT_PERCENT)
        ]
        if not self.judgement_pooled.reaches(JUDGEMENT_PERCENT):
            failures.append(
                f"judgement fields are {self.judgement_pooled}, below {JUDGEMENT_PERCENT}%"
            )
        return failures

    @property
    def passed(self) -> bool:
        return not self.failures


def score_batch(
    raw_batch: object, key: Iterable[DishRecord], catalog_names: Iterable[str]
) -> BatchResult:
    """Check and score one batch of raw records.

    ``catalog_names`` are the dishes that already exist: a batch dish may name
    one as its parent, but must not repeat one unless it is a hidden key dish.
    """
    known = set(catalog_names)
    key_by_name = {name_key(dish.name): dish for dish in key}
    parsed = parse_dishes(raw_batch, require_ids=False, known_names=known)
    taken = {name_key(name) for name in known} - key_by_name.keys()
    problems = [
        *parsed.problems,
        *(
            Problem("duplicate_name", dish.name, "is already in the catalog")
            for dish in parsed.records
            if name_key(dish.name) in taken
        ),
    ]

    pairs: dict[str, tuple[DishRecord, DishRecord]] = {}
    for dish in parsed.records:
        name = name_key(dish.name)
        if name in key_by_name:
            pairs.setdefault(name, (key_by_name[name], dish))

    mismatches: list[Mismatch] = []

    def score(name: str, agrees: Callable[[Any, Any], bool]) -> Score:
        matched = 0
        for expected, actual in pairs.values():
            left, right = getattr(expected, name), getattr(actual, name)
            if agrees(left, right):
                matched += 1
            else:
                mismatches.append(Mismatch(expected.name, name, left, right))
        return Score(matched, len(pairs))

    return BatchResult(
        key_dishes=[expected.name for expected, _ in pairs.values()],
        problems=problems,
        must_be_right={name: score(name, _same_values) for name in MUST_BE_RIGHT_FIELDS},
        judgement={name: score(name, agrees) for name, agrees in _JUDGEMENT.items()},
        mismatches=mismatches,
        missed_allergens=[
            MissedAllergen(expected.name, allergen)
            for expected, actual in pairs.values()
            for allergen in expected.typically_contains
            if allergen not in actual.typically_contains
        ],
    )
