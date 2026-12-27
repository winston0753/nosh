"""Mapping, reviewing, publishing and purging offerings against a real PostgreSQL."""

from __future__ import annotations

import asyncio
import csv
import os
import re
import subprocess
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.catalog.loading import load_release, parse_catalog_file
from app.catalog.models import Dish
from app.catalog.service import merge_dishes
from app.core.errors import NoshError
from app.menus.models import MenuItem
from app.menus.pull import read_pull
from app.menus.service import MEALME, PULLED_AS, load_menus, purge_source
from app.offerings.models import DishOffering, MenuQuestion, OfferingEvidence, Status
from app.offerings.service import (
    DecisionReport,
    MapReport,
    ReviewOffering,
    Verdict,
    answer_questions,
    decide_offerings,
    list_offerings,
    list_questions,
    map_menus,
    publish_offerings,
    published_offerings,
    unpublish_offerings,
)
from app.places.models import Cuisine, Place, PlaceCuisine, PlaceSource
from tests.catalog_samples import file_bytes
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.mapping_samples import mapping_dishes
from tests.menu_samples import line, write_store

pytestmark = pytest.mark.integration

EMPTY = text(
    "TRUNCATE menu_questions, offering_evidence, dish_offerings, menu_items, "
    "dish_fact_marks, dish_ingredients, dish_aliases, dishes, catalog_releases CASCADE"
)
TODAY = datetime.now(UTC).date()
NO_GRACE = timedelta(0)


async def _fill_catalog(db: AsyncSession) -> None:
    await db.execute(EMPTY)
    await load_release(db, parse_catalog_file(file_bytes(mapping_dishes()), "1.0"))


@pytest_asyncio.fixture
async def offering_db(db: AsyncSession) -> AsyncSession:
    """A few dishes and no menus, in the transaction ``db`` rolls back."""
    await _fill_catalog(db)
    return db


@pytest.fixture
def area(tmp_path: Path) -> Path:
    return tmp_path / "north"


async def _load(
    db: AsyncSession, area: Path, slug: str, *names: str, days_ago: int = 2, **changes: Any
) -> None:
    """Store one restaurant's menu, retrieved some days ago, with no time limit."""
    ids = {"a": "1", "b": "2"}
    retrieved_on = str(TODAY - timedelta(days=days_ago))
    lines = [line(name, **changes) for name in names]
    write_store(area, slug, ids[slug], lines, retrieved_on=retrieved_on)
    await load_menus(db, read_pull(area.parent), expires_after=None, apply=True)


async def _map(db: AsyncSession) -> MapReport:
    return await map_menus(db, apply=True)


async def _decide(db: AsyncSession, verdict: Verdict, store: str | None = None) -> DecisionReport:
    listed = await list_offerings(db, status=None, store=store)
    return await decide_offerings(db, [(o.id, o.seen, verdict) for o in listed])


async def _publish(db: AsyncSession, store: str | None = None) -> int:
    report = await publish_offerings(db, sources=[MEALME], expiry_grace=NO_GRACE, store=store)
    return report.published


async def _index(
    db: AsyncSession, sources: tuple[str, ...] = (MEALME,), expiry_grace: timedelta = NO_GRACE
) -> list[int]:
    rows = await db.execute(published_offerings(sources=sources, expiry_grace=expiry_grace))
    return sorted(row.dish_id for row in rows)


async def _offerings(db: AsyncSession, status: Status | None = None) -> list[ReviewOffering]:
    return await list_offerings(db, status=status)


async def _count(db: AsyncSession, table: type) -> int:
    return await db.scalar(select(func.count()).select_from(table)) or 0


async def _place_id(db: AsyncSession, store: str) -> uuid.UUID:
    return (
        await db.execute(select(Place.id).where(Place.metadata_[PULLED_AS].astext == store))
    ).scalar_one()


async def test_mapping_writes_pending_offerings_and_a_repeat_changes_nothing(
    offering_db: AsyncSession, area: Path
) -> None:
    # The pull's own weak match is shown to the reviewer and maps nothing.
    await _load(offering_db, area, "a", "Pad Thai", "Shrimp Pad Thai", "Cola", matched=(8, "weak"))

    dry = await map_menus(offering_db, apply=False)
    assert (dry.lines, dry.mapped.total(), dry.offerings_added) == (3, 2, 1)
    assert dict(dry.not_in_catalog) == {"cola": 1}
    assert await _count(offering_db, DishOffering) == 0

    assert await _map(offering_db) == dry
    (offering,) = await _offerings(offering_db)
    assert (offering.store, offering.dish_id, offering.status) == ("north/a", 4, "pending")
    assert [(item.name, item.method, item.protein) for item in offering.lines] == [
        ("Pad Thai", "name", None),
        ("Shrimp Pad Thai", "name", "shrimp"),
    ]
    assert {item.pull_match for item in offering.lines} == {"Hawaiian pizza (weak)"}

    again = await _map(offering_db)
    assert (again.offerings_added, again.offerings_removed) == (0, 0)
    assert (again.evidence_written, again.evidence_removed) == (0, 0)
    assert [o.id for o in await _offerings(offering_db)] == [offering.id]


