"""Storing the hand-gathered facts about pilot restaurants (D064).

The caller owns the transaction and commits once.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import delete, func, insert, select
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


async def replace_place_facts(db: AsyncSession, stores: Sequence[StoreFacts]) -> None:
    """Replace everything known about the stores given.  Others stay as they are.

    An empty ``recommended`` keeps the owner's earlier answer.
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
    for facts in stores:
        place_id = place_ids[facts.store]
        row = pg_insert(PilotPlace).values(
            place_id=place_id,
            area=facts.area,
            recommended=facts.recommended,
            decided_at=None if facts.recommended is None else func.now(),
        )
        changes = {"area": row.excluded.area}
        if facts.recommended is not None:
            changes |= {
                "recommended": row.excluded.recommended,
                "decided_at": row.excluded.decided_at,
            }
        await db.execute(row.on_conflict_do_update(index_elements=["place_id"], set_=changes))
        if facts.hours:
            await db.execute(
                insert(PlaceHours), [{"place_id": place_id, **vars(span)} for span in facts.hours]
            )
        if facts.exclusions:
            await db.execute(
                insert(PlaceDishExclusion),
                [
                    {"place_id": place_id, "dish_id": dish_id, "meal_type": meal_type}
                    for dish_id, meal_type in facts.exclusions
                ],
            )


def _refuse_unknown(code: str, what: str, unknown: set[str]) -> None:
    if unknown:
        raise NoshError(
            code=code,
            message=f"{len(unknown)} unknown {what} key(s): {', '.join(sorted(unknown)[:20])}",
            status_code=404,
        )
