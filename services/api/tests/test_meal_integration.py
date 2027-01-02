"""After-meal answers against a real PostgreSQL (D033, D036, D038, D064, D068)."""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import Table, delete, func, insert, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.catalog.models import DishAlias
from app.catalog.service import merge_dishes
from app.meals.answers import list_paused, resume_offerings
from app.meals.models import DishExperience, DishExperienceEvent
from app.meals.schemas import Correction, MealCreate
from app.meals.service import answer_enjoyment, confirm_meal, correct_meal
from app.menus.service import MEALME, purge_source
from app.offerings.models import DishOffering
from app.offerings.service import unpublish_offerings
from app.places.models import UserPlaceState
from app.places.service import load_fixture_data
from app.suggestions.models import Proposal, ProposalResponse, SuggestionSession
from app.users.models import UserLovedDish
from app.visits.models import Visit
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.dish_samples import AREA, KEY, User, add_place, error_of, fill_area, publish

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("publishable")]

MEALS = (DishExperience.__table__, DishExperienceEvent.__table__)


def _day(number: int) -> str:
    return f"2030-01-{number:02}#lunch"


async def _picked(
    db: AsyncSession,
    user_id: uuid.UUID,
    place_id: uuid.UUID,
    dish_id: int,
    key: str = KEY,
    earlier: str | None = None,
) -> uuid.UUID:
    """A dish pick with a Go, whatever the policy would choose.

    ``earlier`` is what became of the pick before it: another or superseded.
    """
    session = SuggestionSession(
        user_id=user_id,
        meal_window_key=key,
        schedule_version=1,
        anchor_source="area",
        state="accepted",
        policy_version="dish_v1",
        area=AREA,
    )
    db.add(session)
    await db.flush()

    async def propose(number: int, response: str | None) -> Proposal:
        gone = datetime.now(UTC) if response is None else None
        proposal = Proposal(
            suggestion_session_id=session.id,
            place_id=place_id,
            dish_id=dish_id,
            pick_kind="familiar",
            sequence_number=number,
            total_score=1,
            score_components={},
            candidate_snapshot={"is_new": True, "like_dish_id": None, "shared_ingredients": []},
            superseded_at=gone,
            superseded_reason=gone and "closed",
        )
        db.add(proposal)
        await db.flush()
        if response is not None:
            db.add(
                ProposalResponse(
                    proposal_id=proposal.id,
                    user_id=user_id,
                    response=response,
                    client_event_id=str(uuid.uuid4()),
                )
            )
        return proposal

    if earlier is not None:
        await propose(1, None if earlier == "superseded" else earlier)
    pick = await propose(1 if earlier is None else 2, "go")
    await db.commit()
    return pick.id


async def _eat(user: User, pick: uuid.UUID, enjoyed: Any = ..., **answer: Any) -> dict[str, Any]:
    body = {"proposal_id": str(pick), "outcome": "ate_pick", **answer}
    meal = await user.ok("POST", "/meals", json=body)
    if enjoyed is not ...:
        meal = await user.ok("POST", f"/meals/{meal['id']}/enjoyment", json={"enjoyed": enjoyed})
    return meal


async def _correct(user: User, meal: dict[str, Any], **answer: Any) -> dict[str, Any]:
    body = {"key": str(uuid.uuid4()), "outcome": "ate_pick", "enjoyed": None, **answer}
    return await user.ok("POST", f"/meals/{meal['id']}/corrections", json=body)


async def _journal(user: User) -> list[dict[str, Any]]:
    response = await user.call("GET", "/meals")
    assert response.status_code == 200, response.text
    meals: list[dict[str, Any]] = response.json()
    return meals


async def _count(db: AsyncSession, table: Any) -> int:
    return await db.scalar(select(func.count()).select_from(table)) or 0


# ---------------------------------------------------------------------------
# Confirming
# ---------------------------------------------------------------------------


