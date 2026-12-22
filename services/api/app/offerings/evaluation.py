"""Scoring the menu mapping against lines labelled by hand (D041).  Pure.

A labelled set is::

    {"labelled_by": "...", "lines": [
      {"name": "Fried rice", "description": "Thai style", "cuisines": ["Thai"],
       "expected": 1234}, ...]}

``expected`` is a dish number, ``"ask_owner"`` (the line names only a kind of
dish, and nothing says which) or ``"not_in_catalog"``.  ``description`` and
``cuisines`` may be left out.

The real set and its pass mark are not decided (open question 17), so a score
passes or fails only against marks that the caller gives.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Collection
from dataclasses import dataclass
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.core.errors import NoshError
from app.offerings.mapping import Catalog, Mapping, Outcome


class LabelledLine(BaseModel):
    model_config = ConfigDict(frozen=True, strict=True, extra="forbid")

    name: Annotated[str, Field(min_length=1)]
    description: str | None = None
    cuisines: list[str] = []
    expected: int | Literal["ask_owner", "not_in_catalog"]


class LabelledSet(BaseModel):
    model_config = ConfigDict(frozen=True, strict=True, extra="forbid")

    labelled_by: Annotated[str, Field(min_length=1)]
    lines: Annotated[list[LabelledLine], Field(min_length=1)]


@dataclass(frozen=True)
class Ratio:
    right: int
    total: int

    @property
    def share(self) -> float | None:
        return self.right / self.total if self.total else None

    def __str__(self) -> str:
        share = "none to score" if self.share is None else f"{self.share:.1%}"
        return f"{self.right}/{self.total} ({share})"


@dataclass(frozen=True)
class Score:
    lines: int
    # Of the lines given a dish, those given the right one.
    precision: Ratio
    # Of the lines that have a dish, those given the right one.
    recall: Ratio
    # Of the lines for the owner, those sent to the owner and not guessed.
    asked: Ratio
    precision_by_method: dict[str, Ratio]
    wrong: tuple[tuple[LabelledLine, Mapping], ...]


def parse_labelled_set(document: object, dish_ids: Collection[int]) -> LabelledSet:
    """Check a labelled set.  ``dish_ids`` are the dishes a line can be mapped to."""
    try:
        labelled = LabelledSet.model_validate(document)
    except ValidationError as exc:
        error = exc.errors()[0]
        where = ".".join(str(part) for part in error["loc"]) or "top"
        raise NoshError(
            code="labelled_set_invalid", message=f"{where}: {error['msg']}", status_code=422
        ) from exc
    unknown = sorted(
        {
            line.expected
            for line in labelled.lines
            if isinstance(line.expected, int) and line.expected not in dish_ids
        }
    )
    if unknown:
        raise NoshError(
            code="labelled_set_unknown_dish",
            message=f"Not orderable dishes of this catalog: {', '.join(map(str, unknown[:20]))}",
            status_code=422,
        )
    return labelled


def score_mapping(catalog: Catalog, labelled: LabelledSet) -> Score:
    """Map every labelled line and compare."""
    results = [
        (line, catalog.map_line(line.name, line.description, line.cuisines))
        for line in labelled.lines
    ]
    mapped: Counter[str] = Counter()
    right: Counter[str] = Counter()
    for line, found in results:
        if found.method is not None:
            mapped[found.method] += 1
            right[found.method] += found.dish_id == line.expected
    for_owner = [found for line, found in results if line.expected == "ask_owner"]
    return Score(
        lines=len(results),
        precision=Ratio(right.total(), mapped.total()),
        recall=Ratio(right.total(), sum(isinstance(line.expected, int) for line, _ in results)),
        asked=Ratio(sum(f.outcome is Outcome.ASK_OWNER for f in for_owner), len(for_owner)),
        precision_by_method={
            method: Ratio(right[method], count) for method, count in sorted(mapped.items())
        },
        wrong=tuple(
            (line, found)
            for line, found in results
            if line.expected != (found.dish_id if found.dish_id is not None else found.outcome)
        ),
    )


def failures(
    score: Score, *, min_precision: float | None = None, min_recall: float | None = None
) -> list[str]:
    """Say which of the given marks are missed.  A mark with nothing to score is missed."""
    return [
        f"{name} {ratio} is below {mark:.1%}"
        for name, ratio, mark in (
            ("precision", score.precision, min_precision),
            ("recall", score.recall, min_recall),
        )
        if mark is not None and (ratio.share is None or ratio.share < mark)
    ]
