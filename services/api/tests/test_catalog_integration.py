"""Catalog loading, redirects and merges against a real PostgreSQL."""

from __future__ import annotations

import asyncio
import os
import subprocess
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import delete, func, insert, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.catalog.loading import LoadReport, load_release, parse_catalog_file
from app.catalog.models import (
    FACT_FIELDS,
    CatalogRelease,
    Dish,
    DishAlias,
    DishFactMark,
    DishIngredient,
)
from app.catalog.records import name_key
from app.catalog.service import lock_catalog, merge_dishes, resolve_dish_id
from app.core.errors import NoshError, NotFoundError
from tests.catalog_samples import SAMPLE_PATH, file_bytes, raw_dish
from tests.conftest import DB_SYNC_URL, DB_URL

pytestmark = pytest.mark.integration


@pytest_asyncio.fixture
async def catalog_db(db: AsyncSession) -> AsyncSession:
    """An empty catalog, inside the transaction that ``db`` rolls back."""
    await db.execute(
        text(
            "TRUNCATE menu_questions, offering_evidence, dish_offerings, menu_items, "
            "dish_fact_marks, dish_ingredients, dish_aliases, dishes, "
            "catalog_releases CASCADE"
        )
    )
    return db


async def _load(
    db: AsyncSession, dishes: list[dict[str, Any]], number: str = "1.0", *renames: int
) -> LoadReport:
    catalog = parse_catalog_file(file_bytes(dishes), number)
    return await load_release(db, catalog, allowed_renames=renames)


async def _dish(db: AsyncSession, dish_id: int) -> Any:
    return (await db.execute(select(Dish.__table__).where(Dish.id == dish_id))).one()


async def _aliases(db: AsyncSession, dish_id: int) -> set[str]:
    return set(await db.scalars(select(DishAlias.alias).where(DishAlias.dish_id == dish_id)))


async def _mark(db: AsyncSession, dish_id: int, field: str, mark: str = "reviewed") -> None:
    await db.execute(
        update(DishFactMark)
        .where(DishFactMark.dish_id == dish_id, DishFactMark.field == field)
        .values(mark=mark, source_reference="a cookbook" if mark == "source_backed" else None)
    )


async def _refused(
    db: AsyncSession, code: str, dishes: list[dict[str, Any]], number: str, *renames: int
) -> str:
    with pytest.raises(NoshError) as error:
        await _load(db, dishes, number, *renames)
    assert error.value.code == code
    assert await db.scalar(select(func.count()).select_from(CatalogRelease)) == 1
    return error.value.message


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------


async def test_sample_loads_completely_and_a_rerun_changes_nothing(
    catalog_db: AsyncSession,
) -> None:
    catalog = parse_catalog_file(SAMPLE_PATH.read_bytes(), "1.0", allow_sample=True)
    report = await load_release(catalog_db, catalog)
    assert report.dishes_added == 500

    marks = (
        await catalog_db.execute(
            select(DishFactMark.dish_id, func.array_agg(DishFactMark.field))
            .where(DishFactMark.mark == "generated")
            .group_by(DishFactMark.dish_id)
        )
    ).all()
    assert len(marks) == 500
    assert all(sorted(fields) == sorted(FACT_FIELDS) for _, fields in marks)

    ids = {dish.name: dish.id for dish in catalog.dishes}
    for dish in catalog.dishes:
        assert dish.id is not None
        row = await _dish(catalog_db, dish.id)
        assert (row.name, row.home_country) == (dish.name, dish.home_country)
        assert row.base_dish_id == (ids[dish.base_dish] if dish.base_dish else None)

    again = await load_release(catalog_db, catalog)
    assert again.already_loaded
    assert await catalog_db.scalar(select(func.count()).select_from(CatalogRelease)) == 1


