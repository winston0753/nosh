"""Storing a pull's menus, and removing one source's content (D034).

The caller owns the transaction and commits once, so each change happens
completely or not at all.  With ``apply=False`` nothing is left written.
"""

from __future__ import annotations

import uuid
from collections import Counter, defaultdict
from collections.abc import Collection
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Final

from geoalchemy2 import Geometry
from sqlalchemy import (
    ColumnElement,
    String,
    Text,
    cast,
    delete,
    exists,
    func,
    insert,
    or_,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import Dish
from app.core.errors import NoshError
from app.menus.models import MenuItem
from app.menus.pull import Pull, PulledStore
from app.offerings.models import DishOffering, MenuQuestion, OfferingEvidence
from app.places.models import (
    PilotPlace,
    Place,
    PlaceCuisine,
    PlaceDishExclusion,
    PlaceHours,
    PlaceSource,
    UserPlaceState,
)
from app.suggestions.models import Proposal
from app.visits.models import Visit

MEALME: Final = "mealme"
# Sources a purge may remove.  The fixture places are not provider content.
PURGEABLE_SOURCES: Final = (MEALME,)
# policy_v0 suggests only 'active' places.  A registered branch is not one: it
# has no published offering.
UNPUBLISHED: Final = "unpublished"
# These refer to a place too, but they come from its menus and go with them.
DERIVED_FROM_MENUS: Final = (DishOffering.place_id, MenuQuestion.place_id)
# Our own facts about a pilot restaurant.  They go with the place and do not keep
# it, because a kept place also keeps the name and address the source gave.
PILOT_FACTS: Final = (PilotPlace.place_id, PlaceHours.place_id, PlaceDishExclusion.place_id)
# Everything else besides place_sources that can refer to a place, and so keeps it.
PLACE_REFERENCES: Final = (
    Proposal.place_id,
    Visit.place_id,
    UserPlaceState.place_id,
    PlaceCuisine.place_id,
)
# Arbitrary fixed number: "menu" in ASCII.
_MENU_LOCK: Final = 0x6D656E75
_ITEM_COLUMNS: Final = (
    "provider_item_id",
    "section",
    "name",
    "description",
    "price_cents",
    "source_url",
    # Ours, not the provider's:
    "dish_id",
    "match_tier",
)
_PROVIDER_COLUMNS: Final = _ITEM_COLUMNS.index("dish_id")
# Keys in a place's metadata.  PULLED_AS is our <area>/<slug>.  PURGED_SOURCE
# marks a place that outlived a purge: its facts came from that source, although
# no place_sources row says so any more.
PULLED_AS: Final = "pulled_as"
PURGED_SOURCE: Final = "facts_from_purged_source"


@dataclass
class LoadReport:
    """Stores by what happened to them (or, in a dry run, would happen)."""

    added: list[str] = field(default_factory=list)
    replaced: list[str] = field(default_factory=list)
    unchanged: list[str] = field(default_factory=list)
    older_than_stored: list[str] = field(default_factory=list)
    # Retrieved on the stored menu's day with other content.  Pulls carry a date
    # and no time, so which one is newer is not known.
    same_day: list[str] = field(default_factory=list)
    # The MealMe id is already stored for another restaurant of ours.
    id_taken: list[str] = field(default_factory=list)
    # (store, what the database said)
    refused: list[tuple[str, str]] = field(default_factory=list)
    # Also in ``replaced``: (store, its old MealMe id, its new one)
    id_changed: list[tuple[str, str, str]] = field(default_factory=list)
    # Also in ``added``: the place was kept by an earlier purge.
    reattached: list[str] = field(default_factory=list)
    # (store, why).  Stored earlier, in an area of this pull that no longer has
    # a menu to load for it.  The stored menu stays.
    left_stored: list[tuple[str, str]] = field(default_factory=list)
    items_written: int = 0
    items_removed: int = 0


@dataclass(frozen=True)
class PurgeReport:
    menu_items: int
    place_sources: int
    places: int
    places_kept_other_source: int
    # These keep the name, address and coordinates that the source gave.
    places_kept_referenced: int
    # The kept places that an earlier purge had already kept.
    kept_before: tuple[str, ...]
    # Built only from the removed content, reviews and published ones included.
    offerings: int
    menu_questions: int


async def lock_menus(db: AsyncSession) -> None:
    """Allow one load, purge, mapping or review at a time, until this transaction ends."""
    await db.execute(select(func.pg_advisory_xact_lock(_MENU_LOCK)))


async def check_dishes_loaded(db: AsyncSession, dish_ids: Collection[int]) -> None:
    missing = sorted(set(dish_ids) - set(await db.scalars(select(Dish.id))))
    if missing:
        listed = ", ".join(map(str, missing[:20])) + (", ..." if len(missing) > 20 else "")
        raise NoshError(
            code="menu_dishes_not_in_catalog",
            message=f"{len(missing)} matched dish(es) are not in the loaded catalog: {listed}. "
            "Load the catalog release the matches were made with, or load --without-matches.",
            status_code=409,
        )


def _refusal(exc: DBAPIError) -> str | None:
    """Say why the database refused a value; None if something else went wrong."""
    state = getattr(exc.orig, "sqlstate", None) or ""
    if state[:2] not in ("22", "23"):  # data exception, constraint violation
        return None
    return str(getattr(exc.orig, "__cause__", None) or exc.orig).splitlines()[0]


async def load_menus(
    db: AsyncSession,
    pull: Pull,
    *,
    expires_after: timedelta | None,
    apply: bool,
    replace_same_day: bool = False,
) -> LoadReport:
    """Store each menu, replacing what an older pull stored for the same store.

    With ``expires_after=None`` the menus have no time limit (D076).
    A dry run does the same writes and takes them back, so it also finds what
    the database would refuse.
    """
    await lock_menus(db)
    async with db.begin_nested() as changes:
        report = await _load(db, pull, expires_after, replace_same_day)
        if not apply:
            await changes.rollback()
    return report


async def _load(
    db: AsyncSession, pull: Pull, expires_after: timedelta | None, replace_same_day: bool
) -> LoadReport:
    report = LoadReport()
    point = cast(Place.location, Geometry)
    pulled_as = Place.metadata_[PULLED_AS].astext
    rows = (
        await db.execute(
            select(
                PlaceSource.id,
                PlaceSource.place_id,
                PlaceSource.provider_place_id,
                PlaceSource.last_seen_at,
                Place.canonical_name,
                Place.address,
                pulled_as.label("pulled_as"),
                func.ST_X(point).label("longitude"),
                func.ST_Y(point).label("latitude"),
            )
            .join(Place, Place.id == PlaceSource.place_id)
            .where(PlaceSource.provider == MEALME)
        )
    ).all()
    by_id = {row.provider_place_id: row for row in rows}
    by_key = {row.pulled_as: row for row in rows}
    # Places an earlier purge had to keep.  They have no MealMe source now.
    kept: dict[str, uuid.UUID] = {
        row.pulled_as: row.id
        for row in await db.execute(
            select(Place.id, pulled_as.label("pulled_as")).where(
                pulled_as.is_not(None),
                Place.id.not_in(select(PlaceSource.place_id).where(PlaceSource.provider == MEALME)),
            )
        )
    }
    stored_items: dict[uuid.UUID, Counter[tuple[Any, ...]]] = defaultdict(Counter)
    for row in await db.execute(
        select(
            MenuItem.place_source_id,
            *(getattr(MenuItem, name) for name in _ITEM_COLUMNS),
            MenuItem.expires_at,
        ).where(MenuItem.source == MEALME)
    ):
        stored_items[row[0]][tuple(row[1:])] += 1

    not_loaded = {key: reason for key, reason, _ in pull.skipped}
    for store in pull.stores:
        old = by_id.get(store.provider_place_id)
        if old is not None and old.pulled_as != store.key:
            report.id_taken.append(store.key)
            not_loaded[store.key] = "its MealMe id is stored for another restaurant"
            continue
        # MealMe can give a restaurant a new id.  It is still the same branch.
        old = old or by_key.get(store.key)
        expires_at = None if expires_after is None else store.retrieved_at + expires_after
        items = Counter(
            (*(getattr(item, name) for name in _ITEM_COLUMNS), expires_at) for item in store.items
        )
        before = stored_items[old.id] if old is not None else Counter()
        if old is not None:
            same_content = _content(before) == _content(items) and (
                old.provider_place_id,
                old.canonical_name,
                old.address,
                old.longitude,
                old.latitude,
            ) == (
                store.provider_place_id,
                store.name,
                store.address,
                store.longitude,
                store.latitude,
            )
            same_day = old.last_seen_at == store.retrieved_at
            if old.last_seen_at > store.retrieved_at:
                report.older_than_stored.append(store.key)
                continue
            if same_day and same_content and before == items:
                report.unchanged.append(store.key)
                continue
            # With no stored items (after a downgrade) there is no menu to protect.
            if same_day and not same_content and before and not replace_same_day:
                report.same_day.append(store.key)
                continue
        try:
            async with db.begin_nested():
                await _write_store(db, store, old, kept.get(store.key), expires_at)
        except DBAPIError as exc:
            reason = _refusal(exc)
            if reason is None:
                raise
            report.refused.append((store.key, reason))
            not_loaded[store.key] = "the database refuses it"
            continue
        if old is None:
            report.added.append(store.key)
            if store.key in kept:
                report.reattached.append(store.key)
        else:
            report.replaced.append(store.key)
            if old.provider_place_id != store.provider_place_id:
                report.id_changed.append(
                    (store.key, old.provider_place_id, store.provider_place_id)
                )
        report.items_removed += before.total()
        report.items_written += len(store.items)

    usable = {store.key for store in pull.stores}
    for key in sorted(key for key in by_key if key and key.split("/")[0] in pull.areas):
        if key in not_loaded or key not in usable:
            report.left_stored.append((key, not_loaded.get(key, "no menu file in this pull")))
    return report


def _content(items: Counter[tuple[Any, ...]]) -> Counter[tuple[Any, ...]]:
    """Return only what the provider gave: no catalog match and no expiry."""
    content: Counter[tuple[Any, ...]] = Counter()
    for item, count in items.items():
        content[item[:_PROVIDER_COLUMNS]] += count
    return content


async def _write_store(
    db: AsyncSession,
    store: PulledStore,
    old: Any,
    kept_place_id: uuid.UUID | None,
    expires_at: datetime | None,
) -> None:
    source_id = await _write_branch(db, store, old, kept_place_id)
    await db.execute(delete(MenuItem).where(MenuItem.place_source_id == source_id))
    await db.execute(
        insert(MenuItem),
        [
            {
                "place_source_id": source_id,
                "source": MEALME,
                "retrieved_at": store.retrieved_at,
                "expires_at": expires_at,
                **{name: getattr(item, name) for name in _ITEM_COLUMNS},
            }
            for item in store.items
        ],
    )


async def _write_branch(
    db: AsyncSession, store: PulledStore, old: Any, kept_place_id: uuid.UUID | None
) -> uuid.UUID:
    """Register or refresh the store's place and source.  Returns the source's id."""
    facts = {
        "canonical_name": store.name,
        "address": store.address,
        "location": f"SRID=4326;POINT({store.longitude} {store.latitude})",
    }
    # Its facts come from a source row again.  Only a kept place has this key.
    unmarked = Place.metadata_.op("-")(cast(PURGED_SOURCE, Text))
    if old is not None:
        source_id: uuid.UUID = old.id
        await db.execute(
            update(Place).where(Place.id == old.place_id).values(**facts, metadata_=unmarked)
        )
        await db.execute(
            update(PlaceSource)
            .where(PlaceSource.id == source_id)
            .values(provider_place_id=store.provider_place_id, last_seen_at=store.retrieved_at)
        )
        return source_id
    if kept_place_id is None:
        place = Place(**facts, status=UNPUBLISHED, metadata_={PULLED_AS: store.key})
        db.add(place)
        await db.flush()
        kept_place_id = place.id
    else:
        await db.execute(
            update(Place).where(Place.id == kept_place_id).values(**facts, metadata_=unmarked)
        )
    source = PlaceSource(
        place_id=kept_place_id,
        provider=MEALME,
        provider_place_id=store.provider_place_id,
        last_seen_at=store.retrieved_at,
    )
    db.add(source)
    await db.flush()
    return source.id


async def purge_source(
    db: AsyncSession, source: str, *, apply: bool, store: str | None = None
) -> PurgeReport:
    """Remove what came from one source, or only its ``<area>/<slug>`` store.

    Every menu item and source row goes, and so does every offering and menu
    question of those places that no other source's items support, reviewed and
    published ones included (D057).  A place goes only if no other source
    lists it and nothing refers to it.  A place that stays keeps the name,
    address and location the source gave; its metadata then says so, and later
    purges look at it again.  Fixture places, visits and the catalog stay.
    """
    if source not in PURGEABLE_SOURCES:
        raise NoshError(
            code="menu_source_not_purgeable",
            message=f"{source!r} is not a source that can be purged",
            status_code=422,
        )
    await lock_menus(db)
    pulled_as = Place.metadata_[PULLED_AS].astext
    places = select(Place.id).where(
        or_(
            Place.id.in_(select(PlaceSource.place_id).where(PlaceSource.provider == source)),
            Place.metadata_[PURGED_SOURCE].astext == source,
        )
    )
    if store is not None:
        places = places.where(pulled_as == store)
    # Locking the places keeps out a new visit or state until this commits.
    place_ids = set(await db.scalars(places.with_for_update() if apply else places))
    if store is not None and not place_ids:
        raise NoshError(
            code="menu_store_not_stored",
            message=f"nothing from {source} is stored for {store!r}",
            status_code=404,
        )
    sources = (PlaceSource.provider == source, PlaceSource.place_id.in_(places))
    items: ColumnElement[bool] = MenuItem.place_source_id.in_(
        select(PlaceSource.id).where(*sources)
    )
    if store is None:
        items = or_(MenuItem.source == source, items)
    other_source = set(
        await db.scalars(
            select(PlaceSource.place_id).where(
                PlaceSource.provider != source,
                PlaceSource.place_id.in_(places),
            )
        )
    )
    referenced: set[uuid.UUID] = set()
    for column in PLACE_REFERENCES:
        referenced |= set(await db.scalars(select(column).where(column.in_(places))))
    kept = other_source | referenced
    kept_before = await db.scalars(
        select(func.coalesce(pulled_as, cast(Place.id, String)))
        .where(Place.id.in_(kept), Place.metadata_[PURGED_SOURCE].astext == source)
        .order_by(pulled_as)
    )

    # What would be left without the removed items.
    offerings = (
        DishOffering.place_id.in_(place_ids),
        ~exists(
            select(OfferingEvidence.menu_item_id)
            .join(MenuItem, MenuItem.id == OfferingEvidence.menu_item_id)
            .where(OfferingEvidence.offering_id == DishOffering.id, ~items)
        ),
    )
    questions = (
        MenuQuestion.place_id.in_(place_ids),
        ~exists(
            select(MenuItem.id)
            .join(PlaceSource, PlaceSource.id == MenuItem.place_source_id)
            .where(PlaceSource.place_id == MenuQuestion.place_id, ~items)
        ),
    )

    report = PurgeReport(
        menu_items=await db.scalar(select(func.count()).select_from(MenuItem).where(items)) or 0,
        place_sources=await db.scalar(select(func.count()).select_from(PlaceSource).where(*sources))
        or 0,
        places=len(place_ids - kept),
        places_kept_other_source=len(other_source),
        places_kept_referenced=len(referenced - other_source),
        kept_before=tuple(kept_before),
        offerings=await db.scalar(select(func.count()).select_from(DishOffering).where(*offerings))
        or 0,
        menu_questions=await db.scalar(
            select(func.count()).select_from(MenuQuestion).where(*questions)
        )
        or 0,
    )
    if apply:
        await db.execute(delete(DishOffering).where(*offerings))
        await db.execute(delete(MenuQuestion).where(*questions))
        await db.execute(delete(MenuItem).where(items))
        await db.execute(delete(PlaceSource).where(*sources))
        known = func.coalesce(Place.metadata_, cast({}, JSONB))
        mark = cast({PURGED_SOURCE: source}, JSONB)
        await db.execute(
            update(Place).where(Place.id.in_(kept)).values(metadata_=known.op("||")(mark))
        )
        await db.execute(delete(Place).where(Place.id.in_(place_ids - kept)))
    return report
