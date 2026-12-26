"""Loading and purging menus against a real PostgreSQL."""

from __future__ import annotations

import os
import subprocess
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import pytest_asyncio
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.catalog.loading import load_release, parse_catalog_file
from app.catalog.models import Dish
from app.core.errors import NoshError
from app.menus.models import MenuItem
from app.menus.pull import NOT_MATCHED, REVIEW, UNREADABLE, Pull, read_pull
from app.menus.service import (
    MEALME,
    PURGED_SOURCE,
    UNPUBLISHED,
    LoadReport,
    check_dishes_loaded,
    load_menus,
    purge_source,
)
from app.places.models import Cuisine, Place, PlaceCuisine, PlaceSource, UserPlaceState
from app.places.service import build_candidates, load_fixture_data
from app.visits.models import Visit
from tests.catalog_samples import file_bytes, raw_dish
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.menu_samples import line, write_store

pytestmark = pytest.mark.integration

MONTH = timedelta(days=30)


@pytest_asyncio.fixture
async def menu_db(db: AsyncSession) -> AsyncSession:
    """Two dishes, the fixture places and no menus, in the transaction ``db`` rolls back."""
    await db.execute(
        text(
            "TRUNCATE menu_questions, offering_evidence, dish_offerings, menu_items, "
            "dish_fact_marks, dish_ingredients, dish_aliases, dishes, "
            "catalog_releases CASCADE"
        )
    )
    await load_release(
        db, parse_catalog_file(file_bytes([raw_dish(1, "A"), raw_dish(2, "B")]), "1.0")
    )
    await load_fixture_data(db)
    return db


@pytest.fixture
def area(tmp_path: Path) -> Path:
    return tmp_path / "north"


async def _load(
    db: AsyncSession,
    pull: Pull,
    *,
    expires_after: timedelta | None = None,
    apply: bool = True,
    replace_same_day: bool = False,
) -> LoadReport:
    await check_dishes_loaded(db, pull.dish_ids)
    return await load_menus(
        db,
        pull,
        expires_after=expires_after,
        apply=apply,
        replace_same_day=replace_same_day,
    )


async def _count(db: AsyncSession, table: type) -> int:
    return await db.scalar(select(func.count()).select_from(table)) or 0


async def _names(db: AsyncSession) -> list[str]:
    return list(await db.scalars(select(MenuItem.name).order_by(MenuItem.name)))


async def _place_id(db: AsyncSession, provider_id: str) -> uuid.UUID:
    return (
        await db.execute(
            select(PlaceSource.place_id).where(
                PlaceSource.provider == MEALME, PlaceSource.provider_place_id == provider_id
            )
        )
    ).scalar_one()


async def test_load_stores_tagged_items_and_a_repeat_changes_nothing(
    menu_db: AsyncSession, area: Path
) -> None:
    write_store(
        area,
        "a",
        "100",
        [line("Moon Soup", "9.50", description="Warm", matched=(1, "strong")), line("Box", "0.00")],
    )
    pull = read_pull(area.parent)
    places = await _count(menu_db, Place)

    dry = await _load(menu_db, pull, apply=False)
    assert (dry.added, dry.items_written) == (["north/a"], 2)
    assert (await _count(menu_db, Place), await _count(menu_db, MenuItem)) == (places, 0)

    assert await _load(menu_db, pull) == dry
    box, soup = (await menu_db.scalars(select(MenuItem).order_by(MenuItem.name))).all()
    assert (soup.source, soup.provider_item_id, soup.price_cents) == (MEALME, "100001", 950)
    assert (soup.dish_id, soup.match_tier, soup.description) == (1, "strong", "Warm")
    assert soup.source_url == "https://menus.example/100"
    assert soup.retrieved_at == datetime(2026, 12, 1, tzinfo=UTC)
    assert soup.expires_at is None
    assert (box.price_cents, box.dish_id, box.match_tier) == (None, None, None)
    place = await menu_db.get_one(Place, await _place_id(menu_db, "100"))
    assert (place.canonical_name, place.status) == ("Store a", UNPUBLISHED)

    before = set(await menu_db.scalars(select(MenuItem.id)))
    again = await _load(menu_db, pull)
    assert (again.unchanged, again.items_written, again.items_removed) == (["north/a"], 0, 0)
    assert set(await menu_db.scalars(select(MenuItem.id))) == before
    assert await _count(menu_db, Place) == places + 1

    # Only the expiry differs, so the items are written again.
    limited = await _load(menu_db, pull, expires_after=MONTH)
    assert limited.replaced == ["north/a"]
    assert set(await menu_db.scalars(select(MenuItem.expires_at))) == {
        datetime(2026, 12, 31, tzinfo=UTC)
    }
    assert (await _load(menu_db, pull)).replaced == ["north/a"]
    assert set(await menu_db.scalars(select(MenuItem.expires_at))) == {None}