async def test_all_facts_are_stored(catalog_db: AsyncSession) -> None:
    raw = raw_dish(
        7,
        "Carbonara",
        aliases=["carbonara", "Pasta alla carbonara", "pasta alla Carbonara"],
        secondary="France",
        note="Check the origin.",
    )
    report = await _load(catalog_db, [raw])
    assert (report.aliases_same_as_name, report.aliases_repeated) == (1, 1)

    row = await _dish(catalog_db, 7)
    stored = {
        "secondary": row.secondary_country,
        "tags": row.cuisine_tags,
        "orderable": row.orderable,
        "format": row.format,
        "role": row.role,
        "protein": row.proteins,
        "starch": row.starch,
        "method": row.methods,
        "spice": row.spice,
        "heavy": row.heaviness,
        "temp": row.temperature,
        "flavour": row.flavours,
        "texture": row.textures,
        "contains": row.typically_contains,
        "fam": row.us_familiarity,
        "meal": row.meal_fit,
        "desc": row.description,
        "note": row.note,
    }
    assert stored == {key: raw[key] for key in stored}
    assert await _aliases(catalog_db, 7) == {"Pasta alla carbonara"}
    ingredients = await catalog_db.execute(
        select(DishIngredient.name, DishIngredient.role, DishIngredient.centrality).order_by(
            DishIngredient.position
        )
    )
    assert [list(item) for item in ingredients] == raw["ing"]


async def test_later_release_adds_and_updates_but_keeps_reviewed_facts(
    catalog_db: AsyncSession,
) -> None:
    await _load(catalog_db, [raw_dish(1, "A"), raw_dish(2, "B", aliases=["Bee"])])
    await _mark(catalog_db, 1, "spice")
    await _mark(catalog_db, 1, "ingredients", "source_backed")
    await _mark(catalog_db, 2, "aliases")
    await _mark(catalog_db, 2, "adaptations")  # protects the base link too
    created = (await _dish(catalog_db, 1)).first_release_id

    report = await _load(
        catalog_db,
        [
            raw_dish(1, "A", spice=3, heavy=3, ing=[["rice", "base", 3]]),
            raw_dish(2, "B", aliases=["Bea"], parent="A", adapt=["form"]),
            raw_dish(3, "C", parent="B", ing=[["egg", "base", 3]]),
        ],
        "1.1",
    )

    assert (report.dishes_added, report.dishes_changed, report.facts_changed) == (1, 1, 1)
    assert sorted(report.protected_facts) == [
        (1, "ingredients"),
        (1, "spice"),
        (2, "adaptations"),
        (2, "aliases"),
        (2, "base_dish_id"),
    ]
    first, second, third = [await _dish(catalog_db, n) for n in (1, 2, 3)]
    assert (first.spice, first.heaviness) == (1, 3)
    assert (second.base_dish_id, second.adaptations) == (None, [])
    assert await _aliases(catalog_db, 2) == {"Bee"}
    assert third.base_dish_id == 2
    assert first.first_release_id == created
    assert first.last_release_id == second.last_release_id == third.first_release_id != created
    marks = await catalog_db.execute(
        select(DishFactMark.mark, func.count()).group_by(DishFactMark.mark)
    )
    assert {mark: count for mark, count in marks} == {
        "generated": 3 * len(FACT_FIELDS) - 4,
        "reviewed": 3,
        "source_backed": 1,
    }


async def test_generated_aliases_and_ingredients_are_replaced(catalog_db: AsyncSession) -> None:
    await _load(catalog_db, [raw_dish(1, "A", aliases=["Old", "Kept"])])
    await _load(
        catalog_db, [raw_dish(1, "A", aliases=["Kept", "New"], ing=[["egg", "base", 3]])], "1.1"
    )
    assert await _aliases(catalog_db, 1) == {"Kept", "New"}
    assert list(await catalog_db.scalars(select(DishIngredient.name))) == ["egg"]


