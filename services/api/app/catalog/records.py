"""Reading and checking catalog files.  Pure: no database, no file access.

A catalog file is ``{"version": "rules v1.1 ...", "dishes": [record, ...]}``.
``DishRecord`` maps the file's short keys to the names used in the database.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Annotated, Any, TypeVar

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationError,
    model_validator,
)

from app.catalog import vocab

MAX_DISH_ID = 2**31 - 1

_K = TypeVar("_K")


def name_key(name: str) -> str:
    """The form in which two names are the same name.  Use it for every comparison.

    It must treat names as equal wherever the database's ``lower()`` indexes do,
    or a file could pass the checks and then fail on insert.  Case folding covers
    ``lower()`` except for the Turkish dotted capital: PostgreSQL turns it into a
    plain "i", or into "i" and a combining dot, depending on the locale provider.
    """
    return name.casefold().replace("i\u0307", "i")


@dataclass(frozen=True)
class Problem:
    """One failed automatic check."""

    code: str
    dish: str
    message: str

    def __str__(self) -> str:
        return f"[{self.code}] {self.dish}: {self.message}"


# ---------------------------------------------------------------------------
# Field types
# ---------------------------------------------------------------------------


def _text(value: str) -> str:
    if not value or value != value.strip():
        raise ValueError("must not be blank or have spaces at the ends")
    # PostgreSQL can store neither of these.
    if "\0" in value or any("\ud800" <= character <= "\udfff" for character in value):
        raise ValueError("must not contain a NUL character or half of a surrogate pair")
    return value


def _none_if_empty(value: object) -> object:
    return None if value == "" else value


def _one_of(allowed: frozenset[str]) -> AfterValidator:
    def check(value: str) -> str:
        if value not in allowed:
            raise ValueError(f"{value!r} is not in the vocabulary")
        return value

    return AfterValidator(check)


def _distinct(values: list[str]) -> list[str]:
    if len(set(values)) != len(values):
        raise ValueError("lists a value twice")
    return values


def _none_stands_alone(values: list[str]) -> list[str]:
    if vocab.NONE in values and len(values) > 1:
        raise ValueError("'none' cannot be combined with other values")
    return values


Text = Annotated[str, AfterValidator(_text)]
Name = Annotated[Text, Field(max_length=255)]
Country = Annotated[str, _one_of(vocab.COUNTRIES)]


class Ingredient(BaseModel):
    """``[name, role, centrality]`` in the file."""

    model_config = ConfigDict(frozen=True, strict=True, extra="forbid")

    name: Annotated[Text, Field(max_length=100)]
    role: Annotated[str, _one_of(vocab.INGREDIENT_ROLES)]
    centrality: Annotated[int, Field(ge=1, le=3)]

    @model_validator(mode="before")
    @classmethod
    def _from_triple(cls, value: object) -> object:
        if not isinstance(value, list) or len(value) != 3:
            raise ValueError("an ingredient must be [name, role, centrality]")
        return dict(zip(("name", "role", "centrality"), value, strict=True))


class DishRecord(BaseModel):
    """One dish as the catalog file describes it."""

    model_config = ConfigDict(frozen=True, strict=True, extra="forbid")

    id: Annotated[int, Field(gt=0, le=MAX_DISH_ID)] | None = Field(default=None, alias="n")
    name: Name
    aliases: list[Name]
    home_country: Country = Field(alias="primary")
    secondary_country: Annotated[Country | None, BeforeValidator(_none_if_empty)] = Field(
        alias="secondary"
    )
    cuisine_tags: Annotated[list[Name], AfterValidator(_distinct)] = Field(alias="tags")
    base_dish: Annotated[Name | None, BeforeValidator(_none_if_empty)] = Field(alias="parent")
    adaptations: Annotated[
        list[Annotated[str, _one_of(vocab.ADAPTATIONS)]], AfterValidator(_distinct)
    ] = Field(alias="adapt")
    orderable: bool
    format: Annotated[str, _one_of(vocab.FORMATS)]
    role: Annotated[str, _one_of(vocab.ROLES)]
    proteins: Annotated[
        list[Annotated[str, _one_of(vocab.PROTEINS)]],
        Field(min_length=1),
        AfterValidator(_distinct),
        AfterValidator(_none_stands_alone),
    ] = Field(alias="protein")
    starch: Annotated[str, _one_of(vocab.STARCHES)]
    methods: Annotated[
        list[Annotated[str, _one_of(vocab.METHODS)]],
        Field(min_length=1),
        AfterValidator(_distinct),
    ] = Field(alias="method")
    spice: Annotated[int, Field(ge=0, le=3)]
    heaviness: Annotated[int, Field(ge=1, le=3)] = Field(alias="heavy")
    temperature: Annotated[str, _one_of(vocab.TEMPERATURES)] = Field(alias="temp")
    flavours: Annotated[
        list[Annotated[str, _one_of(vocab.FLAVOURS)]],
        Field(max_length=3),
        AfterValidator(_distinct),
    ] = Field(alias="flavour")
    textures: Annotated[
        list[Annotated[str, _one_of(vocab.TEXTURES)]],
        Field(min_length=1, max_length=2),
        AfterValidator(_distinct),
    ] = Field(alias="texture")
    typically_contains: Annotated[
        list[Annotated[str, _one_of(vocab.CONTAINS)]], AfterValidator(_distinct)
    ] = Field(alias="contains")
    us_familiarity: Annotated[int, Field(ge=1, le=4)] = Field(alias="fam")
    meal_fit: Annotated[str, _one_of(vocab.MEAL_FITS)] = Field(alias="meal")
    ingredients: Annotated[list[Ingredient], Field(min_length=1, max_length=12)] = Field(
        alias="ing"
    )
    description: Text = Field(alias="desc")
    note: Annotated[Text | None, BeforeValidator(_none_if_empty)]

    @model_validator(mode="after")
    def _cross_field_rules(self) -> DishRecord:
        names = [name_key(i.name) for i in self.ingredients]
        if len(set(names)) != len(names):
            raise ValueError("lists an ingredient twice")
        if self.adaptations and self.base_dish is None:
            raise ValueError("has adaptations but no parent")
        return self


# ---------------------------------------------------------------------------
# Whole-file checks
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ParsedDishes:
    """Records that passed the field checks, and every problem found."""

    records: list[DishRecord] = field(default_factory=list)
    problems: list[Problem] = field(default_factory=list)


def _label(raw: object, position: int) -> str:
    if isinstance(raw, dict) and isinstance(raw.get("name"), str):
        return f"{raw['name']!r} (n={raw.get('n')})"
    return f"record {position}"


def parse_dishes(
    raw_dishes: object, *, require_ids: bool = True, known_names: Iterable[str] = ()
) -> ParsedDishes:
    """Run every automatic check and report all problems, not only the first.

    ``known_names`` are dishes outside this list that a parent may name; a batch
    of new dishes uses it to link to the existing catalog.
    """
    if not isinstance(raw_dishes, list) or not raw_dishes:
        return ParsedDishes(problems=[Problem("shape", "file", "'dishes' must be a filled list")])

    parsed = ParsedDishes()
    for position, raw in enumerate(raw_dishes, start=1):
        label = _label(raw, position)
        try:
            record = DishRecord.model_validate(raw)
        except ValidationError as exc:
            for error in exc.errors():
                where = ".".join(str(part) for part in error["loc"]) or "record"
                parsed.problems.append(Problem("field", label, f"{where}: {error['msg']}"))
            continue
        if require_ids and record.id is None:
            parsed.problems.append(Problem("id", label, "has no number"))
            continue
        parsed.records.append(record)

    parsed.problems.extend(_identity_problems(raw_dishes, parsed.records, known_names))
    return parsed


def _identity_problems(
    raw_dishes: list[Any], records: list[DishRecord], known_names: Iterable[str]
) -> list[Problem]:
    problems: list[Problem] = []

    by_name: dict[str, int] = defaultdict(int)
    by_id: dict[int, list[str]] = defaultdict(list)
    for record in records:
        by_name[name_key(record.name)] += 1
        if by_name[name_key(record.name)] == 2:
            problems.append(Problem("duplicate_name", record.name, "is used by more than one dish"))
        if record.id is not None:
            by_id[record.id].append(record.name)
    problems.extend(
        Problem("duplicate_id", names[0], f"number {number} is also used by {names[1:]}")
        for number, names in by_id.items()
        if len(names) > 1
    )

    # A parent whose own record is broken is already reported; do not report it
    # a second time as missing.
    present = {
        r["name"] for r in raw_dishes if isinstance(r, dict) and isinstance(r.get("name"), str)
    }
    present.update(known_names)
    parents = {r.name: r.base_dish for r in records}
    problems.extend(
        Problem("unknown_parent", name, f"parent {parent!r} does not exist")
        for name, parent in parents.items()
        if parent is not None and parent not in present
    )
    problems.extend(
        Problem("parent_cycle", name, "is its own ancestor") for name in find_cycle_members(parents)
    )
    return problems


def find_cycle_members(parents: Mapping[_K, _K | None]) -> list[_K]:
    """Return the keys that can be reached from themselves by following parents."""
    members: list[_K] = []
    done: set[_K] = set()
    for start in parents:
        path: dict[_K, int] = {}
        node: _K | None = start
        while node is not None and node not in done and node not in path:
            path[node] = len(path)
            node = parents.get(node)
        if node is not None and node in path:
            members.extend(k for k, position in path.items() if position >= path[node])
        done.update(path)
    return members


# ---------------------------------------------------------------------------
# Small rules shared by the loader and the evaluation
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class CleanAliases:
    kept: list[str]
    same_as_name: int
    repeated: int


def clean_aliases(name: str, aliases: Iterable[str]) -> CleanAliases:
    """Drop aliases that only repeat the dish's name or an earlier alias, ignoring case."""
    kept: list[str] = []
    seen: set[str] = set()
    same_as_name = repeated = 0
    for alias in aliases:
        key = name_key(alias)
        if key == name_key(name):
            same_as_name += 1
        elif key in seen:
            repeated += 1
        else:
            seen.add(key)
            kept.append(alias)
    return CleanAliases(kept, same_as_name, repeated)


_RULES_VERSION = re.compile(r"\brules v(\d+)\.(\d+)\b")


def rules_version(version: object) -> tuple[int, int] | None:
    """Read ``(1, 1)`` from a file's version text, such as ``rules v1.1 · runs 1 to 4``."""
    match = _RULES_VERSION.search(version) if isinstance(version, str) else None
    return (int(match[1]), int(match[2])) if match else None