async def test_newer_pull_replaces_and_an_older_one_does_not(
    menu_db: AsyncSession, area: Path
) -> None:
    write_store(area, "a", "1", [line("Old"), line("Kept")])
    write_store(area, "b", "2", [line("Other")])
    older = read_pull(area.parent)
    await _load(menu_db, older)
    place_id = await _place_id(menu_db, "1")

    moved = {"latitude": 37.8, "longitude": -122.41}
    write_store(
        area, "a", "1", [line("Kept"), line("New")], retrieved_on="2026-12-08", location=moved
    )
    report = await _load(menu_db, read_pull(area.parent))
    assert (report.replaced, report.unchanged) == (["north/a"], ["north/b"])
    assert (report.items_written, report.items_removed) == (2, 2)
    assert await _names(menu_db) == ["Kept", "New", "Other"]
    assert await _place_id(menu_db, "1") == place_id
    longitude = text("SELECT ST_X(location::geometry) FROM places WHERE id = :id")
    assert await menu_db.scalar(longitude, {"id": place_id}) == -122.41

    report = await _load(menu_db, older)
    assert (report.older_than_stored, report.unchanged) == (["north/a"], ["north/b"])
    assert await _names(menu_db) == ["Kept", "New", "Other"]

    # An empty answer is no reason to throw the stored menu away.
    write_store(area, "a", "1", [], retrieved_on="2026-12-15")
    await _load(menu_db, read_pull(area.parent))
    assert await _names(menu_db) == ["Kept", "New", "Other"]


async def test_same_day_pull_replaces_only_when_asked(menu_db: AsyncSession, area: Path) -> None:
    write_store(area, "a", "1", [line("First")])
    await _load(menu_db, read_pull(area.parent))
    for changes in [
        {"lines": [line("Second")]},
        {"lines": [line("First", "13.00")]},
        {"lines": [line("First")], "name": "Renamed"},
    ]:
        write_store(area, "a", "1", **changes)
        report = await _load(menu_db, read_pull(area.parent))
        assert (report.same_day, report.replaced, report.items_written) == (["north/a"], [], 0)
        assert report.left_stored == []
        assert await _names(menu_db) == ["First"]

    write_store(area, "a", "1", [line("Second")])
    report = await _load(menu_db, read_pull(area.parent), replace_same_day=True)
    assert (report.same_day, report.replaced) == ([], ["north/a"])
    assert await _names(menu_db) == ["Second"]


async def test_new_match_applies_on_the_same_day(menu_db: AsyncSession, area: Path) -> None:
    for matched in [("", "none"), (1, "weak"), (1, "strong"), (2, "strong")]:
        write_store(area, "a", "1", [line("Moon Soup", matched=matched)])
        report = await _load(menu_db, read_pull(area.parent))
        assert (report.same_day, len(report.added + report.replaced)) == ([], 1)
    item = (await menu_db.scalars(select(MenuItem))).one()
    assert (item.dish_id, item.match_tier) == (2, "strong")


async def test_source_without_items_is_filled_on_the_same_day(
    menu_db: AsyncSession, area: Path
) -> None:
    """As after downgrading 0007 and upgrading again."""
    write_store(area, "a", "1", [line("Moon Soup")])
    pull = read_pull(area.parent)
    await _load(menu_db, pull)
    await menu_db.execute(delete(MenuItem))
    assert (await _load(menu_db, pull)).replaced == ["north/a"]
    assert await _names(menu_db) == ["Moon Soup"]