async def test_release_refusals(catalog_db: AsyncSession) -> None:
    loaded = [raw_dish(1, "A"), raw_dish(2, "B")]
    await _load(catalog_db, loaded, "1.1")

    await _refused(catalog_db, "catalog_release_conflict", [*loaded, raw_dish(3, "C")], "1.1")
    await _refused(catalog_db, "catalog_release_out_of_order", loaded, "1.0")
    message = await _refused(catalog_db, "catalog_dish_missing", [raw_dish(1, "A")], "1.2")
    assert "2 B" in message
    renamed = [raw_dish(1, "A"), raw_dish(2, "Bee")]
    message = await _refused(catalog_db, "catalog_dish_renamed", renamed, "1.2")
    assert "2 B -> Bee" in message


async def test_reviewed_base_link_that_would_close_a_loop_is_refused(
    catalog_db: AsyncSession,
) -> None:
    await _load(catalog_db, [raw_dish(1, "A", parent="B"), raw_dish(2, "B")])
    await _mark(catalog_db, 1, "base_dish_id")
    flipped = [raw_dish(1, "A"), raw_dish(2, "B", parent="A")]
    await _refused(catalog_db, "catalog_base_cycle", flipped, "1.1")


async def test_order_of_a_list_is_not_a_change(catalog_db: AsyncSession) -> None:
    lists = {
        "aliases": ["Ay", "Aye"],
        "tags": ["Italian", "Roman"],
        "adapt": ["form", "technique"],
        "protein": ["pork", "egg"],
        "method": ["boiled", "baked"],
        "flavour": ["cheesy", "nutty"],
        "texture": ["creamy", "soft"],
        "contains": ["pork", "gluten"],
    }
    base = raw_dish(2, "B")
    await _load(catalog_db, [raw_dish(1, "A", parent="B", **lists), base])
    await _mark(catalog_db, 1, "typically_contains")
    turned = {key: values[::-1] for key, values in lists.items()}
    report = await _load(catalog_db, [raw_dish(1, "A", parent="B", **turned), base], "1.1")
    assert (report.dishes_changed, report.facts_changed, report.protected_facts) == (0, 0, [])


async def test_rename_must_be_allowed_by_number(catalog_db: AsyncSession) -> None:
    await _load(catalog_db, [raw_dish(1, "A"), raw_dish(2, "B"), raw_dish(3, "C")])
    # 1 and 2 swap names, 3 gives its name to a new dish.
    renamed = [raw_dish(1, "B"), raw_dish(2, "A"), raw_dish(3, "Sea"), raw_dish(4, "C")]
    message = await _refused(catalog_db, "catalog_dish_renamed", renamed, "1.1", 1, 2)
    assert "3 C -> Sea" in message and "1 A" not in message
    await _refused(catalog_db, "catalog_rename_unneeded", renamed, "1.1", 1, 2, 3, 4)

    report = await _load(catalog_db, renamed, "1.1", 1, 2, 3)
    assert (report.dishes_added, report.dishes_changed, report.facts_changed) == (1, 3, 3)
    assert [(await _dish(catalog_db, n)).name for n in (1, 2, 3, 4)] == ["B", "A", "Sea", "C"]


@pytest.mark.parametrize("mark", ["reviewed", "source_backed"])
async def test_protected_name_is_kept_and_reported(catalog_db: AsyncSession, mark: str) -> None:
    await _load(catalog_db, [raw_dish(1, "A"), raw_dish(2, "B")])
    await _mark(catalog_db, 1, "name", mark)
    report = await _load(
        catalog_db, [raw_dish(1, "New", aliases=["a", "Ay"]), raw_dish(2, "B", parent="New")], "1.1"
    )
    assert report.protected_facts == [(1, "name")]
    assert (await _dish(catalog_db, 1)).name == "A"
    assert await _aliases(catalog_db, 1) == {"Ay"}  # "a" repeats the name that was kept
    assert (await _dish(catalog_db, 2)).base_dish_id == 1