async def test_only_approved_and_published_offerings_reach_the_index(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", "Mapo Tofu")
    await _map(offering_db)
    assert await _publish(offering_db) == 0  # nothing is approved
    offerings = {o.dish_id: o for o in await _offerings(offering_db)}
    decisions: list[tuple[uuid.UUID, str, Verdict]] = [
        (offerings[4].id, offerings[4].seen, "approve"),
        (offerings[7].id, offerings[7].seen, "reject"),
    ]
    assert len((await decide_offerings(offering_db, decisions)).changed) == 2
    assert await _index(offering_db) == []  # approving does not publish

    assert await _publish(offering_db) == 1
    assert await _publish(offering_db) == 0
    (row,) = await offering_db.execute(published_offerings(sources=[MEALME], expiry_grace=NO_GRACE))
    item = (await offering_db.scalars(select(MenuItem).where(MenuItem.name == "Pad Thai"))).one()
    assert (row.dish_id, row.sources) == (4, [MEALME])
    assert (row.retrieved_at, row.expires_at) == (item.retrieved_at, item.expires_at)

    repeated = await decide_offerings(offering_db, decisions)
    assert (len(repeated.unchanged), repeated.changed) == (2, [])
    assert await _index(offering_db) == [4]

    # Changing a yes to a no withdraws it.
    await _decide(offering_db, "reject")
    assert await _index(offering_db) == []
    assert await _publish(offering_db) == 0


async def test_unpublishing_keeps_the_review(offering_db: AsyncSession, area: Path) -> None:
    await _load(offering_db, area, "a", "Pad Thai")
    await _map(offering_db)
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    assert await unpublish_offerings(offering_db, store="north/a") == 1
    assert await unpublish_offerings(offering_db, store=None) == 0
    assert await _index(offering_db) == []
    assert await _publish(offering_db) == 1


async def test_no_source_may_be_published_until_the_setting_names_it(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai")
    await _map(offering_db)
    await _decide(offering_db, "approve")
    with pytest.raises(NoshError) as caught:
        await publish_offerings(offering_db, sources=[], expiry_grace=NO_GRACE, store=None)
    assert caught.value.code == "offering_no_publishable_source"
    other = await publish_offerings(
        offering_db, sources=["other"], expiry_grace=NO_GRACE, store=None
    )
    assert (other.published, other.without_usable_line) == (0, 1)

    await _publish(offering_db)
    assert await _index(offering_db) == [4]
    assert await _index(offering_db, sources=()) == []


async def test_a_menu_without_an_expiry_stays_until_a_newer_pull(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", days_ago=400)
    assert (await _map(offering_db)).expired_lines == 0
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    (row,) = await offering_db.execute(published_offerings(sources=[MEALME], expiry_grace=NO_GRACE))
    assert (row.dish_id, row.expires_at) == (4, None)

    await _load(offering_db, area, "a", "Soup")
    await _map(offering_db)
    assert await _index(offering_db) == []


async def test_one_line_without_an_expiry_keeps_an_offering(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", "Special Pad Thai")
    await _map(offering_db)
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    dated = update(MenuItem).where(MenuItem.name == "Special Pad Thai")
    for days in (30, -1):
        await offering_db.execute(dated.values(expires_at=datetime.now(UTC) + timedelta(days=days)))
        rows = await offering_db.execute(
            published_offerings(sources=[MEALME], expiry_grace=NO_GRACE)
        )
        assert [(row.dish_id, row.expires_at) for row in rows] == [(4, None)]


async def test_expired_lines_leave_the_index_at_once(offering_db: AsyncSession, area: Path) -> None:
    await _load(offering_db, area, "a", "Pad Thai")
    await _map(offering_db)
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    await offering_db.execute(update(MenuItem).values(expires_at=func.now() - timedelta(hours=1)))
    assert await _index(offering_db) == []
    assert await _index(offering_db, expiry_grace=timedelta(days=1)) == [4]

    # The review stays, so that the owner can still choose otherwise (question 25).
    report = await _map(offering_db)
    assert (report.expired_lines, report.offerings_removed) == (1, 0)
    await unpublish_offerings(offering_db, store=None)
    assert await _publish(offering_db) == 0


async def test_newer_menu_withdraws_offerings_until_mapped_and_keeps_seen_reviews(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", "Mapo Tofu", "Hawaiian Pizza", "Khao Pad")
    await _map(offering_db)
    offerings = {o.dish_id: o for o in await _offerings(offering_db)}
    await decide_offerings(
        offering_db,
        [
            (o.id, o.seen, "reject" if dish_id == 1 else "approve")
            for dish_id, o in offerings.items()
        ],
    )
    await _publish(offering_db)
    assert await _index(offering_db) == [4, 7, 8]

    # Pad thai is the same line, mapo tofu another one, and two are gone.
    await _load(offering_db, area, "a", "Pad Thai", "Pork Mapo Tofu", days_ago=1)
    assert await _index(offering_db) == []

    report = await _map(offering_db)
    assert (report.back_to_pending, report.offerings_removed) == (1, 1)
    assert await _index(offering_db) == [4]
    assert [o.dish_id for o in await _offerings(offering_db, Status.PENDING)] == [7]

    # A no is remembered when the dish comes back.
    await _load(offering_db, area, "a", "Thai Fried Rice", days_ago=0)
    await _map(offering_db)
    (back,) = await _offerings(offering_db)
    assert (back.dish_id, back.status) == (1, "rejected")


async def test_an_unseen_line_is_never_published(offering_db: AsyncSession, area: Path) -> None:
    await _load(offering_db, area, "a", "Pad Thai")
    await _map(offering_db)
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    # As if the reviewed line went and only a line nobody has seen is left.
    await offering_db.execute(update(OfferingEvidence).values(line_key="other"))
    assert await _index(offering_db) == []


async def test_decision_on_a_changed_or_removed_offering_is_refused(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", "Mapo Tofu")
    await _map(offering_db)
    listed = await _offerings(offering_db)
    await _load(offering_db, area, "a", "Pad Thai", "Beef Pad Thai", days_ago=1)

    between = await decide_offerings(offering_db, [(o.id, o.seen, "approve") for o in listed])
    assert len(between.stale) == 2  # not mapped again yet
    await _map(offering_db)
    after = await decide_offerings(offering_db, [(o.id, o.seen, "approve") for o in listed])
    assert (len(after.stale), len(after.unknown), after.changed) == (1, 1, [])
    assert {o.status for o in await _offerings(offering_db)} == {"pending"}

    (current,) = await _offerings(offering_db)
    with pytest.raises(NoshError) as caught:
        await decide_offerings(
            offering_db,
            [(current.id, current.seen, "approve"), (current.id, current.seen, "reject")],
        )
    assert caught.value.code == "review_decision_repeated"


async def test_sheet_written_before_a_merge_cannot_approve_the_other_dish(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Mapo Tofu")
    await _map(offering_db)
    (listed,) = await _offerings(offering_db)
    await merge_dishes(offering_db, 7, 4)
    await _map(offering_db)
    (moved,) = await _offerings(offering_db)
    assert (moved.id, moved.dish_id) == (listed.id, 4)

    report = await decide_offerings(offering_db, [(listed.id, listed.seen, "approve")])
    assert (report.stale, report.changed) == ([listed.id], [])
    assert (await _offerings(offering_db))[0].status == "pending"


async def test_old_sheet_does_not_reverse_a_newer_decision(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai")
    await _map(offering_db)
    (first,) = await _offerings(offering_db)
    await decide_offerings(offering_db, [(first.id, first.seen, "approve")])
    (second,) = await _offerings(offering_db)
    await decide_offerings(offering_db, [(second.id, second.seen, "reject")])

    for old in (first, second):
        report = await decide_offerings(offering_db, [(old.id, old.seen, "approve")])
        assert (report.stale, report.changed) == ([old.id], [])
    (now,) = await _offerings(offering_db)
    assert now.status == "rejected"
    # The same status, recorded at another time, is another review.
    await offering_db.execute(
        update(DishOffering).values(reviewed_at=func.now() + timedelta(minutes=1))
    )
    report = await decide_offerings(offering_db, [(now.id, now.seen, "approve")])
    assert report.stale == [now.id]
    # A sheet written now can still change it.
    assert len((await _decide(offering_db, "approve")).changed) == 1


async def test_seen_is_never_a_number_to_a_spreadsheet(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", "Fried Rice")
    await _map(offering_db)
    (offering,), (question,) = await _offerings(offering_db), await list_questions(offering_db)
    for seen in (offering.seen, question.seen):
        assert re.fullmatch("s-[0-9a-f]{16}", seen)


async def test_answered_question_can_be_listed_and_corrected(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Fried Rice")
    await _map(offering_db)
    (first,) = await list_questions(offering_db)
    assert (first.answered, first.answer) == (False, None)
    await answer_questions(offering_db, [(first.id, first.seen, 2)])
    await _map(offering_db)
    assert await list_questions(offering_db) == []

    (wrong,) = await list_questions(offering_db, answered=True)
    assert (wrong.answered, wrong.answer) == (True, (2, "Yangzhou fried rice"))
    assert wrong.lines == (("Fried Rice", None),)
    assert await list_questions(offering_db, answered=None) == [wrong]
    corrected = await answer_questions(offering_db, [(wrong.id, wrong.seen, 1)])
    assert corrected.changed == [wrong.id]
    await _map(offering_db)
    assert [o.dish_id for o in await _offerings(offering_db)] == [1]

    # Neither older sheet brings the old answer back.
    for old in (first, wrong):
        report = await answer_questions(offering_db, [(old.id, old.seen, 2)])
        assert (report.stale, report.changed) == ([old.id], [])
    (now,) = await list_questions(offering_db, answered=True)
    assert now.answer == (1, "Thai fried rice")
    await answer_questions(offering_db, [(now.id, now.seen, None)])
    (none,) = await list_questions(offering_db, answered=True)
    assert (none.answered, none.answer) == (True, None)


async def test_answer_does_not_cover_a_line_with_another_protein(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Korma", "Shrimp Korma", "Korma (Tofu)", "Pad Thai")
    await _map(offering_db)
    (question,) = await list_questions(offering_db)
    # The owner sees every line the answer is about.
    assert [name for name, _ in question.lines] == ["Korma", "Korma (Tofu)", "Shrimp Korma"]
    await answer_questions(offering_db, [(question.id, question.seen, 11)])
    report = await _map(offering_db)
    assert (report.mapped["owner"], report.lines_answer_unfit) == (1, 2)
    korma = next(o for o in await _offerings(offering_db) if o.dish_id == 11)
    assert [item.name for item in korma.lines] == ["Korma"]


async def test_answer_that_can_no_longer_be_ordered_does_not_stop_the_mapping(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Shrimp Korma", "Korma")
    await _map(offering_db)
    (question,) = await list_questions(offering_db)
    await answer_questions(offering_db, [(question.id, question.seen, 11)])
    await offering_db.execute(update(Dish).where(Dish.id == 11).values(orderable=False))
    await _map(offering_db)
    assert await _index(offering_db) == []


async def test_question_is_asked_once_and_remembered_for_that_restaurant(
    offering_db: AsyncSession, area: Path
) -> None:
    for slug in ("a", "b"):
        await _load(offering_db, area, slug, "Fried Rice", "Beef Fried Rice")
    report = await _map(offering_db)
    assert (report.lines_asked, report.open_questions, report.offerings) == (4, 2, 0)
    first, second = await list_questions(offering_db)
    assert (first.store, first.kind, second.store) == ("north/a", "fried rice", "north/b")
    assert [dish for dish, _ in first.candidates] == [1, 2, 3]
    assert [q.id for q in await list_questions(offering_db, store="north/b")] == [second.id]

    assert (await answer_questions(offering_db, [(first.id, first.seen, 2)])).changed == [first.id]
    assert (await answer_questions(offering_db, [(first.id, first.seen, 2)])).unchanged == [
        first.id
    ]
    report = await _map(offering_db)
    assert (report.mapped["owner"], report.open_questions) == (2, 1)
    (offering,) = await _offerings(offering_db, Status.PENDING)  # still to be reviewed
    assert (offering.store, offering.dish_id) == ("north/a", 2)
    assert {item.method for item in offering.lines} == {"owner"}

    # A newer menu does not ask again.
    await _load(offering_db, area, "a", "Pork Fried Rice", days_ago=1)
    assert (await _map(offering_db)).mapped["owner"] == 1
    assert len(await list_questions(offering_db)) == 1

    # "No dish fits" is an answer too.
    await answer_questions(
        offering_db, [(second.id, second.seen, None), (uuid.uuid4(), second.seen, 1)]
    )
    report = await _map(offering_db)
    assert (report.lines_answered_none, report.open_questions) == (2, 0)


async def test_answer_must_be_a_catalog_dish(offering_db: AsyncSession, area: Path) -> None:
    await _load(offering_db, area, "a", "Fried Rice")
    await _map(offering_db)
    (question,) = await list_questions(offering_db)
    with pytest.raises(NoshError) as caught:
        await answer_questions(offering_db, [(question.id, question.seen, 999)])
    assert caught.value.code == "review_dish_unusable"
    assert len(await list_questions(offering_db)) == 1


async def test_question_goes_when_the_line_does(offering_db: AsyncSession, area: Path) -> None:
    await _load(offering_db, area, "a", "Fried Rice")
    await _map(offering_db)
    await _load(offering_db, area, "a", "Pad Thai", days_ago=1)
    assert (await _map(offering_db)).questions_removed == 1
    assert await _count(offering_db, MenuQuestion) == 0


async def test_restaurants_cuisine_infers_a_dish_marked_as_inferred(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Fried Rice")
    await _load(offering_db, area, "b", "Fried Rice")
    cuisine = Cuisine(slug="thai-test", display_name="Thai")
    offering_db.add(cuisine)
    await offering_db.flush()
    offering_db.add(
        PlaceCuisine(place_id=await _place_id(offering_db, "north/a"), cuisine_id=cuisine.id)
    )
    await offering_db.flush()
    report = await _map(offering_db)
    assert (report.places_with_cuisine, report.open_questions) == (1, 1)
    (offering,) = await _offerings(offering_db)
    assert (offering.store, offering.dish_id) == ("north/a", 1)
    assert offering.lines[0].method == "inferred_from_cuisine"


async def test_one_restaurant_does_not_change_another(
    offering_db: AsyncSession, area: Path
) -> None:
    for slug in ("a", "b"):
        await _load(offering_db, area, slug, "Pad Thai")
    await _map(offering_db)
    assert len((await _decide(offering_db, "approve", "north/a")).changed) == 1
    assert [o.store for o in await _offerings(offering_db, Status.PENDING)] == ["north/b"]
    await _decide(offering_db, "approve")
    assert await _publish(offering_db, "north/a") == 1
    assert await _index(offering_db) == [4]
    for call in (
        _publish(offering_db, "north/z"),
        unpublish_offerings(offering_db, store="north/z"),
        list_offerings(offering_db, store="north/z"),
        list_questions(offering_db, store="north/z"),
    ):
        with pytest.raises(NoshError) as caught:
            await call
        assert caught.value.code == "offering_store_not_stored"


async def test_merged_dish_moves_its_offerings_and_answers(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Mapo Tofu", "Fried Rice")
    await _load(offering_db, area, "b", "Mapo Tofu", "Pad Thai")
    await _map(offering_db)
    (question,) = await list_questions(offering_db)
    await answer_questions(offering_db, [(question.id, question.seen, 3)])
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    assert await _index(offering_db) == [4, 7, 7]

    await merge_dishes(offering_db, 7, 4)
    await merge_dishes(offering_db, 3, 2)
    assert await _index(offering_db) == [4]  # until the menus are mapped again
    report = await _map(offering_db)
    assert report.moved_to_merged_dish == 2
    # Only the pad thai that b had already: nothing moved is published.
    assert await _index(offering_db) == [4]
    pending = await _offerings(offering_db, Status.PENDING)
    assert [(o.store, o.dish_id) for o in pending] == [("north/a", 4), ("north/a", 2)]
    assert (await _map(offering_db)).evidence_written == 0


@pytest.mark.parametrize("verdict", ["approve", "reject"])
async def test_offering_moved_by_a_merge_waits_for_a_new_review(
    offering_db: AsyncSession, area: Path, verdict: Verdict
) -> None:
    await _load(offering_db, area, "a", "Mapo Tofu")
    await _map(offering_db)
    await _decide(offering_db, verdict)
    await _publish(offering_db)
    (before,) = await _offerings(offering_db)
    await merge_dishes(offering_db, 7, 4)
    await _map(offering_db)

    (moved,) = await _offerings(offering_db)
    assert (moved.id, moved.dish_id) == (before.id, 4)
    assert (moved.status, moved.published) == ("pending", False)
    row = await offering_db.execute(select(DishOffering.reviewed_at, DishOffering.reviewed_lines))
    assert row.one() == (None, None)
    assert await _publish(offering_db) == 0  # not without a review
    assert await _index(offering_db) == []

    # Neither a repeated mapping nor the sheet from before the merge brings it back.
    await _map(offering_db)
    old_sheet = await decide_offerings(offering_db, [(before.id, before.seen, "approve")])
    assert old_sheet.stale == [before.id]
    assert await _publish(offering_db) == 0

    assert (await _decide(offering_db, "approve")).changed == [before.id]
    assert await _index(offering_db) == []  # approving does not publish
    assert await _publish(offering_db) == 1
    assert await _index(offering_db) == [4]


@pytest.mark.parametrize("own_review", ["approve", "reject", None])
async def test_merge_into_a_dish_the_branch_already_offers_keeps_that_review(
    offering_db: AsyncSession, area: Path, own_review: Verdict | None
) -> None:
    await _load(offering_db, area, "a", "Mapo Tofu", "Pad Thai")
    await _map(offering_db)
    listed = {o.dish_id: o for o in await _offerings(offering_db)}
    decisions: list[tuple[uuid.UUID, str, Verdict]] = [(listed[7].id, listed[7].seen, "approve")]
    if own_review is not None:
        decisions.append((listed[4].id, listed[4].seen, own_review))
    await decide_offerings(offering_db, decisions)
    await _publish(offering_db)
    own = select(DishOffering.status, DishOffering.reviewed_lines, DishOffering.published_at).where(
        DishOffering.id == listed[4].id
    )
    review = (await offering_db.execute(own)).one()
    before = {o.dish_id: o for o in await _offerings(offering_db)}[4]
    await merge_dishes(offering_db, 7, 4)
    await _map(offering_db)

    (left,) = await _offerings(offering_db)
    assert left.id == listed[4].id
    assert (await offering_db.execute(own)).one() == review
    assert [item.name for item in left.lines] == ["Mapo Tofu", "Pad Thai"]
    await _publish(offering_db)
    assert await _index(offering_db) == ([4] if own_review == "approve" else [])

    # What a sheet showed before the moved line joined is out of date.
    changed_mind: Verdict = "approve" if own_review == "reject" else "reject"
    old_sheet = await decide_offerings(offering_db, [(left.id, before.seen, changed_mind)])
    assert (old_sheet.stale, old_sheet.changed) == ([left.id], [])


async def test_line_joined_by_a_merge_publishes_nothing_until_it_is_reviewed(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Mapo Tofu", "Pad Thai")
    await _map(offering_db)
    await _decide(offering_db, "approve")
    await _publish(offering_db)
    await merge_dishes(offering_db, 7, 4)
    await _map(offering_db)
    assert await _index(offering_db) == [4]

    # Without the line its own review saw, the offering has only the joined one.
    reviewed = MenuItem.name == "Pad Thai"
    await offering_db.execute(
        update(MenuItem).where(reviewed).values(expires_at=datetime.now(UTC) - timedelta(days=1))
    )
    assert await _index(offering_db) == []
    await offering_db.execute(delete(MenuItem).where(reviewed))
    assert (await _map(offering_db)).back_to_pending == 1
    (left,) = await _offerings(offering_db)
    assert (left.status, left.published) == ("pending", False)

    await _decide(offering_db, "approve")
    await _publish(offering_db)
    assert await _index(offering_db) == [4]


async def test_merge_into_an_old_rejection_asks_the_owner_again(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", days_ago=3)
    await _map(offering_db)
    await _decide(offering_db, "reject")
    (rejected,) = await _offerings(offering_db)
    # The rejected line leaves the menu, and another dish is approved.
    await _load(offering_db, area, "a", "Mapo Tofu")
    await _map(offering_db)
    (approved,) = (o for o in await _offerings(offering_db) if o.dish_id == 7)
    await decide_offerings(offering_db, [(approved.id, approved.seen, "approve")])
    await _publish(offering_db)
    await merge_dishes(offering_db, 7, 4)
    assert (await _map(offering_db)).back_to_pending == 1

    # The "no" was about a line that is gone, so it does not answer for this one.
    (left,) = await _offerings(offering_db, Status.PENDING)
    assert (left.id, left.dish_id, left.published) == (rejected.id, 4, False)
    assert [item.name for item in left.lines] == ["Mapo Tofu"]
    assert len(await _offerings(offering_db)) == 1
    row = await offering_db.execute(select(DishOffering.reviewed_at, DishOffering.reviewed_lines))
    assert row.one() == (None, None)
    assert await _publish(offering_db) == 0

    # A new "no" about the line that is there now stands.
    await _decide(offering_db, "reject")
    assert (await _map(offering_db)).back_to_pending == 0
    assert [o.status for o in await _offerings(offering_db)] == ["rejected"]


async def test_purge_removes_what_was_built_from_the_source(
    offering_db: AsyncSession, area: Path
) -> None:
    for slug in ("a", "b"):
        await _load(offering_db, area, slug, "Pad Thai", "Mapo Tofu", "Fried Rice")
    # Another source also lists pad thai at a, on a line of its own.
    place_id = await _place_id(offering_db, "north/a")
    other = PlaceSource(place_id=place_id, provider="other", provider_place_id="x")
    offering_db.add(other)
    await offering_db.flush()
    offering_db.add(
        MenuItem(
            place_source_id=other.id,
            source="other",
            name="Pad Thai",
            retrieved_at=datetime.now(UTC) - timedelta(days=1),
            expires_at=datetime.now(UTC) + timedelta(days=1),
        )
    )
    await offering_db.flush()
    await _map(offering_db)
    questions = await list_questions(offering_db)
    await answer_questions(offering_db, [(q.id, q.seen, 1) for q in questions])
    await _map(offering_db)
    await _decide(offering_db, "approve")
    await publish_offerings(
        offering_db, sources=[MEALME, "other"], expiry_grace=NO_GRACE, store=None
    )

    one = await purge_source(offering_db, MEALME, apply=False, store="north/b")
    assert (one.offerings, one.menu_questions) == (3, 1)
    dry = await purge_source(offering_db, MEALME, apply=False)
    assert (dry.offerings, dry.menu_questions) == (5, 1)
    assert await _count(offering_db, DishOffering) == 6

    assert await purge_source(offering_db, MEALME, apply=True) == dry
    assert await _index(offering_db, sources=(MEALME,)) == []
    assert await _index(offering_db, sources=(MEALME, "other")) == [4]
    left = (await offering_db.scalars(select(DishOffering))).all()
    assert [(o.place_id, o.dish_id) for o in left] == [(place_id, 4)]
    assert await _count(offering_db, OfferingEvidence) == 1
    assert await _count(offering_db, Dish) == len(mapping_dishes())


async def test_purge_before_mapping_again_removes_offerings_without_a_line(
    offering_db: AsyncSession, area: Path
) -> None:
    await _load(offering_db, area, "a", "Pad Thai", "Mapo Tofu")
    await _map(offering_db)
    await _decide(offering_db, "reject")
    await _load(offering_db, area, "a", "Pad Thai", days_ago=1)
    assert (await purge_source(offering_db, MEALME, apply=True)).offerings == 2
    assert await _count(offering_db, DishOffering) == 0


async def test_database_rules(offering_db: AsyncSession, area: Path) -> None:
    await _load(offering_db, area, "a", "Pad Thai")
    await _map(offering_db)
    place_id = await _place_id(offering_db, "north/a")
    now = datetime.now(UTC)
    for bad in (
        DishOffering(place_id=place_id, dish_id=4),  # twice at one branch
        DishOffering(place_id=place_id, dish_id=999),
        DishOffering(place_id=place_id, dish_id=1, status="maybe"),
        DishOffering(place_id=place_id, dish_id=1, status="approved"),  # reviewed when?
        DishOffering(place_id=place_id, dish_id=1, published_at=now),
        MenuQuestion(place_id=place_id, kind="x", candidate_dish_ids=[], dish_id=1),
    ):
        with pytest.raises(IntegrityError):
            async with offering_db.begin_nested():
                offering_db.add(bad)
    with pytest.raises(IntegrityError):  # a dish with offerings cannot vanish
        async with offering_db.begin_nested():
            await offering_db.execute(delete(Dish).where(Dish.id == 4))


# ---------------------------------------------------------------------------
# Committed data: the jobs, two at a time, and the migration
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def committed(engine: AsyncEngine, area: Path) -> AsyncIterator[AsyncEngine]:
    """One mapped-to-be menu that several connections can see.  Removed afterwards."""
    async with AsyncSession(engine) as session, session.begin():
        await _fill_catalog(session)
        await _load(session, area, "a", "Pad Thai", "=Fried Rice")
    yield engine
    async with AsyncSession(engine) as session, session.begin():
        await purge_source(session, MEALME, apply=True)
        await session.execute(EMPTY)


async def test_two_mappings_at_once_write_each_offering_once(committed: AsyncEngine) -> None:
    async def run() -> MapReport:
        async with AsyncSession(committed) as session, session.begin():
            return await map_menus(session, apply=True)

    reports = await asyncio.gather(run(), run())
    assert sorted(report.offerings_added for report in reports) == [0, 1]
    assert sorted(report.questions_added for report in reports) == [0, 1]


async def test_mapping_waits_for_a_merge_and_keeps_the_offering(committed: AsyncEngine) -> None:
    async with AsyncSession(committed) as session, session.begin():
        await _map(session)
        await _decide(session, "approve")

    async def run() -> MapReport:
        async with AsyncSession(committed) as session, session.begin():
            return await _map(session)

    async with AsyncSession(committed) as merging, merging.begin():
        await merge_dishes(merging, 4, 8)
        mapping = asyncio.create_task(run())
        done, _ = await asyncio.wait({mapping}, timeout=1)
        assert not done  # a merge halfway through a mapping could lose the offering
    assert (await mapping).moved_to_merged_dish == 1
    async with AsyncSession(committed) as session:
        (offering,) = await _offerings(session)
        assert (offering.dish_id, offering.status) == (8, "pending")


def _run(module: str, *arguments: str, **environment: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["uv", "run", "--frozen", "python", "-m", module, *arguments],
        capture_output=True,
        text=True,
        env={
            **os.environ,
            "DATABASE_URL": DB_URL,
            "OFFERING_PUBLISHABLE_SOURCES": "",
            **environment,
        },
    )


def _fill(sheet: Path, column: str, value: str) -> list[dict[str, str]]:
    with sheet.open(newline="", encoding="utf-8-sig") as file:
        rows = list(csv.DictReader(file))
    with sheet.open("w", newline="", encoding="utf-8-sig") as file:
        writer = csv.DictWriter(file, rows[0])
        writer.writeheader()
        writer.writerows({**row, column: value} for row in rows)
    return rows


async def test_jobs_take_a_menu_to_the_published_index(
    committed: AsyncEngine, tmp_path: Path
) -> None:
    review = "jobs.review_offerings.review"

    async def index() -> list[int]:
        async with AsyncSession(committed) as session:
            return await _index(session)

    def ok(module: str, *arguments: str, **environment: str) -> str:
        result = _run(module, *arguments, **environment)
        assert result.returncode == 0, result.stderr
        return result.stdout

    assert "Dry run: nothing was written" in ok("jobs.map_menus.mapper")
    async with AsyncSession(committed) as session:
        assert await _count(session, DishOffering) == 0
    assert "added, waiting for review: 1" in ok("jobs.map_menus.mapper", "--apply")

    questions = tmp_path / "questions.csv"
    ok(review, "questions", str(questions))
    assert [row["kind"] for row in _fill(questions, "answer", "1")] == ["fried rice"]
    ok(review, "answer", str(questions), "--apply")
    answered = tmp_path / "answered.csv"
    ok(review, "questions", str(answered), "--status", "answered")
    (row,) = _fill(answered, "answer", "2")
    assert (row["menu_lines"], row["current_answer"]) == ("'=Fried Rice", "1 Thai fried rice")
    ok(review, "answer", str(answered))
    ok("jobs.map_menus.mapper", "--apply")

    sheet = tmp_path / "offerings.csv"
    ok(review, "offerings", str(sheet))
    rows = _fill(sheet, "decision", "approve")
    # A menu line cannot run as a spreadsheet formula.
    assert sorted(row["menu_lines"] for row in rows) == ["'=Fried Rice", "Pad Thai"]
    again = _run(review, "offerings", str(sheet))
    assert again.returncode == 1  # a filled sheet is not overwritten
    assert "Dry run: nothing was written" in ok(review, "decide", str(sheet))
    assert "Recorded: 2" in ok(review, "decide", str(sheet), "--apply")

    refused = _run(review, "publish", "--all", "--apply")
    assert refused.returncode == 1
    assert "offering_no_publishable_source" in refused.stderr
    allowed = {"OFFERING_PUBLISHABLE_SOURCES": MEALME}
    ok(review, "publish", "--all", **allowed)
    assert await index() == []
    assert "Published: 2" in ok(review, "publish", "--store", "north/a", "--apply", **allowed)
    assert await index() == [1, 4]
    assert "Withdrawn: 2" in ok(review, "unpublish", "--all", "--apply")
    assert await index() == []

    _fill(sheet, "decision", "maybe")
    bad = _run(review, "decide", str(sheet), "--apply")
    assert bad.returncode == 1
    assert "Nothing was changed. review_sheet_invalid" in bad.stderr
    assert "Traceback" not in bad.stderr


async def test_migration_downgrades_and_reapplies_with_offering_rows(
    committed: AsyncEngine,
) -> None:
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
        async with AsyncSession(own) as session, session.begin():
            await _map(session)
            items = await _count(session, MenuItem)
        alembic("downgrade", "0007")
        async with own.connect() as conn:
            for table in ("dish_offerings", "offering_evidence", "menu_questions"):
                assert await conn.scalar(select(func.to_regclass(table))) is None
            assert await conn.scalar(select(func.count()).select_from(MenuItem)) == items
        alembic("upgrade", "head")
        async with AsyncSession(own) as session, session.begin():
            assert await _count(session, DishOffering) == 0
            assert (await _map(session)).offerings_added == 1
    finally:
        alembic("upgrade", "head")
        await own.dispose()