async def test_restaurant_with_a_new_mealme_id_keeps_its_branch(
    menu_db: AsyncSession, area: Path
) -> None:
    write_store(area, "a", "1", [line("Old")])
    write_store(area, "b", "2", [line("Other")])
    await _load(menu_db, read_pull(area.parent))
    place_id, places = await _place_id(menu_db, "1"), await _count(menu_db, Place)

    write_store(area, "a", "9", [line("New")], retrieved_on="2026-12-08")
    pull = read_pull(area.parent)
    dry = await _load(menu_db, pull, apply=False)
    assert (dry.replaced, dry.id_changed) == (["north/a"], [("north/a", "1", "9")])
    assert await _place_id(menu_db, "1") == place_id
    assert await _load(menu_db, pull) == dry
    assert await _place_id(menu_db, "9") == place_id
    assert await _count(menu_db, Place) == places
    assert await _names(menu_db) == ["New", "Other"]
    assert (await _load(menu_db, pull)).unchanged == ["north/a", "north/b"]

    # The new id belongs to another restaurant of ours: refused, both stay.
    write_store(area, "a", "2", [line("Clash")], retrieved_on="2026-12-15")
    write_store(area, "b", "3", [line("Moved")], retrieved_on="2026-12-15")
    report = await _load(menu_db, read_pull(area.parent))
    assert (report.id_taken, report.id_changed) == (["north/a"], [("north/b", "2", "3")])
    assert report.left_stored == [("north/a", "its MealMe id is stored for another restaurant")]
    assert await _names(menu_db) == ["Moved", "New"]


async def test_stored_stores_that_no_longer_load_are_listed(
    menu_db: AsyncSession, area: Path
) -> None:
    slugs = ["fine", "gone", "review", "unmatched", "wrong"]
    for number, slug in enumerate(slugs, start=1):
        write_store(area, slug, str(number), [line(slug)])
    write_store(area.parent / "south", "elsewhere", "8", [line("elsewhere")])
    await _load(menu_db, read_pull(area.parent))

    later = area.parent / "later" / "north"
    options = {"retrieved_on": "2026-12-08"}
    write_store(later, "fine", "1", [line("fine")], **options)
    write_store(later, "review", "3", [line("review")], verdict="review", **options)
    write_store(later, "unmatched", "4", [line("unmatched")], verdict="none", **options)
    write_store(later, "wrong", "5", [line("wrong")], **options)
    write_store(later, "never-stored", "6", [], **options)
    raw = later / "menus_raw" / "wrong.json"
    raw.write_text(raw.read_text().replace('"restaurantId": "5"', '"restaurantId": "10"'))
    report = await _load(menu_db, read_pull(later.parent))
    assert report.replaced == ["north/fine"]
    assert report.left_stored == [
        ("north/gone", "no menu file in this pull"),
        ("north/review", REVIEW),
        ("north/unmatched", NOT_MATCHED),
        ("north/wrong", UNREADABLE),
    ]
    assert await _names(menu_db) == ["elsewhere", *slugs]


async def test_dry_run_finds_and_skips_what_the_database_refuses(
    menu_db: AsyncSession, area: Path
) -> None:
    write_store(area, "good", "1", [line("Rice")])
    write_store(area, "long-id", "2" * 256, [line("Rice")])
    write_store(area, "long-item-id", "3" * 255, [line("Rice")])
    write_store(area, "long-name", "4", [line("Rice")], name="n" * 256)
    pull = read_pull(area.parent)
    places = await _count(menu_db, Place)
    dry = await _load(menu_db, pull, apply=False)
    assert dry.added == ["north/good"]
    why = "value too long for type character varying(255)"
    assert dry.refused == [
        (f"north/{slug}", why) for slug in ("long-id", "long-item-id", "long-name")
    ]
    assert dry.items_written == 1
    assert await _count(menu_db, Place) == places
    assert await _load(menu_db, pull) == dry
    assert (await _count(menu_db, Place), await _count(menu_db, MenuItem)) == (places + 1, 1)

    # A stored one that is now refused keeps its menu and is listed.
    write_store(area, "good", "1", [line("New")], name="n" * 256, retrieved_on="2026-12-08")
    report = await _load(menu_db, read_pull(area.parent))
    assert report.left_stored == [("north/good", "the database refuses it")]
    assert await _names(menu_db) == ["Rice"]


async def test_id_already_stored_for_another_restaurant_is_refused(
    menu_db: AsyncSession, area: Path
) -> None:
    write_store(area, "a", "1", [line("Moon Soup")])
    await _load(menu_db, read_pull(area.parent))
    other = area.parent / "later" / "south"
    write_store(other, "b", "1", [line("Wrong")], retrieved_on="2026-12-08")
    report = await _load(menu_db, read_pull(other.parent))
    assert (report.id_taken, report.items_written) == (["south/b"], 0)
    assert await _names(menu_db) == ["Moon Soup"]