async def test_protected_name_taken_by_another_dish_is_refused(catalog_db: AsyncSession) -> None:
    await _load(catalog_db, [raw_dish(1, "İskender")])
    await _mark(catalog_db, 1, "name")
    taken = [raw_dish(1, "New"), raw_dish(2, "iskender")]
    message = await _refused(catalog_db, "catalog_name_conflict", taken, "1.1")
    assert "1 İskender, 2 iskender" in message


async def test_merged_dish_name_change_is_ignored(catalog_db: AsyncSession) -> None:
    await _load(catalog_db, [raw_dish(1, "A"), raw_dish(2, "B")])
    await merge_dishes(catalog_db, 1, 2)
    report = await _load(catalog_db, [raw_dish(1, "New"), raw_dish(2, "B")], "1.1")
    assert (report.merged_left_alone, report.dishes_changed) == (1, 0)
    assert (await _dish(catalog_db, 1)).name == "A"


def _run_loader(url: str, *arguments: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["uv", "run", "--frozen", "python", "-m", "jobs.load_catalog.loader", *arguments],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": url},
    )


async def test_loader_job_reports_a_database_error_cleanly(committed_catalog, tmp_path) -> None:
    path = tmp_path / "good.json"
    path.write_bytes(file_bytes([raw_dish(1, "A")]))
    # Release number too large for the column, then a database that does not exist.
    for url, number in [(DB_URL, "1.99999999999"), (f"{DB_URL}_missing", "1.0")]:
        result = _run_loader(url, str(path), number)
        assert result.returncode == 1
        assert "Nothing was loaded. catalog_database_error: " in result.stderr
        assert "Traceback" not in result.stderr
        assert "INSERT" not in result.stderr
        assert "nosh_dev" not in result.stderr  # the password


async def test_loader_job_loads_nothing_from_an_invalid_file(engine, tmp_path) -> None:
    path = tmp_path / "bad.json"
    path.write_bytes(file_bytes([raw_dish(1, "Good"), raw_dish(2, "Bad", spice=9)]))

    async def counts() -> list[int]:
        async with engine.connect() as conn:
            return [
                await conn.scalar(select(func.count()).select_from(table))
                for table in (CatalogRelease, Dish)
            ]

    before = await counts()
    result = _run_loader(DB_URL, str(path), "9.0")
    assert result.returncode == 1
    assert "catalog_invalid" in result.stderr
    assert "spice" in result.stderr
    assert await counts() == before


# ---------------------------------------------------------------------------
# Redirects and merges
# ---------------------------------------------------------------------------


async def test_merge_leaves_a_flat_redirect_and_keeps_the_names(catalog_db: AsyncSession) -> None:
    dishes = [
        raw_dish(1, "A", aliases=["Ay"]),
        raw_dish(2, "B", aliases=["ay", "Bee"]),
        raw_dish(3, "C"),
        raw_dish(4, "Child", parent="A", adapt=["form"]),
    ]
    await _load(catalog_db, dishes)

    assert await merge_dishes(catalog_db, 1, 2) == 2
    assert await merge_dishes(catalog_db, 1, 2) == 2  # a repeat changes nothing
    assert await merge_dishes(catalog_db, 2, 3) == 3
    assert [await resolve_dish_id(catalog_db, n) for n in (1, 2, 3)] == [3, 3, 3]
    assert (await _dish(catalog_db, 1)).merged_into_id == 3
    names = {alias.casefold() for alias in await _aliases(catalog_db, 3)}
    assert names == {"a", "ay", "b", "bee"}
    child = await _dish(catalog_db, 4)
    assert (child.base_dish_id, child.adaptations) == (3, ["form"])

    # The next release still lists the merged dishes.  It must not undo the merge.
    report = await _load(catalog_db, [*dishes, raw_dish(5, "D", parent="B")], "1.1")
    assert (report.merged_left_alone, report.dishes_changed) == (2, 0)
    assert await resolve_dish_id(catalog_db, 1) == 3
    assert (await _dish(catalog_db, 5)).base_dish_id == 3
    # It may also drop them, but a merged dish cannot return under a new number.
    remaining = [raw_dish(3, "C"), raw_dish(4, "Child"), raw_dish(5, "D")]
    with pytest.raises(NoshError) as error:
        await _load(catalog_db, [*remaining, raw_dish(6, "a")], "1.2")
    assert error.value.code == "catalog_dish_readded"
    await _load(catalog_db, remaining, "1.2")
    assert await resolve_dish_id(catalog_db, 1) == 3


