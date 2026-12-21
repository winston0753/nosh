"""Loading a catalog release into the database (D040, D053).

The caller owns the transaction, so a release loads completely or not at all.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from collections import defaultdict
from collections.abc import Collection
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Final

from sqlalchemy import delete, func, insert, literal, select, update
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import (
    BASE_LINK_FACTS,
    COLUMN_FACTS,
    FACT_FIELDS,
    MARK_GENERATED,
    UNORDERED_FACTS,
    CatalogRelease,
    Dish,
    DishAlias,
    DishFactMark,
    DishIngredient,
)
from app.catalog.records import (
    DishRecord,
    Problem,
    clean_aliases,
    find_cycle_members,
    name_key,
    parse_dishes,
    rules_version,
)
from app.catalog.service import lock_catalog, redirect_base_links
from app.core.errors import NoshError

_LISTED: Final = 50


@dataclass(frozen=True)
class CatalogFile:
    """A catalog file that passed every automatic check."""

    edition: int
    release: int
    rules_version: str
    sha256: str
    dishes: list[DishRecord]

    @property
    def number(self) -> str:
        return f"{self.edition}.{self.release}"


@dataclass
class LoadReport:
    already_loaded: bool = False
    dishes_added: int = 0
    dishes_changed: int = 0
    facts_changed: int = 0
    merged_left_alone: int = 0
    aliases_same_as_name: int = 0
    aliases_repeated: int = 0
    # (dish ID, fact) pairs where the file disagrees with a reviewed or
    # source-backed fact.  The stored fact was kept.
    protected_facts: list[tuple[int, str]] = field(default_factory=list)


def _listing(items: list[str]) -> str:
    more = f"\n... and {len(items) - _LISTED} more" if len(items) > _LISTED else ""
    return "\n".join(items[:_LISTED]) + more


def _error(code: str, message: str, items: list[str] | None = None) -> NoshError:
    text = f"{message}\n{_listing(items)}" if items else message
    return NoshError(code=code, message=text, status_code=409)


def _invalid(problems: list[Problem]) -> NoshError:
    return NoshError(
        code="catalog_invalid",
        message=f"The file failed {len(problems)} automatic check(s):\n"
        + _listing([str(problem) for problem in problems]),
        status_code=422,
    )


def read_json(content: bytes) -> dict[str, Any]:
    """Decode a catalog or batch file whose top level is an object."""
    try:
        document = json.loads(content)
    except ValueError as exc:
        raise _invalid([Problem("shape", "file", f"is not valid JSON: {exc}")]) from exc
    if not isinstance(document, dict):
        raise _invalid([Problem("shape", "file", "must be a JSON object with a 'dishes' list")])
    return document


def parse_release_number(text: str) -> tuple[int, int]:
    """Turn ``"1.0"`` into ``(1, 0)``."""
    edition, dot, release = text.partition(".")
    if not (dot and all(p.isascii() and p.isdigit() for p in (edition, release)) and int(edition)):
        raise NoshError(
            code="catalog_release_number_invalid",
            message=f"{text!r} is not an edition.release number such as 1.0",
            status_code=422,
        )
    return int(edition), int(release)


def parse_catalog_file(
    content: bytes, release_number: str, *, allow_sample: bool = False
) -> CatalogFile:
    """Check a whole catalog file.  Any problem refuses the file."""
    edition, release = parse_release_number(release_number)
    document = read_json(content)

    if "sample_of" in document and not allow_sample:
        raise _error(
            "catalog_is_sample",
            "This is a sample, not a full release. Loading it would take the release number. "
            "Allow it only for a disposable database.",
        )
    parsed = parse_dishes(document.get("dishes"))
    problems = list(parsed.problems)
    rules = rules_version(document.get("version"))
    if rules is None:
        problems.append(Problem("version", "file", "'version' does not name the rules version"))
    elif rules[0] != edition:
        problems.append(
            Problem("version", "file", f"edition {edition} does not match rules v{rules[0]}")
        )
    if problems or rules is None:
        raise _invalid(problems)
    return CatalogFile(
        edition=edition,
        release=release,
        rules_version=f"{rules[0]}.{rules[1]}",
        sha256=hashlib.sha256(content).hexdigest(),
        dishes=parsed.records,
    )


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------


@dataclass
class _Stored:
    """What the database holds before the load."""

    columns: dict[int, dict[str, Any]]
    aliases: dict[int, list[str]]
    ingredients: dict[int, list[tuple[str, str, int]]]
    protected: dict[int, set[str]]
    redirects: dict[int, int]


async def _read_stored(db: AsyncSession) -> _Stored:
    columns = {
        row.id: dict(row._mapping)
        for row in await db.execute(
            select(Dish.id, Dish.merged_into_id, *(getattr(Dish, name) for name in COLUMN_FACTS))
        )
    }
    aliases: dict[int, list[str]] = defaultdict(list)
    for alias in await db.execute(select(DishAlias.dish_id, DishAlias.alias)):
        aliases[alias.dish_id].append(alias.alias)
    ingredients: dict[int, list[tuple[str, str, int]]] = defaultdict(list)
    for item in await db.execute(
        select(
            DishIngredient.dish_id,
            DishIngredient.name,
            DishIngredient.role,
            DishIngredient.centrality,
        ).order_by(DishIngredient.dish_id, DishIngredient.position)
    ):
        ingredients[item.dish_id].append((item.name, item.role, item.centrality))
    protected: dict[int, set[str]] = defaultdict(set)
    for mark in await db.execute(
        select(DishFactMark.dish_id, DishFactMark.field).where(DishFactMark.mark != MARK_GENERATED)
    ):
        protected[mark.dish_id].add(mark.field)
    for fields in protected.values():
        if fields & set(BASE_LINK_FACTS):
            fields.update(BASE_LINK_FACTS)
    redirects = {
        dish_id: row["merged_into_id"]
        for dish_id, row in columns.items()
        if row["merged_into_id"] is not None
    }
    return _Stored(columns, aliases, ingredients, protected, redirects)


def _check_identity(
    dishes: dict[int, DishRecord], stored: _Stored, allowed_renames: Collection[int]
) -> None:
    """Dish IDs are permanent: a release may add dishes, never drop or reuse one.

    A new name for a known number may be a correction, or the number reused for
    another dish.  Only a person can tell, so each rename must be allowed by
    number.  A merged dish's name is not loaded, and a protected name is kept.
    """
    missing = [
        f"{dish_id} {row['name']}"
        for dish_id, row in sorted(stored.columns.items())
        if dish_id not in dishes and dish_id not in stored.redirects
    ]
    if missing:
        raise _error(
            "catalog_dish_missing", f"{len(missing)} loaded dish(es) are not in the file:", missing
        )
    renamed = {
        dish_id: f"{dish_id} {stored.columns[dish_id]['name']} -> {dish.name}"
        for dish_id, dish in sorted(dishes.items())
        if dish_id in stored.columns and stored.columns[dish_id]["name"] != dish.name
    }
    unneeded = sorted(set(allowed_renames) - renamed.keys())
    if unneeded:
        raise _error(
            "catalog_rename_unneeded",
            f"The file does not rename dish(es) {', '.join(map(str, unneeded))}",
        )
    refused = [
        line
        for dish_id, line in renamed.items()
        if dish_id not in allowed_renames
        and dish_id not in stored.redirects
        and "name" not in stored.protected.get(dish_id, ())
    ]
    if refused:
        raise _error(
            "catalog_dish_renamed",
            f"{len(refused)} dish number(s) have a different name in the file. "
            "If each is still the same dish, allow it with --rename <number>:",
            refused,
        )
    merged_names = {
        name_key(stored.columns[dish_id]["name"]): dish_id for dish_id in stored.redirects
    }
    reused = [
        f"{dish.name}: new number {dish_id}, already dish {merged_names[name_key(dish.name)]}"
        for dish_id, dish in sorted(dishes.items())
        if dish_id not in stored.columns and name_key(dish.name) in merged_names
    ]
    if reused:
        raise _error(
            "catalog_dish_readded", f"{len(reused)} merged dish(es) return as new ones:", reused
        )


def _facts(dish: DishRecord, base_dish_id: int | None, aliases: list[str]) -> dict[str, Any]:
    """The value of every fact in ``FACT_FIELDS``, as stored."""
    facts = {
        name: getattr(dish, name)
        for name in COLUMN_FACTS
        if name not in ("base_dish_id", "adaptations")
    }
    facts["base_dish_id"] = base_dish_id
    # Empty when a merge took the base link away (see ``redirect_base_links``).
    facts["adaptations"] = dish.adaptations if base_dish_id is not None else []
    facts["aliases"] = aliases
    facts["ingredients"] = [(i.name, i.role, i.centrality) for i in dish.ingredients]
    return facts


def _same(name: str, stored: Any, wanted: Any) -> bool:
    if name in UNORDERED_FACTS:
        return set(stored) == set(wanted)
    return bool(stored == wanted)


async def load_release(
    db: AsyncSession, catalog: CatalogFile, *, allowed_renames: Collection[int] = ()
) -> LoadReport:
    """Add a release: new dishes, and new values for facts still marked generated.

    ``allowed_renames`` are the dish numbers whose name the file may change.
    Loading the same file under the same number again does nothing.
    """
    await lock_catalog(db)
    report = LoadReport()

    releases = (
        await db.execute(
            select(CatalogRelease.edition, CatalogRelease.release, CatalogRelease.source_sha256)
        )
    ).all()
    number = (catalog.edition, catalog.release)
    for row in releases:
        if (row.edition, row.release) == number:
            if row.source_sha256 == catalog.sha256:
                report.already_loaded = True
                return report
            raise _error(
                "catalog_release_conflict",
                f"Catalog {catalog.number} is already loaded with different contents",
            )
    newest = max(((row.edition, row.release) for row in releases), default=None)
    if newest is not None and number < newest:
        raise _error(
            "catalog_release_out_of_order",
            f"Catalog {catalog.number} is older than the loaded {newest[0]}.{newest[1]}",
        )

    stored = await _read_stored(db)
    dishes = {dish.id: dish for dish in catalog.dishes if dish.id is not None}
    _check_identity(dishes, stored, allowed_renames)
    report.merged_left_alone = sum(dish_id in stored.redirects for dish_id in dishes)
    wanted = _wanted_facts(dishes, stored, report)

    release = CatalogRelease(
        id=uuid.uuid4(),
        edition=catalog.edition,
        release=catalog.release,
        rules_version=catalog.rules_version,
        source_sha256=catalog.sha256,
        dish_count=len(dishes),
    )
    db.add(release)
    await db.flush()

    new = {dish_id: facts for dish_id, facts in wanted.items() if dish_id not in stored.columns}
    await _free_changed_names(db, wanted, stored)
    await _insert_dishes(db, new, release.id)
    report.dishes_added = len(new)
    await _update_dishes(db, wanted, stored, report)
    await db.execute(
        update(Dish).where(Dish.merged_into_id.is_(None)).values(last_release_id=release.id)
    )
    return report


def _wanted_facts(
    dishes: dict[int, DishRecord], stored: _Stored, report: LoadReport
) -> dict[int, dict[str, Any]]:
    """Work out the facts every unmerged dish should have after the load."""
    ids = {dish.name: dish_id for dish_id, dish in dishes.items()}
    file_links = {
        dish_id: ids[dish.base_dish] if dish.base_dish is not None else None
        for dish_id, dish in dishes.items()
    }
    stored_links = {dish_id: row["base_dish_id"] for dish_id, row in stored.columns.items()}
    kept_links = {
        dish_id: stored_links[dish_id]
        for dish_id, fields in stored.protected.items()
        if "base_dish_id" in fields and dish_id not in stored.redirects
    }
    # What the file alone says, to compare protected links with, and what holds
    # once the protected links are in place.
    from_file = redirect_base_links(file_links, stored.redirects, stored=stored_links)
    links = redirect_base_links(
        {**file_links, **kept_links},
        stored.redirects,
        stored=stored_links,
        protected=kept_links.keys(),
    )
    # A merge copied these names to its target; the file does not know that.
    inherited: dict[int, set[str]] = defaultdict(set)
    for old_id, target in stored.redirects.items():
        names = [stored.columns[old_id]["name"], *stored.aliases.get(old_id, [])]
        inherited[target].update(name_key(name) for name in names)

    wanted: dict[int, dict[str, Any]] = {}
    for dish_id, base_id in links.items():
        dish = dishes[dish_id]
        protected = stored.protected.get(dish_id, set())
        final_name = stored.columns[dish_id]["name"] if "name" in protected else dish.name
        cleaned = clean_aliases(final_name, dish.aliases)
        report.aliases_same_as_name += cleaned.same_as_name
        report.aliases_repeated += cleaned.repeated
        from_merges = [
            alias
            for alias in stored.aliases.get(dish_id, [])
            if name_key(alias) in inherited.get(dish_id, ())
        ]
        aliases = clean_aliases(final_name, [*cleaned.kept, *from_merges]).kept
        facts = _facts(dish, from_file[dish_id] if dish_id in kept_links else base_id, aliases)
        for name in sorted(protected):
            kept = _stored_fact(stored, dish_id, name)
            if not _same(name, kept, facts[name]):
                report.protected_facts.append((dish_id, name))
                facts[name] = kept
        wanted[dish_id] = facts

    # The file alone has no repeated names, but a kept name can repeat one.
    by_name: dict[str, list[int]] = defaultdict(list)
    for dish_id, facts in wanted.items():
        by_name[name_key(facts["name"])].append(dish_id)
    repeated = [
        ", ".join(f"{dish_id} {wanted[dish_id]['name']}" for dish_id in sorted(same))
        for same in by_name.values()
        if len(same) > 1
    ]
    if repeated:
        raise _error(
            "catalog_name_conflict",
            "A reviewed name and the file together give two dishes the same name:",
            repeated,
        )
    # The file alone has no loops, but a kept base link can close one.
    loops = find_cycle_members({d: facts["base_dish_id"] for d, facts in wanted.items()})
    if loops:
        raise _error(
            "catalog_base_cycle",
            "A reviewed base-dish link and the file together make a loop:",
            [f"{dish_id} {dishes[dish_id].name}" for dish_id in sorted(loops)],
        )
    return wanted


def _stored_fact(stored: _Stored, dish_id: int, name: str) -> Any:
    if name == "aliases":
        return stored.aliases.get(dish_id, [])
    if name == "ingredients":
        return stored.ingredients.get(dish_id, [])
    return stored.columns[dish_id][name]


def _bases_first(dishes: dict[int, dict[str, Any]]) -> list[int]:
    """Order new dishes so each one's base dish is inserted no later than it is."""
    ordered: dict[int, None] = {}
    for start in dishes:
        chain: list[int] = []
        node: int | None = start
        while node is not None and node in dishes and node not in ordered:
            chain.append(node)
            node = dishes[node]["base_dish_id"]
        ordered.update(dict.fromkeys(reversed(chain)))
    return list(ordered)