async def test_dish_that_is_not_loaded_is_refused(menu_db: AsyncSession, area: Path) -> None:
    write_store(area, "a", "1", [line("Moon Soup", matched=(9, "strong"))])
    with pytest.raises(NoshError) as error:
        await _load(menu_db, read_pull(area.parent))
    assert error.value.code == "menu_dishes_not_in_catalog"
    await _load(menu_db, read_pull(area.parent, with_matches=False))
    assert await menu_db.scalar(select(MenuItem.dish_id)) is None
    assert await _count(menu_db, Dish) == 2


async def test_registered_branches_are_never_suggested(menu_db: AsyncSession, area: Path) -> None:
    """policy_v0 must keep to the fixture places, even if a branch gets a cuisine."""
    mission = {"latitude": 37.7599, "longitude": -122.4194}
    write_store(area, "a", "1", [line("Moon Soup")], location=mission)
    await _load(menu_db, read_pull(area.parent))
    place_id = await _place_id(menu_db, "1")

    async def suggested() -> bool:
        found = await build_candidates(menu_db, uuid.uuid4(), -122.4194, 37.7599, 1600.0, set())
        assert found  # the fixture places are here too
        return place_id in {candidate.place_id for candidate in found}

    assert not await suggested()
    cuisine_id = await menu_db.scalar(select(Cuisine.id).limit(1))
    menu_db.add(PlaceCuisine(place_id=place_id, cuisine_id=cuisine_id, is_primary=True))
    await menu_db.flush()
    assert not await suggested()
    # The status is what keeps it out.
    await menu_db.execute(update(Place).where(Place.id == place_id).values(status="active"))
    menu_db.expire_all()
    assert await suggested()


async def test_purge_removes_one_source_and_nothing_else(menu_db: AsyncSession, area: Path) -> None:
    places, sources = await _count(menu_db, Place), await _count(menu_db, PlaceSource)
    # A place without a source that the purge did not cause.
    bare = Place(canonical_name="Bare", location="SRID=4326;POINT(-122.4 37.79)")
    menu_db.add(bare)
    for slug, provider_id in [("a", "1"), ("b", "2"), ("c", "3"), ("d", "4")]:
        write_store(area, slug, provider_id, [line("Soup", matched=(1, "likely")), line("Rice")])
    await _load(menu_db, read_pull(area.parent))
    visited, stated, shared, unused = [await _place_id(menu_db, n) for n in "1234"]
    user_id = uuid.uuid4()
    menu_db.add_all(
        [
            Visit(
                user_id=user_id,
                place_id=visited,
                visited_at=datetime.now(UTC),
                confirmation_source="manual",
            ),
            UserPlaceState(user_id=user_id, place_id=stated, state="visited", source="manual"),
            PlaceSource(place_id=shared, provider="other", provider_place_id="x"),
        ]
    )
    await menu_db.flush()

    dry = await purge_source(menu_db, MEALME, apply=False)
    assert (dry.menu_items, dry.place_sources, dry.places) == (8, 4, 1)
    assert (dry.places_kept_other_source, dry.places_kept_referenced) == (1, 2)
    assert await _count(menu_db, MenuItem) == 8

    assert await purge_source(menu_db, MEALME, apply=True) == dry
    assert await _count(menu_db, MenuItem) == 0
    assert await _count(menu_db, PlaceSource) == sources + 1
    left = set(await menu_db.scalars(select(Place.id)))
    assert {visited, stated, shared, bare.id} <= left and unused not in left
    assert len(left) == places + 4
    assert (await _count(menu_db, Visit), await _count(menu_db, Dish)) == (1, 2)
    assert await _count(menu_db, UserPlaceState) == 1

    again = await purge_source(menu_db, MEALME, apply=True)
    assert (again.menu_items, again.place_sources, again.places) == (0, 0, 0)