async def test_merge_refusals(catalog_db: AsyncSession) -> None:
    await _load(catalog_db, [raw_dish(1, "A"), raw_dish(2, "B"), raw_dish(3, "C")])
    await merge_dishes(catalog_db, 1, 2)
    for old, into, code in [
        (2, 2, "dish_merge_self"),
        (2, 1, "dish_merge_cycle"),
        (1, 3, "dish_already_merged"),
        (9, 1, "not_found"),
        (3, 9, "not_found"),
    ]:
        with pytest.raises(NoshError) as error:
            await merge_dishes(catalog_db, old, into)
        assert error.value.code == code
    with pytest.raises(NotFoundError):
        await resolve_dish_id(catalog_db, 9)


async def test_merging_a_base_into_its_descendant_leaves_no_loop(catalog_db: AsyncSession) -> None:
    dishes = [
        raw_dish(1, "Root"),
        raw_dish(2, "Middle", parent="Root", adapt=["form"]),
        raw_dish(3, "Leaf", parent="Middle", adapt=["technique"]),
    ]
    await _load(catalog_db, dishes)
    # Both links are reviewed, so a reviewed one has to go.
    await _mark(catalog_db, 2, "base_dish_id")
    await _mark(catalog_db, 3, "adaptations")

    await merge_dishes(catalog_db, 1, 3)

    async def check() -> None:
        middle, leaf = await _dish(catalog_db, 2), await _dish(catalog_db, 3)
        assert (middle.base_dish_id, middle.adaptations) == (3, ["form"])
        assert (leaf.base_dish_id, leaf.adaptations) == (None, [])

    await check()
    mark = select(DishFactMark.mark).where(
        DishFactMark.dish_id == 3, DishFactMark.field == "adaptations"
    )
    assert await catalog_db.scalar(mark) == "generated"  # nobody reviewed the empty value
    await _load(catalog_db, [*dishes, raw_dish(4, "New")], "1.1")
    await check()


async def test_load_repeats_what_the_merges_decided(catalog_db: AsyncSession) -> None:
    """Two merge targets end up in one loop; the merges emptied dish 2's link."""
    dishes = [
        raw_dish(1, "T2", parent="O1", adapt=["form"]),
        raw_dish(2, "T1", parent="T2"),
        raw_dish(3, "O1"),
        raw_dish(4, "O2"),
    ]
    await _load(catalog_db, dishes)
    await merge_dishes(catalog_db, 3, 2)
    await merge_dishes(catalog_db, 4, 1)

    async def links() -> list[int | None]:
        return [(await _dish(catalog_db, n)).base_dish_id for n in (1, 2)]

    merged = await links()
    assert merged == [2, None]
    report = await _load(catalog_db, [*dishes, raw_dish(5, "New")], "1.1")
    assert (report.dishes_changed, await links()) == (0, merged)
    # Also once the link that is left has been reviewed.
    await _mark(catalog_db, 1, "base_dish_id")
    report = await _load(catalog_db, [*dishes, raw_dish(5, "New")], "1.2")
    assert (report.dishes_changed, report.protected_facts, await links()) == (0, [], merged)