async def _free_changed_names(
    db: AsyncSession, wanted: dict[int, dict[str, Any]], stored: _Stored
) -> None:
    """Give renamed dishes a placeholder name until their new one is written.

    Names are unique at every step, and a new or renamed dish may take a name
    that another dish gives up in the same release.
    """
    renamed = [
        dish_id
        for dish_id, facts in wanted.items()
        if dish_id in stored.columns and stored.columns[dish_id]["name"] != facts["name"]
    ]
    if renamed:
        await db.execute(
            update(Dish),
            [{"id": dish_id, "name": f"\x01 renaming {dish_id}"} for dish_id in renamed],
        )


async def _insert_dishes(
    db: AsyncSession, new: dict[int, dict[str, Any]], release_id: uuid.UUID
) -> None:
    if not new:
        return
    await db.execute(
        insert(Dish),
        [
            {
                "id": dish_id,
                "first_release_id": release_id,
                "last_release_id": release_id,
                **{name: new[dish_id][name] for name in COLUMN_FACTS},
            }
            for dish_id in _bases_first(new)
        ],
    )
    await _insert_aliases(db, new)
    await _insert_ingredients(db, new)
    await db.execute(
        insert(DishFactMark).from_select(
            ["dish_id", "field", "mark"],
            select(
                Dish.id,
                func.unnest(array([literal(name) for name in FACT_FIELDS])),
                literal(MARK_GENERATED),
            ).where(Dish.first_release_id == release_id),
        )
    )