async def test_a_meal_from_go_to_the_journal(user: User, db: AsyncSession) -> None:
    places = await fill_area(db)
    await user.onboard(2)
    session = await user.open()
    pick = session["current_proposal"]
    assert (await user.call("GET", "/meals/pending")).json() == []
    await user.respond(pick, "go")
    (waiting,) = (await user.call("GET", "/meals/pending")).json()
    dish = waiting["dish"]
    assert (dish["id"], dish["name"]) == (2, "Pork pasta")
    where = {
        "proposal_id": pick["id"],
        "session_id": session["id"],
        "meal_window_key": KEY,
        "place_id": str(places[2]),
        "place_name": "Store s2",
    }
    assert waiting == {**where, "address": "1 Invented St", "dish": dish}

    body = {"proposal_id": pick["id"], "outcome": "ate_pick"}
    first = await user.call("POST", "/meals", json=body)
    meal = first.json()
    assert (first.status_code, {**meal, "id": None, "confirmed_at": None}) == (
        201,
        {
            **where,
            "id": None,
            "outcome": "ate_pick",
            "dish": dish,
            "dish_name": "Pork pasta",
            "enjoyment_answered": False,
            "enjoyed": None,
            "is_new": False,  # pinned
            "is_first_pick": True,
            "corrected": False,
            "confirmed_at": None,
        },
    )
    assert (await user.call("GET", "/meals/pending")).json() == []

    # A repeat changes nothing, even with another answer or a dish nobody knows.
    for other in ({}, {"outcome": "didnt_go"}, {"outcome": "ate_other", "dish_id": 999}):
        again = await user.call("POST", "/meals", json={**body, **other})
        assert (again.status_code, again.json()) == (200, meal)
    assert await _journal(user) == [meal]

    # Restaurant history is not touched (D036).
    assert (await _count(db, Visit), await _count(db, UserPlaceState)) == (0, 0)


@pytest.mark.parametrize(
    ("answer", "field"),
    [
        ({"outcome": "ate_pick", "dish_id": 1}, None),
        ({"outcome": "ate_pick", "dish_name": "Soup"}, None),
        ({"outcome": "didnt_go", "dish_id": 1}, None),
        ({"outcome": "ate_other"}, None),
        ({"outcome": "ate_other", "dish_id": 1, "dish_name": "Soup"}, None),
        ({"outcome": "ate_other", "dish_id": 999}, "dish_id"),
        ({"outcome": "ate_other", "dish_id": 2**40}, "dish_id"),
        ({"outcome": "ate_other", "dish_name": "  "}, "dish_name"),
        ({"outcome": "ate_other", "dish_name": "x" * 121}, "dish_name"),
        ({"outcome": "ate_other", "dish_name": "So\0up"}, "dish_name"),
        ({"outcome": "ate_other", "dish_name": "So\nup"}, "dish_name"),
        ({"outcome": "ate_other", "dish_name": "\u200b \u00ad"}, "dish_name"),
        ({"outcome": "ate_something"}, "outcome"),
    ],
)
async def test_answers_that_make_no_sense_are_refused(
    user: User, db: AsyncSession, answer: dict[str, Any], field: str | None
) -> None:
    pick = await _picked(db, user.id, await add_place(db, "a"), 2)
    refused = await user.call("POST", "/meals", json={"proposal_id": str(pick), **answer})
    assert error_of(refused) == (422, "validation_error", field)
    assert await _count(db, DishExperience) == 0


async def test_half_an_emoji_is_refused(user: User, db: AsyncSession) -> None:
    pick = await _picked(db, user.id, await add_place(db, "a"), 2)
    sent = json.dumps({"proposal_id": str(pick), "outcome": "ate_other", "dish_name": "\ud83c"})
    refused = await user.call("POST", "/meals", content=sent)
    assert error_of(refused) == (422, "validation_error", "dish_name")