async def test_merge_keeps_a_reviewed_link_when_another_can_go(catalog_db: AsyncSession) -> None:
    dishes = [
        raw_dish(1, "Root"),
        raw_dish(2, "Middle", parent="Root", adapt=["form"]),
        raw_dish(3, "Leaf", parent="Middle", adapt=["technique"]),
    ]
    await _load(catalog_db, dishes)
    await _mark(catalog_db, 3, "adaptations")
    await merge_dishes(catalog_db, 1, 3)
    for number in ("1.1", "1.2"):
        middle, leaf = await _dish(catalog_db, 2), await _dish(catalog_db, 3)
        assert (middle.base_dish_id, middle.adaptations) == (None, [])
        assert (leaf.base_dish_id, leaf.adaptations) == (2, ["technique"])
        report = await _load(catalog_db, dishes, number)
        assert (report.dishes_changed, report.protected_facts) == (0, [])


async def test_merge_keeps_a_reviewed_alias_mark(catalog_db: AsyncSession) -> None:
    dishes = [raw_dish(1, "A"), raw_dish(2, "B", aliases=["Bee"])]
    await _load(catalog_db, dishes)
    await _mark(catalog_db, 2, "aliases")
    await merge_dishes(catalog_db, 1, 2)
    await _load(catalog_db, [dishes[0], raw_dish(2, "B")], "1.1")
    assert await _aliases(catalog_db, 2) == {"A", "Bee"}