async def test_place_kept_by_a_purge_is_marked_and_used_again(
    menu_db: AsyncSession, area: Path
) -> None:
    write_store(area, "a", "1", [line("Moon Soup")])
    write_store(area, "b", "2", [line("Rice")])
    pull = read_pull(area.parent)
    await _load(menu_db, pull)
    places = await _count(menu_db, Place)
    place_id = await _place_id(menu_db, "1")
    state = UserPlaceState(
        user_id=uuid.uuid4(), place_id=place_id, state="visited", source="manual"
    )
    menu_db.add(state)
    await menu_db.flush()

    async def metadata() -> object:
        return await menu_db.scalar(select(Place.metadata_).where(Place.id == place_id))

    first = await purge_source(menu_db, MEALME, apply=True)
    assert (first.places, first.places_kept_referenced, first.kept_before) == (1, 1, ())
    assert await metadata() == {"pulled_as": "north/a", PURGED_SOURCE: MEALME}

    second = await purge_source(menu_db, MEALME, apply=True)
    assert (second.place_sources, second.places) == (0, 0)
    assert (second.places_kept_referenced, second.kept_before) == (1, ("north/a",))

    # A new id does not matter: the place is found by our own name for it.
    write_store(area, "a", "7", [line("Moon Soup")])
    report = await _load(menu_db, read_pull(area.parent))
    assert (report.added, report.reattached) == (["north/a", "north/b"], ["north/a"])
    assert await _place_id(menu_db, "7") == place_id
    assert await _count(menu_db, Place) == places
    assert await metadata() == {"pulled_as": "north/a"}

    # Once nothing refers to it, a later purge takes the place too.
    await purge_source(menu_db, MEALME, apply=True)
    await menu_db.delete(state)
    await menu_db.flush()
    last = await purge_source(menu_db, MEALME, apply=True)
    assert (last.places, last.kept_before) == (1, ())
    assert await _count(menu_db, Place) == places - 2


async def test_purge_of_one_store_leaves_the_others(menu_db: AsyncSession, area: Path) -> None:
    for slug, provider_id in [("a", "1"), ("b", "2")]:
        write_store(area, slug, provider_id, [line(slug)])
    await _load(menu_db, read_pull(area.parent))
    places = await _count(menu_db, Place)

    dry = await purge_source(menu_db, MEALME, apply=False, store="north/a")
    assert (dry.menu_items, dry.place_sources, dry.places) == (1, 1, 1)
    assert await _names(menu_db) == ["a", "b"]
    assert await purge_source(menu_db, MEALME, apply=True, store="north/a") == dry
    assert await _names(menu_db) == ["b"]
    assert await _count(menu_db, Place) == places - 1
    with pytest.raises(NoshError) as error:
        await purge_source(menu_db, MEALME, apply=True, store="north/a")
    assert error.value.code == "menu_store_not_stored"
    assert await _names(menu_db) == ["b"]


async def test_fixture_places_cannot_be_purged(menu_db: AsyncSession) -> None:
    with pytest.raises(NoshError) as error:
        await purge_source(menu_db, "fixture", apply=True)
    assert error.value.code == "menu_source_not_purgeable"


async def test_database_rules(menu_db: AsyncSession, area: Path) -> None:
    write_store(area, "a", "1", [line("Soup", matched=(1, "strong"))])
    await _load(menu_db, read_pull(area.parent))
    for change in [
        update(MenuItem).values(price_cents=0),
        update(MenuItem).values(name=" "),
        update(MenuItem).values(expires_at=MenuItem.retrieved_at),
        update(MenuItem).values(match_tier=None),
        update(MenuItem).values(dish_id=99),
        delete(Dish).where(Dish.id == 1),
    ]:
        with pytest.raises(IntegrityError):
            async with menu_db.begin_nested():
                await menu_db.execute(change)
    await menu_db.execute(delete(PlaceSource).where(PlaceSource.provider == MEALME))
    assert await _count(menu_db, MenuItem) == 0


def _run(module: str, *arguments: str, url: str = DB_URL) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["uv", "run", "--frozen", "python", "-m", f"jobs.load_menus.{module}", *arguments],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": url},
    )


async def test_jobs_write_only_with_apply(engine: AsyncEngine, area: Path) -> None:
    write_store(area, "a", "1", [line("Moon Soup"), line("Feast", "200.00")])
    write_store(area, "b", "2", [line("Rice")], verdict="review")

    async def items() -> int:
        async with AsyncSession(engine) as session:
            return await _count(session, MenuItem)

    root = str(area.parent)
    try:
        result = _run("loader", root)
        assert result.returncode == 0, result.stderr
        assert "Dry run: nothing was written" in result.stdout
        for expected in ("match needs review: 1", "north/b", "over $150: 1", "under 10 items: 1"):
            assert expected in result.stdout
        assert await items() == 0
        result = _run("loader", root, "--apply", "--accept-review", "north/b")
        assert result.returncode == 0, result.stderr
        assert await items() == 3
        write_store(area, "a", "1", [line("Changed")])
        result = _run("loader", root)
        assert "a different menu from the same day" in result.stdout
        assert "Stored earlier, not loadable from this pull: 1" in result.stdout
        result = _run("loader", root, "--apply", "--replace-same-day")
        assert "replaced: 1" in result.stdout
        assert await items() == 2
        result = _run("purge", MEALME, "--store", "north/b")
        assert "Dry run: nothing was removed" in result.stdout
        assert await items() == 2
        result = _run("purge", MEALME, "--store", "north/b", "--apply")
        assert result.returncode == 0, result.stderr
        assert await items() == 1
        result = _run("purge", MEALME)
        assert "Dry run: nothing was removed" in result.stdout
        assert await items() == 1
    finally:
        result = _run("purge", MEALME, "--apply")
    assert result.returncode == 0, result.stderr
    assert await items() == 0