async def test_only_your_own_dish_pick_with_a_go_can_be_answered(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    await fill_area(db)
    await load_fixture_data(db)
    first = (await user.open())["current_proposal"]
    skipped = (await user.open(_day(10)))["current_proposal"]
    await user.respond(skipped, "not_today")
    here = {"latitude": 37.759, "longitude": -122.419}
    body = {"meal_window_key": _day(11), "location": here}
    restaurant = (await user.ok("POST", "/suggestion-sessions", json=body))["current_proposal"]
    await user.respond(restaurant, "go")

    stranger = User(http)
    unknown = {"id": str(uuid.uuid4())}
    for who, proposal, expected in [
        (user, first, (422, "proposal_not_accepted")),
        (user, skipped, (422, "proposal_not_accepted")),
        (user, restaurant, (422, "restaurant_proposal")),
        (user, unknown, (404, "not_found")),
        (stranger, first, (403, "forbidden")),
    ]:
        body = {"proposal_id": proposal["id"], "outcome": "ate_pick"}
        assert error_of(await who.call("POST", "/meals", json=body))[:2] == expected
        path = f"/meals/options?proposal_id={proposal['id']}"
        assert error_of(await who.call("GET", path))[:2] == expected
    assert (await user.call("GET", "/meals/pending")).json() == []

    await user.respond(first, "go")
    meal = await _eat(user, uuid.UUID(first["id"]))
    correction = {"key": str(uuid.uuid4()), "outcome": "didnt_go", "enjoyed": None}
    for who, id_, status in [(stranger, meal["id"], 403), (user, unknown["id"], 404)]:
        for path, sent in [("enjoyment", {"enjoyed": True}), ("corrections", correction)]:
            refused = await who.call("POST", f"/meals/{id_}/{path}", json=sent)
            assert refused.status_code == status
    assert await _journal(user) == [meal]
    assert await _journal(stranger) == []
    assert (await http.get("/v1/meals")).status_code == 401


async def test_a_dish_pick_is_not_a_restaurant_visit(user: User, db: AsyncSession) -> None:
    place = await add_place(db, "a")
    pick = await _picked(db, user.id, place, 2)
    body = {
        "place_id": str(place),
        "proposal_id": str(pick),
        "visited_at": "2030-01-09T20:00:00Z",
        "rating": "positive",
    }
    refused = await user.call("POST", "/visits", json=body)
    assert error_of(refused)[:2] == (422, "dish_proposal")
    assert (await _count(db, Visit), await _count(db, UserPlaceState)) == (0, 0)


async def test_a_typed_name_becomes_the_one_dish_it_names(user: User, db: AsyncSession) -> None:
    place = await add_place(db, "a")
    await db.execute(
        insert(DishAlias),
        [
            {"dish_id": 5, "alias": "Bowl"},
            {"dish_id": 6, "alias": "bowl"},
            {"dish_id": 5, "alias": "Tomato Pasta"},
            {"dish_id": 5, "alias": "Chef's bowl"},
        ],
    )
    typed = [
        ("  noodle   SOUP ", "ate_other", 5, "Noodle soup"),
        ("CRÈME pasta", "ate_pick", 2, "Pork pasta"),  # the pick's alias
        ("tomato pasta", "ate_other", 4, "Tomato pasta"),  # a name before an alias
        ("bowl", "ate_other", None, "bowl"),  # two dishes
        ("Chef\u2019s bowl", "ate_other", 5, "Noodle soup"),  # as an iPhone types it
        (" Grandma's  Stew", "ate_other", None, "Grandma's Stew"),
        ("x" * 120, "ate_other", None, "x" * 120),
    ]
    for day, (words, outcome, dish_id, shown) in enumerate(typed, start=1):
        pick = await _picked(db, user.id, place, 2, _day(day))
        meal = await _eat(user, pick, outcome="ate_other", dish_name=words)
        dish = meal["dish"] and meal["dish"]["id"]
        assert (meal["outcome"], dish, meal["dish_name"]) == (outcome, dish_id, shown)
    # The pick itself, chosen from the list.
    pick = await _picked(db, user.id, place, 2, _day(20))
    assert (await _eat(user, pick, outcome="ate_other", dish_id=2))["outcome"] == "ate_pick"


# ---------------------------------------------------------------------------
# Enjoyment and corrections
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("enjoyed", [True, False, None])
async def test_the_first_answer_about_enjoyment_stays(
    user: User, db: AsyncSession, enjoyed: bool | None
) -> None:
    pick = await _picked(db, user.id, await add_place(db, "a"), 2)
    before = await _eat(user, pick)
    path = f"/meals/{before['id']}/enjoyment"
    assert error_of(await user.call("POST", path, json={})) == (422, "validation_error", "enjoyed")
    for sent in (enjoyed, True, False, None):
        meal = await user.ok("POST", path, json={"enjoyed": sent})
        assert meal == {**before, "enjoyment_answered": True, "enjoyed": enjoyed}
    assert await _count(db, DishExperienceEvent) == 1


async def test_sending_everything_again_changes_nothing(user: User, db: AsyncSession) -> None:
    """The app repeats an answer whose reply was lost, and then the next one (D078)."""
    pick = await _picked(db, user.id, await add_place(db, "a"), 2)
    body = {"proposal_id": str(pick), "outcome": "ate_pick"}
    replies = []
    for _ in range(2):
        meal = (await user.call("POST", "/meals", json=body)).json()
        replies.append(
            await user.ok("POST", f"/meals/{meal['id']}/enjoyment", json={"enjoyed": True})
        )
        replies.append((await user.call("POST", "/meals", json=body)).json())
    assert all(reply == replies[0] for reply in replies)
    assert replies[0]["enjoyed"] is True
    assert (await _count(db, DishExperience), await _count(db, DishExperienceEvent)) == (1, 1)


async def test_nothing_eaten_cannot_be_enjoyed(user: User, db: AsyncSession) -> None:
    meal = await _eat(
        user, await _picked(db, user.id, await add_place(db, "a"), 2), outcome="didnt_go"
    )
    assert (meal["dish"], meal["dish_name"], meal["is_new"], meal["is_first_pick"]) == (
        None,
        None,
        False,
        False,
    )
    refused = await user.call("POST", f"/meals/{meal['id']}/enjoyment", json={"enjoyed": None})
    assert error_of(refused)[:2] == (422, "invalid_state_transition")
    refused = await user.call(
        "POST",
        f"/meals/{meal['id']}/corrections",
        json={"key": str(uuid.uuid4()), "outcome": "didnt_go", "enjoyed": True},
    )
    assert error_of(refused) == (422, "validation_error", None)
    assert await _count(db, DishExperienceEvent) == 0


async def test_corrections_are_appended_once_and_only_if_they_change_something(
    user: User, db: AsyncSession
) -> None:
    pick = await _picked(db, user.id, await add_place(db, "a"), 2)
    eaten = await _eat(user, pick, True)
    # One that changes nothing is remembered: its late repeat must not undo a newer one.
    same = str(uuid.uuid4())
    unchanged = await _correct(user, eaten, key=same, outcome="ate_other", dish_id=2, enjoyed=True)
    assert unchanged == {**eaten, "corrected": True}

    key = str(uuid.uuid4())
    other = await _correct(user, eaten, key=key, outcome="ate_other", dish_id=5, enjoyed=False)
    assert (other["dish"]["id"], other["enjoyed"], other["corrected"]) == (5, False, True)
    assert not other["is_first_pick"]
    assert await _correct(user, eaten, key=same, enjoyed=True) == other
    # The same key again, also after a later correction and with another answer.
    assert await _correct(user, eaten, key=key, outcome="didnt_go") == other
    retracted = await _correct(user, eaten, outcome="didnt_go")
    assert (retracted["outcome"], retracted["dish"], retracted["enjoyment_answered"]) == (
        "didnt_go",
        None,
        False,
    )
    assert await _correct(user, eaten, key=key, outcome="ate_pick") == retracted
    back = await _correct(user, eaten, outcome="ate_other", dish_name="Stew")
    assert (back["dish_name"], back["enjoyment_answered"], back["enjoyed"]) == ("Stew", True, None)
    assert (back["id"], back["confirmed_at"]) == (eaten["id"], eaten["confirmed_at"])
    path = f"/meals/{eaten['id']}/enjoyment"
    assert await user.ok("POST", path, json={"enjoyed": True}) == back

    # The first answer is as it was, and so is every event.
    (first,) = await db.scalars(select(DishExperience).execution_options(populate_existing=True))
    assert (first.outcome, first.dish_id, first.dish_name) == ("ate_pick", 2, None)
    events = await db.execute(
        select(
            DishExperienceEvent.sequence,
            DishExperienceEvent.kind,
            DishExperienceEvent.dish_id,
            DishExperienceEvent.dish_name,
            DishExperienceEvent.enjoyed,
        ).order_by(DishExperienceEvent.sequence)
    )
    assert [tuple(event) for event in events] == [
        (1, "enjoyment", 2, None, True),
        (2, "correction", 2, None, True),
        (3, "correction", 5, None, False),
        (4, "correction", None, None, None),
        (5, "correction", None, "Stew", None),
    ]


# ---------------------------------------------------------------------------
# New dishes and first picks
# ---------------------------------------------------------------------------


async def _new(user: User) -> list[bool]:
    """``is_new`` of every meal, the oldest first."""
    return [meal["is_new"] for meal in reversed(await _journal(user))]


async def test_a_correction_decides_again_what_was_new(user: User, db: AsyncSession) -> None:
    place = await add_place(db, "a")
    one, two, three = [
        await _eat(user, await _picked(db, user.id, place, dish_id, _day(day)))
        for day, dish_id in enumerate((2, 2, 5), start=1)
    ]
    assert await _new(user) == [True, False, True]
    # The first was something else, so the second is now the first of its dish.
    await _correct(user, one, outcome="ate_other", dish_id=5)
    assert await _new(user) == [True, True, False]
    await _correct(user, one, outcome="didnt_go")
    assert await _new(user) == [False, True, True]
    await _correct(user, one, enjoyed=False)  # Enjoyment has no part in it (D033).
    assert await _new(user) == [True, False, True]
    await _correct(user, three, outcome="ate_other", dish_name="Stew")
    await _correct(user, two, outcome="ate_other", dish_name="STEW")
    assert await _new(user) == [True, True, False]


async def test_new_goes_by_the_order_of_confirming(user: User, db: AsyncSession) -> None:
    place = await add_place(db, "a")
    monday, tuesday = [await _picked(db, user.id, place, 2, _day(day)) for day in (7, 8)]
    assert (await _eat(user, tuesday))["is_new"]
    assert not (await _eat(user, monday))["is_new"]
    assert await _new(user) == [False, True]


async def test_a_pin_counts_only_if_it_was_there_at_the_first_answer(
    user: User, db: AsyncSession
) -> None:
    place = await add_place(db, "a")
    pinned = await _eat(user, await _picked(db, user.id, place, 1, _day(1)))
    new = await _eat(user, await _picked(db, user.id, place, 2, _day(2)))
    assert await _new(user) == [False, True]

    # Pins that come later change nothing, for a corrected dish either.
    await user.onboard(1, 2, 5)
    await db.execute(
        update(UserLovedDish)
        .where(UserLovedDish.dish_id.in_([2, 5]))
        .values(created_at=func.clock_timestamp())
    )
    assert await _new(user) == [False, True]
    await _correct(user, new, outcome="ate_other", dish_id=5)
    assert await _new(user) == [False, True]
    await _correct(user, new, outcome="ate_other", dish_id=1)
    assert await _new(user) == [False, False]

    # Neither does a pin that is gone, even after correcting there and back.
    await user.onboard()
    await _correct(user, pinned, outcome="ate_other", dish_id=6)
    assert await _new(user) == [True, False]
    await _correct(user, pinned)
    assert await _new(user) == [False, False]


async def test_first_pick_means_that_no_earlier_pick_was_answered(
    user: User, db: AsyncSession
) -> None:
    place = await add_place(db, "a")
    for day, (earlier, expected) in enumerate(
        [(None, True), ("superseded", True), ("another", False)], start=1
    ):
        pick = await _picked(db, user.id, place, 2, _day(day), earlier)
        meal = await _eat(user, pick)
        assert meal["is_first_pick"] == expected
        assert not (await _correct(user, meal, outcome="ate_other", dish_id=5))["is_first_pick"]


async def test_a_catalog_merge_counts_a_meal_as_the_merged_dish(
    user: User, db: AsyncSession
) -> None:
    place = await add_place(db, "a")
    for day, dish_id in enumerate((2, 3), start=1):
        await _eat(user, await _picked(db, user.id, place, dish_id, _day(day)), True)
    await _picked(db, user.id, place, 3, _day(3))
    assert await _new(user) == [True, True]
    await merge_dishes(db, 3, 2)
    later, first = await _journal(user)
    assert [meal["dish"]["id"] for meal in (first, later)] == [2, 2]
    assert await _new(user) == [True, False]
    (waiting,) = (await user.call("GET", "/meals/pending")).json()
    assert waiting["dish"]["id"] == 2
    # Naming the old dish again names the merged one, which was the pick.
    again = await _correct(user, later, outcome="ate_other", dish_id=3, enjoyed=True)
    assert (again["outcome"], again["dish"]["id"]) == ("ate_pick", 2)


# ---------------------------------------------------------------------------
# Lists
# ---------------------------------------------------------------------------


async def test_the_journal_pages_from_the_newest_meal(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    place = await add_place(db, "a")
    keys = [_day(8), _day(9), "2030-01-09#dinner", _day(10)]
    for key in (keys[2], keys[0], keys[3], keys[1]):
        await _eat(user, await _picked(db, user.id, place, 2, key))
    meals = await _journal(user)
    assert [meal["meal_window_key"] for meal in meals] == keys[::-1]

    paged, cursor = [], None
    while page := (
        await user.call(
            "GET", "/meals", params={"limit": 3, **({"cursor": cursor} if cursor else {})}
        )
    ).json():
        paged += page
        cursor = page[-1]["id"]
    assert paged == meals
    refused = await User(http).call("GET", "/meals", params={"cursor": cursor})
    assert refused.status_code == 404
    assert (await user.call("GET", "/meals", params={"limit": 0})).status_code == 422


async def test_pending_meals_come_newest_first(user: User, db: AsyncSession) -> None:
    place = await add_place(db, "a")
    keys = [_day(8), _day(9), "2030-01-09#dinner"]
    for key in (keys[1], keys[2], keys[0]):
        await _picked(db, user.id, place, 2, key, "another")
    pending = (await user.call("GET", "/meals/pending")).json()
    assert [meal["meal_window_key"] for meal in pending] == keys[::-1]


async def test_options_are_the_other_dishes_published_there(user: User, db: AsyncSession) -> None:
    place = await add_place(db, "a")
    for dish_id in (6, 2, 5, 4):
        await publish(db, place, dish_id, (f"Menu {dish_id}", None, 1200))
    await publish(db, await add_place(db, "b"), 3, ("Menu", None, 1200))
    path = f"/meals/options?proposal_id={await _picked(db, user.id, place, 2)}"
    found = (await user.ok("GET", path))["dishes"]
    assert [dish["name"] for dish in found] == ["Noodle soup", "Rice bowl", "Tomato pasta"]
    await unpublish_offerings(db, store=None)
    assert await user.ok("GET", path) == {"dishes": []}


# ---------------------------------------------------------------------------
# What meals do to suggestions
# ---------------------------------------------------------------------------


async def _offered(user: User, key: str) -> int | None:
    """The first dish of a meal, or None."""
    pick = (await user.open(key))["current_proposal"]
    return pick and pick["dish"]["id"]


async def test_meals_reach_the_policy(user: User, db: AsyncSession) -> None:
    here, elsewhere = await add_place(db, "a"), await add_place(db, "b")
    await publish(db, here, 2, ("Menu", None, 1200))
    await _eat(user, await _picked(db, user.id, here, 2, _day(1)), None)
    # Eaten, so it rests for seven days.  A skipped question says nothing more.
    assert await _offered(user, _day(7)) is None
    assert await _offered(user, _day(8)) == 2
    card = (await user.open(_day(8)))["current_proposal"]["dish"]
    assert not card["is_new"]

    # Not enjoyed: never again here, and three months elsewhere.
    (meal,) = await _journal(user)
    await _correct(user, meal, enjoyed=False)
    assert await _offered(user, "2030-06-03#lunch") is None
    await publish(db, elsewhere, 2, ("Menu", None, 1200))
    assert await _offered(user, "2030-03-29#lunch") is None
    offered = (await user.open("2030-04-01#lunch"))["current_proposal"]
    assert offered["place_id"] == str(elsewhere)

    # Taken back, it never happened.
    await _correct(user, meal, outcome="didnt_go")
    assert (await user.open("2030-01-02#lunch"))["current_proposal"] is not None


async def test_an_enjoyed_meal_teaches_like_a_pin(user: User, db: AsyncSession) -> None:
    await user.onboard()
    places = await fill_area(db)
    assert (await user.open(_day(2)))["current_proposal"]["dish"]["pick_kind"] == "well_known"
    # Dish 7 is offered nowhere, so its facts must be loaded for the meal.
    await _eat(user, await _picked(db, user.id, places[1], 7, _day(1)), True)
    assert (await user.open(_day(3)))["current_proposal"]["dish"]["pick_kind"] != "well_known"


async def test_a_typed_dish_rests_only_the_restaurant(user: User, db: AsyncSession) -> None:
    await user.onboard()
    places = await fill_area(db)
    # Dishes 1 and 5 are equally well known; the lower number would win.
    pick = await _picked(db, user.id, places[1], 3, _day(1))
    await _eat(user, pick, True, outcome="ate_other", dish_name="Stew")
    session = await user.open(_day(2))
    assert session["current_proposal"]["dish"]["id"] == 5
    assert session["current_proposal"]["dish"]["pick_kind"] == "well_known"


# ---------------------------------------------------------------------------
# The two-people pause
# ---------------------------------------------------------------------------


async def test_two_people_pause_a_dish_until_the_owner_looks(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    place = await add_place(db, "a")
    offering = await publish(db, place, 1, ("Menu", None, 1200))
    others = [User(http) for _ in range(3)]
    days = iter(range(1, 20))

    async def complain(who: User) -> dict[str, Any]:
        return await _eat(who, await _picked(db, who.id, place, 1, _day(next(days))), False)

    # One person twice is still one.
    await complain(others[0])
    await complain(others[0])
    assert await list_paused(db) == []
    opened = await user.open(_day(20))
    assert opened["current_proposal"]["dish"]["id"] == 1

    second = await complain(others[1])
    (paused,) = await list_paused(db)
    assert (paused.id, paused.restaurant, paused.dish, paused.people) == (
        offering,
        "Store a",
        "Loved pasta",
        2,
    )
    # An open pick is replaced like one that was withdrawn, for everyone.
    refused = await user.respond(opened["current_proposal"], "go")
    assert error_of(refused)[:2] == (409, "proposal_stale")
    ended = await user.open(_day(20))
    assert (ended["state"], ended["nothing_fits"]["blocked_by"]) == (
        "no_candidates",
        ["none_published"],
    )

    # Changing one's mind lifts it.
    await _correct(others[1], second, enjoyed=True)
    assert await list_paused(db) == []
    # A single complaint is not a pause, so there is nothing to look at.
    assert await resume_offerings(db, [offering]) == []
    await _correct(others[1], second, enjoyed=False)
    assert await resume_offerings(db, [offering, uuid.uuid4()]) == [offering]
    await db.commit()
    assert await list_paused(db) == []
    assert await _offered(user, _day(21)) == 1

    # After that, it takes two new ones.
    await complain(others[2])
    assert await list_paused(db) == []
    await complain(others[0])
    assert [offering.people for offering in await list_paused(db)] == [2]
    # Once the owner rejects it, there is nothing left to look at.
    await db.execute(
        update(DishOffering).values(published_at=None).where(DishOffering.id == offering)
    )
    assert await list_paused(db) == []


async def test_a_pause_is_for_one_dish_at_one_restaurant(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    here, elsewhere = await add_place(db, "a"), await add_place(db, "b")
    paused = await publish(db, here, 2, ("Menu", None, 1200))
    await publish(db, here, 5, ("Menu 5", None, 1200))
    await publish(db, elsewhere, 2, ("Menu", None, 1200))
    one, other = User(http), User(http)
    # One picked it, one ate it instead and knew it by the name of a merged dish.
    await _eat(one, await _picked(db, one.id, here, 2), False)
    pick = await _picked(db, other.id, here, 5)
    await _eat(other, pick, False, outcome="ate_other", dish_id=3)
    assert await list_paused(db) == []
    await merge_dishes(db, 3, 2)
    assert [offering.id for offering in await list_paused(db)] == [paused]


# ---------------------------------------------------------------------------
# Deletion, purge and database rules
# ---------------------------------------------------------------------------


async def test_product_data_deletion_removes_meals(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    place = await add_place(db, "a")
    other = User(http)
    for who in (user, other):
        await _eat(who, await _picked(db, who.id, place, 2), True)
    assert (await user.call("DELETE", "/me/product-data")).status_code == 204
    assert [await _count(db, table) for table in MEALS] == [1, 1]
    assert (await _journal(user), len(await _journal(other))) == ([], 1)


async def test_a_menu_purge_keeps_meals(user: User, db: AsyncSession) -> None:
    places = await fill_area(db)
    pick = (await user.open())["current_proposal"]
    await user.respond(pick, "go")
    await _eat(user, uuid.UUID(pick["id"]), True)
    meals = await _journal(user)
    await purge_source(db, MEALME, apply=True)
    await db.commit()
    assert await _count(db, DishOffering) == 0
    assert await _journal(user) == meals
    assert meals[0]["place_id"] == str(places[1])


async def test_nothing_of_the_menu_is_stored_with_a_meal(user: User, db: AsyncSession) -> None:
    await publish(db, await add_place(db, "a"), 1, ("Secret Wording", "Hidden text", 1234))
    pick = (await user.open())["current_proposal"]
    await user.respond(pick, "go")
    meal = await _eat(user, uuid.UUID(pick["id"]), True)
    stored = [tuple(row) for table in MEALS for row in await db.execute(select(table))]
    assert len(stored) == 2
    for word in ("Secret", "Hidden", "1234"):
        assert word not in str([stored, meal])


async def test_database_rules(user: User, db: AsyncSession) -> None:
    pick = await _picked(db, user.id, await add_place(db, "a"), 2)
    await _eat(user, pick, True)
    first, events = MEALS

    async def refuse(table: Table, **changes: Any) -> None:
        with pytest.raises(IntegrityError):
            async with db.begin_nested():
                await db.execute(update(table).values(**changes))

    for table in MEALS:
        await refuse(table, outcome="ate_nothing")
        await refuse(table, dish_id=None)
        await refuse(table, dish_name="Soup")
        await refuse(table, outcome="ate_other", dish_name="Soup")
        await refuse(table, outcome="didnt_go")
        await refuse(table, outcome="ate_other", dish_id=None, dish_name="Soup", was_pinned=True)
    await refuse(events, enjoyment_answered=False)
    await refuse(events, enjoyment_answered=False, enjoyed=None)
    await refuse(events, kind="correction")
    await refuse(events, client_key=uuid.uuid4())
    with pytest.raises(IntegrityError):
        async with db.begin_nested():
            await db.execute(
                insert(first).values(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    proposal_id=pick,
                    outcome="didnt_go",
                    was_pinned=False,
                )
            )


# ---------------------------------------------------------------------------
# Committed data: two requests at a time, the job and the migration
# ---------------------------------------------------------------------------


async def test_simultaneous_answers_are_stored_once(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        place = await db.scalar(select(DishOffering.place_id).where(DishOffering.dish_id == 2))
        assert place is not None
        picks = [await _picked(db, committed, place, 2, _day(day)) for day in (1, 2)]

    async def confirm(pick: uuid.UUID, outcome: Any) -> tuple[uuid.UUID, str, bool]:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            body = MealCreate(proposal_id=pick, outcome=outcome)
            meal, is_first = await confirm_meal(db, committed, body)
            return meal.id, meal.outcome, is_first

    answers = await asyncio.gather(
        *(confirm(picks[0], outcome) for outcome in ("ate_pick", "didnt_go", "ate_pick"))
    )
    assert len({answer[:2] for answer in answers}) == 1
    assert sorted(is_first for *_, is_first in answers) == [False, False, True]

    # Two meals of one dish at once: only one is the first.
    async with AsyncSession(engine) as db, db.begin():
        await db.execute(delete(DishExperience))
    await asyncio.gather(*(confirm(pick, "ate_pick") for pick in picks))
    async with AsyncSession(engine) as db:
        ids = list(await db.scalars(select(DishExperience.id).order_by(DishExperience.created_at)))

    async def enjoy(enjoyed: bool) -> bool | None:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            return (await answer_enjoyment(db, committed, ids[1], enjoyed)).enjoyed

    assert len(set(await asyncio.gather(enjoy(True), enjoy(False), enjoy(True)))) == 1

    key = uuid.uuid4()

    async def correct(key: uuid.UUID, name: str) -> tuple[str | None, bool]:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            body = Correction(key=key, outcome="ate_other", dish_name=name, enjoyed=None)
            meal = await correct_meal(db, committed, ids[1], body)
            return meal.dish_name, meal.is_new

    assert set(await asyncio.gather(*(correct(key, "Stew") for _ in range(3)))) == {("Stew", True)}
    await asyncio.gather(correct(uuid.uuid4(), "Broth"), correct(uuid.uuid4(), "Curry"))
    async with AsyncSession(engine) as db:
        sequences = await db.scalars(
            select(DishExperienceEvent.sequence).order_by(DishExperienceEvent.sequence)
        )
        assert list(sequences) == [1, 2, 3, 4]


def _run(*arguments: str, url: str = DB_URL) -> str:
    result = subprocess.run(
        ["uv", "run", "--frozen", *arguments],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": url},
    )
    assert result.returncode == 0, result.stderr
    return result.stdout


async def _store_complaints(db: AsyncSession, *users: uuid.UUID) -> uuid.UUID:
    """Meals of dish 2 that nobody enjoyed.  Returns its offering."""
    offering = (await db.scalars(select(DishOffering).where(DishOffering.dish_id == 2))).one()
    for user_id in users:
        pick = await _picked(db, user_id, offering.place_id, 2)
        body = MealCreate(proposal_id=pick, outcome="ate_pick")
        meal, _ = await confirm_meal(db, user_id, body)
        await answer_enjoyment(db, user_id, meal.id, False)
    return offering.id


async def test_the_job_lists_and_resumes_paused_dishes(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    other = uuid.uuid4()
    job = ("python", "-m", "jobs.review_offerings.review")
    try:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            offering = str(await _store_complaints(db, committed, other))
        listed = _run(*job, "paused")
        assert f"{offering}  Store s2: Pork pasta (2 people did not enjoy it)" in listed
        assert str(committed) not in listed and str(other) not in listed
        dry = _run(*job, "resume", offering)
        assert "Resumed: 1" in dry and "Dry run: nothing was written" in dry
        assert "Paused: 1" in _run(*job, "paused")
        assert "Resumed: 1" in _run(*job, "resume", offering, "--apply")
        assert "Paused: 0" in _run(*job, "paused")
        assert f"not paused, left as it is: {offering}" in _run(*job, "resume", offering, "--apply")
    finally:
        async with AsyncSession(engine) as db, db.begin():
            await db.execute(delete(SuggestionSession).where(SuggestionSession.user_id == other))
            await db.execute(text("DELETE FROM profiles WHERE user_id = :id"), {"id": other})


async def test_migration_0011_downgrades_and_reapplies_with_meals(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    # Its own connections, so none in the shared pool remember the dropped tables.
    own = create_async_engine(DB_URL)
    try:
        async with AsyncSession(own, expire_on_commit=False) as db:
            offering = await _store_complaints(db, committed)
        _run("alembic", "downgrade", "0010", url=DB_SYNC_URL)
        async with own.connect() as conn:
            for table in ("dish_experiences", "dish_experience_events"):
                assert await conn.scalar(select(func.to_regclass(table))) is None
            assert await conn.scalar(text("SELECT count(*) FROM proposals")) == 1
        _run("alembic", "upgrade", "head", url=DB_SYNC_URL)
        async with AsyncSession(own) as db:
            assert [await _count(db, table) for table in MEALS] == [0, 0]
            assert (await db.get_one(DishOffering, offering)).pause_reviewed_at is None
    finally:
        _run("alembic", "upgrade", "head", url=DB_SYNC_URL)
        await own.dispose()