# ---------------------------------------------------------------------------
# Reviews by plain SQL at the same time
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def committed_catalog(engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """An empty catalog that several connections can see.  Emptied again afterwards."""
    empty = text(
        "TRUNCATE menu_questions, offering_evidence, dish_offerings, menu_items, "
        "dish_fact_marks, dish_ingredients, dish_aliases, dishes, "
        "catalog_releases CASCADE"
    )
    async with engine.begin() as conn:
        await conn.execute(empty)
    yield engine
    async with engine.begin() as conn:
        await conn.execute(empty)


async def _during_a_review(
    engine: AsyncEngine,
    review: Callable[[AsyncSession], Awaitable[None]],
    change: Callable[[AsyncSession], Awaitable[Any]],
) -> Any:
    """Start ``change`` while ``review`` is uncommitted, then commit the review."""

    async def run_change() -> Any:
        async with AsyncSession(engine) as session, session.begin():
            return await change(session)

    async with AsyncSession(engine) as reviewer:
        await review(reviewer)
        task = asyncio.create_task(run_change())
        async with engine.connect() as watcher:
            for _ in range(200):
                waiting = await watcher.scalar(
                    text("SELECT count(*) FROM pg_locks WHERE NOT granted")
                )
                if waiting or task.done():
                    break
                await asyncio.sleep(0.05)
        assert waiting and not task.done()
        await reviewer.commit()
        return await asyncio.wait_for(task, 20)


async def test_load_keeps_facts_reviewed_while_it_waited(committed_catalog: AsyncEngine) -> None:
    async with AsyncSession(committed_catalog) as session, session.begin():
        await _load(session, [raw_dish(1, "A")])

    async def review(db: AsyncSession) -> None:
        await db.execute(update(Dish).where(Dish.id == 1).values(spice=3, home_country="France"))
        await _mark(db, 1, "spice")
        await _mark(db, 1, "home_country")

    async def load(db: AsyncSession) -> LoadReport:
        return await _load(db, [raw_dish(1, "A", spice=2, heavy=3)], "1.1")

    report = await _during_a_review(committed_catalog, review, load)
    assert sorted(report.protected_facts) == [(1, "home_country"), (1, "spice")]
    assert report.facts_changed == 1
    async with AsyncSession(committed_catalog) as session:
        row = await _dish(session, 1)
        assert (row.spice, row.home_country, row.heaviness) == (3, "France", 3)


async def test_merge_sees_a_review_it_waited_for(committed_catalog: AsyncEngine) -> None:
    async with AsyncSession(committed_catalog) as session, session.begin():
        await _load(
            session, [raw_dish(1, "A"), raw_dish(2, "B", parent="A"), raw_dish(3, "C", parent="B")]
        )

    async def review(db: AsyncSession) -> None:
        await _mark(db, 3, "base_dish_id")

    await _during_a_review(committed_catalog, review, lambda db: merge_dishes(db, 1, 3))
    async with AsyncSession(committed_catalog) as session:
        assert (await _dish(session, 2)).base_dish_id is None
        assert (await _dish(session, 3)).base_dish_id == 2


async def test_catalog_change_needs_read_committed(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        await conn.execution_options(isolation_level="REPEATABLE READ")
        async with AsyncSession(conn) as session:
            with pytest.raises(NoshError) as error:
                await lock_catalog(session)
    assert error.value.code == "catalog_isolation_level"


# ---------------------------------------------------------------------------
# Database rules and the migration
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "statement",
    [
        update(Dish).where(Dish.id == 1).values(spice=4),
        update(Dish).where(Dish.id == 1).values(heaviness=0),
        update(Dish).where(Dish.id == 1).values(us_familiarity=5),
        update(Dish).where(Dish.id == 1).values(base_dish_id=1),
        update(Dish).where(Dish.id == 1).values(merged_into_id=1),
        update(Dish).where(Dish.id == 1).values(name="b"),
        update(DishIngredient).values(centrality=4),
        update(DishFactMark).values(mark="checked"),
        update(DishFactMark).values(mark="source_backed", source_reference=" "),
        insert(DishFactMark).values(dish_id=1, field="taste", mark="generated"),
        insert(DishAlias).values(dish_id=1, alias="AY"),
        delete(Dish).where(Dish.id == 1),
    ],
)
async def test_database_refuses(catalog_db: AsyncSession, statement: Any) -> None:
    await _load(catalog_db, [raw_dish(1, "A", aliases=["Ay"]), raw_dish(2, "B")])
    with pytest.raises(IntegrityError):
        async with catalog_db.begin_nested():
            await catalog_db.execute(statement)


async def test_names_the_database_calls_equal_are_equal_here(db: AsyncSession) -> None:
    """Every character, so no name can pass the checks and then break a unique index."""
    rows = await db.execute(
        text(
            "SELECT chr(n) AS a, lower(chr(n)) AS b FROM generate_series(1, 1114111) AS n "
            "WHERE n NOT BETWEEN 55296 AND 57343 AND lower(chr(n)) <> chr(n)"
        )
    )
    pairs = [(row.a, row.b) for row in rows]
    assert len(pairs) > 1000
    assert [pair for pair in pairs if name_key(pair[0]) != name_key(pair[1])] == []


async def test_two_dishes_may_share_an_alias(catalog_db: AsyncSession) -> None:
    await _load(catalog_db, [raw_dish(1, "A", aliases=["X"]), raw_dish(2, "B", aliases=["x"])])
    assert await catalog_db.scalar(select(func.count()).select_from(DishAlias)) == 2


async def test_migration_downgrades_and_reapplies_with_catalog_rows(engine) -> None:
    def alembic(*arguments: str) -> None:
        result = subprocess.run(
            ["uv", "run", "--frozen", "alembic", *arguments],
            capture_output=True,
            text=True,
            env={**os.environ, "DATABASE_URL": DB_SYNC_URL},
        )
        assert result.returncode == 0, result.stderr

    # Its own connections, so none in the shared pool remember the dropped tables.
    own = create_async_engine(DB_URL)
    try:
        alembic("downgrade", "0005")
        alembic("upgrade", "head")
        async with AsyncSession(own) as session, session.begin():
            await _load(session, [raw_dish(1, "A", aliases=["Ay"]), raw_dish(2, "B", parent="A")])
            await merge_dishes(session, 1, 2)
        alembic("downgrade", "0005")
        async with own.connect() as conn:
            assert await conn.scalar(text("SELECT to_regclass('dishes')")) is None
            assert await conn.scalar(text("SELECT to_regclass('places')")) is not None
        alembic("upgrade", "head")
        async with own.connect() as conn:
            assert await conn.scalar(select(func.count()).select_from(Dish)) == 0
    finally:
        await own.dispose()
