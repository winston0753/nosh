"""Storing the hand-gathered facts about pilot restaurants (D064).

The caller owns the transaction and commits once.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from sqlalchemy import delete, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import Dish
from app.core.errors import NoshError
from app.menus.service import PULLED_AS, lock_menus
from app.places.models import PilotPlace, Place, PlaceDishExclusion, PlaceHours


@dataclass(frozen=True)
class Hours:
    weekday: int  # 0=Mon..6=Sun
    open_minute: int
    close_minute: int
    source_url: str
    checked_on: date


@dataclass
class StoreFacts:
    """One restaurant, named by the ``<area>/<slug>`` key its menu was loaded under."""

    store: str
    area: str
    recommended: bool | None
    hours: list[Hours] = field(default_factory=list)
    exclusions: list[tuple[int, str]] = field(default_factory=list)  # (dish, meal type)
    exact_point: bool | None = None
    is_chain: bool | None = None


async def replace_place_facts(db: AsyncSession, stores: Sequence[StoreFacts]) -> None:
    """Replace everything known about the stores given.  Others stay as they are.

    ``recommended``, ``exact_point`` and ``is_chain`` keep the earlier answer when None.
    """
    # The same lock as a purge, which deletes places.
    await lock_menus(db)
    pulled_as = Place.metadata_[PULLED_AS].astext
    keys = [facts.store for facts in stores]
    place_ids: dict[str, uuid.UUID] = {
        store: place_id
        for store, place_id in await db.execute(
            select(pulled_as, Place.id).where(pulled_as.in_(keys))
        )
    }
    _refuse_unknown("place_facts_store_unknown", "restaurant", set(keys) - place_ids.keys())
    dish_ids = {dish_id for facts in stores for dish_id, _ in facts.exclusions}
    known = set(await db.scalars(select(Dish.id).where(Dish.id.in_(dish_ids))))
    _refuse_unknown("place_facts_dish_unknown", "dish", {str(d) for d in dish_ids - known})

    for table in (PlaceHours, PlaceDishExclusion):
        await db.execute(delete(table).where(table.place_id.in_(place_ids.values())))
    # A few statements with many rows each: one per restaurant takes minutes far from
    # the database.  Rows that leave the same answers out share a statement.
    pilots: dict[frozenset[str], list[dict[str, object]]] = defaultdict(list)
    now = datetime.now(UTC)
    for facts in stores:
        row: dict[str, object] = {"place_id": place_ids[facts.store], "area": facts.area}
        if facts.recommended is not None:
            row |= {"recommended": facts.recommended, "decided_at": now}
        if facts.exact_point is not None:
            row["exact_point"] = facts.exact_point
        if facts.is_chain is not None:
            row["is_chain"] = facts.is_chain
        pilots[frozenset(row)].append(row)
    for columns, rows in pilots.items():
        upsert = pg_insert(PilotPlace)
        await db.execute(
            upsert.on_conflict_do_update(
                index_elements=["place_id"],
                set_={name: upsert.excluded[name] for name in columns - {"place_id"}},
            ),
            rows,
        )
    hours = [
        {"place_id": place_ids[facts.store], **vars(span)}
        for facts in stores
        for span in facts.hours
    ]
    if hours:
        await db.execute(insert(PlaceHours), hours)
    exclusions = [
        {"place_id": place_ids[facts.store], "dish_id": dish_id, "meal_type": meal_type}
        for facts in stores
        for dish_id, meal_type in facts.exclusions
    ]
    if exclusions:
        await db.execute(insert(PlaceDishExclusion), exclusions)


def _refuse_unknown(code: str, what: str, unknown: set[str]) -> None:
    if unknown:
        raise NoshError(
            code=code,
            message=f"{len(unknown)} unknown {what} key(s): {', '.join(sorted(unknown)[:20])}",
            status_code=404,
        )