async def _insert_aliases(db: AsyncSession, dishes: dict[int, dict[str, Any]]) -> None:
    rows = [
        {"dish_id": dish_id, "alias": alias}
        for dish_id, facts in dishes.items()
        for alias in facts["aliases"]
    ]
    if rows:
        await db.execute(insert(DishAlias), rows)


async def _insert_ingredients(db: AsyncSession, dishes: dict[int, dict[str, Any]]) -> None:
    rows = [
        {
            "dish_id": dish_id,
            "name": name,
            "role": role,
            "centrality": centrality,
            "position": position,
        }
        for dish_id, facts in dishes.items()
        for position, (name, role, centrality) in enumerate(facts["ingredients"], start=1)
    ]
    if rows:
        await db.execute(insert(DishIngredient), rows)


async def _update_dishes(
    db: AsyncSession, wanted: dict[int, dict[str, Any]], stored: _Stored, report: LoadReport
) -> None:
    now = datetime.now(UTC)
    changed: dict[int, list[str]] = {}
    for dish_id, facts in wanted.items():
        if dish_id in stored.columns:
            names = [
                name
                for name in FACT_FIELDS
                if not _same(name, _stored_fact(stored, dish_id, name), facts[name])
            ]
            if names:
                changed[dish_id] = names
    if not changed:
        return
    report.dishes_changed = len(changed)
    report.facts_changed = sum(len(names) for names in changed.values())

    await db.execute(
        update(Dish),
        [
            {
                "id": d,
                "updated_at": now,
                **{name: wanted[d][name] for name in names if name in COLUMN_FACTS},
            }
            for d, names in changed.items()
        ],
    )
    new_aliases = {d: wanted[d] for d, names in changed.items() if "aliases" in names}
    if new_aliases:
        await db.execute(delete(DishAlias).where(DishAlias.dish_id.in_(new_aliases)))
        await _insert_aliases(db, new_aliases)
    new_ingredients = {d: wanted[d] for d, names in changed.items() if "ingredients" in names}
    if new_ingredients:
        await db.execute(delete(DishIngredient).where(DishIngredient.dish_id.in_(new_ingredients)))
        await _insert_ingredients(db, new_ingredients)
    # The mark stays generated, but it is now about a new value.
    await db.execute(
        update(DishFactMark),
        [
            {"dish_id": d, "field": name, "marked_at": now}
            for d, names in changed.items()
            for name in names
        ],
    )
