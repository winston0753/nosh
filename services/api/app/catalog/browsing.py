"""Finding dishes: to pin during onboarding (D063), or by the name a user typed."""

from __future__ import annotations

import unicodedata
from collections import Counter

from sqlalchemy import ColumnElement, func, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import Dish, DishAlias
from app.catalog.regions import REGIONS

# On the catalog's scale of 1 to 4.
_WELL_KNOWN = 2


async def list_well_known_dishes(db: AsyncSession, limit: int) -> list[Dish]:
    """Well-known mains, taking one from each culinary region in turn."""
    rows = await db.execute(
        select(Dish.id, Dish.home_country, Dish.us_familiarity)
        .where(
            Dish.merged_into_id.is_(None),
            Dish.orderable,
            Dish.role == "main",
            Dish.us_familiarity <= _WELL_KNOWN,
        )
        .order_by(Dish.us_familiarity, Dish.id)
    )
    turns: Counter[str] = Counter()
    order: list[tuple[int, int, int]] = []
    for dish_id, country, familiarity in rows:
        region = REGIONS[country]
        order.append((turns[region], familiarity, dish_id))
        turns[region] += 1
    return await _in_order(db, [dish_id for _, _, dish_id in sorted(order)[:limit]])


async def search_dishes(db: AsyncSession, query: str, limit: int) -> list[Dish]:
    """Match names and aliases without case or accents, those that start with it first."""
    wanted = _fold(query).strip()
    if not wanted:  # Only accents, which every name would match.
        return []
    names = union_all(
        select(Dish.id.label("dish_id"), Dish.name.label("name")),
        select(DishAlias.dish_id, DishAlias.alias),
    ).subquery()
    # Not LIKE, so a "%" is only a "%".
    at = func.strpos(_folded(names.c.name), wanted)
    matches = (
        select(names.c.dish_id, func.min(at).label("at"))
        .where(at > 0)
        .group_by(names.c.dish_id)
        .subquery()
    )
    found = await db.scalars(
        select(Dish)
        .join(matches, matches.c.dish_id == Dish.id)
        .where(Dish.merged_into_id.is_(None))
        .order_by(matches.c.at > 1, Dish.us_familiarity, Dish.id)
        .limit(limit)
    )
    return list(found)


async def find_dish_named(db: AsyncSession, name: str) -> int | None:
    """The one current dish with this name, or else with this alias, ignoring case."""
    wanted = func.lower(name)
    for query in (
        select(Dish.id).where(func.lower(Dish.name) == wanted),
        select(Dish.id).join(DishAlias).where(func.lower(DishAlias.alias) == wanted).distinct(),
    ):
        found = (await db.scalars(query.where(Dish.merged_into_id.is_(None)).limit(2))).all()
        if found:
            return found[0] if len(found) == 1 else None
    return None


def _fold(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not "\u0300" <= c <= "\u036f")


def _folded(column: ColumnElement[str]) -> ColumnElement[str]:
    """``_fold`` in PostgreSQL."""
    decomposed = func.pg_catalog.normalize(func.lower(column), "NFKD")
    return func.regexp_replace(decomposed, "[\u0300-\u036f]", "", "g")


async def _in_order(db: AsyncSession, dish_ids: list[int]) -> list[Dish]:
    dishes = {dish.id: dish for dish in await db.scalars(select(Dish).where(Dish.id.in_(dish_ids)))}
    return [dishes[dish_id] for dish_id in dish_ids]