async def test_jobs_report_errors_cleanly(engine: AsyncEngine, area: Path) -> None:
    write_store(area, "a", "1", [line("Moon Soup")])
    root = str(area.parent)
    for result, expected in [
        (_run("loader", root, url=f"{DB_URL}_missing"), "Nothing was loaded. menu_database_error"),
        (_run("loader", str(area)), "Nothing was loaded. menu_pull_empty"),
        (_run("purge", MEALME, url=f"{DB_URL}_missing"), "Nothing was removed. "),
    ]:
        assert result.returncode == 1
        assert expected in result.stderr
        assert "Traceback" not in result.stderr
        assert "nosh_dev" not in result.stderr  # the password


async def test_migration_downgrades_and_reapplies_with_menu_rows(
    engine: AsyncEngine, area: Path
) -> None:
    def alembic(*arguments: str) -> None:
        result = subprocess.run(
            ["uv", "run", "--frozen", "alembic", *arguments],
            capture_output=True,
            text=True,
            env={**os.environ, "DATABASE_URL": DB_SYNC_URL},
        )
        assert result.returncode == 0, result.stderr

    write_store(area, "a", "1", [line("Moon Soup")])
    # Its own connections, so none in the shared pool remember the dropped table.
    own = create_async_engine(DB_URL)
    try:
        async with AsyncSession(own) as session, session.begin():
            places = await _count(session, Place)
            await _load(session, read_pull(area.parent))
        alembic("downgrade", "0006")
        async with own.connect() as conn:
            assert await conn.scalar(text("SELECT to_regclass('menu_items')")) is None
            assert await conn.scalar(select(func.count()).select_from(Place)) == places + 1
        alembic("upgrade", "head")
        async with AsyncSession(own) as session, session.begin():
            assert await _count(session, MenuItem) == 0
            await purge_source(session, MEALME, apply=True)
            assert await _count(session, Place) == places
    finally:
        await own.dispose()


async def test_migration_0013_clears_the_placeholder_expiry(
    engine: AsyncEngine, area: Path
) -> None:
    def alembic(*arguments: str) -> None:
        result = subprocess.run(
            ["uv", "run", "--frozen", "alembic", *arguments],
            capture_output=True,
            text=True,
            env={**os.environ, "DATABASE_URL": DB_SYNC_URL},
        )
        assert result.returncode == 0, result.stderr

    write_store(area, "a", "1", [line("Moon Soup")])
    unlimited = read_pull(area.parent)
    limited = area.parent.parent / f"{area.parent.name}-limited"
    write_store(limited / "south", "b", "2", [line("Sun Soup")])
    lines = text("SELECT name, expires_at - retrieved_at FROM menu_items ORDER BY name")
    # Its own connections, so none in the shared pool remember the dropped column.
    own = create_async_engine(DB_URL)
    try:
        async with AsyncSession(own) as session, session.begin():
            await _load(session, read_pull(limited), expires_after=2 * MONTH)
            await _load(session, unlimited)
        alembic("downgrade", "0012")
        async with own.connect() as conn:
            stored = [tuple(row) for row in await conn.execute(lines)]
            assert stored == [("Moon Soup", MONTH), ("Sun Soup", 2 * MONTH)]
        await own.dispose()
        alembic("upgrade", "head")
        async with own.connect() as conn:
            stored = [tuple(row) for row in await conn.execute(lines)]
            assert stored == [("Moon Soup", None), ("Sun Soup", None)]
    finally:
        alembic("upgrade", "head")
        async with AsyncSession(own) as session, session.begin():
            await purge_source(session, MEALME, apply=True)
        await own.dispose()
