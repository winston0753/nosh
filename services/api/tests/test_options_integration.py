"""Areas, options, the phone's choice and moving to another area (D072)."""

from __future__ import annotations

import asyncio
import csv
import os
import subprocess
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import event, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.core.errors import NoshError
from app.offerings.service import unpublish_offerings
from app.places.models import PilotPlace, Place, PlaceDishExclusion, PlaceHours
from app.places.service import load_fixture_data
from app.suggestions import dishes
from app.suggestions.models import Proposal, SuggestionSession
from app.suggestions.service import get_or_create_session, list_options, record_response
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.dish_samples import (
    AREA,
    FAR,
    KEY,
    NEXT,
    User,
    add_place,
    error_of,
    fill_area,
    publish,
)

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("publishable")]


async def _add(
    db: AsyncSession, slug: str, dish_id: int, area: str = AREA, cents: int = 1500, **marks: Any
) -> str:
    """A restaurant with one dish.  Returns the offering's id."""
    place = await add_place(db, slug, area, **marks)
    offering = await publish(db, place, dish_id, (f"Menu {slug}", None, cents))
    await db.commit()
    return str(offering)


async def _stored(db: AsyncSession, session: dict[str, Any]) -> list[Proposal]:
    found = await db.scalars(
        select(Proposal)
        .where(Proposal.suggestion_session_id == uuid.UUID(session["id"]))
        .order_by(Proposal.sequence_number)
        .execution_options(populate_existing=True)
    )
    return list(found)


async def _count(db: AsyncSession, table: Any) -> int:
    return await db.scalar(select(func.count()).select_from(table)) or 0


def _dishes(answer: dict[str, Any]) -> list[int]:
    return [option["dish_id"] for option in answer["options"]]


async def _offering_of(db: AsyncSession, pick: dict[str, Any]) -> str:
    return str((await db.get_one(Proposal, uuid.UUID(pick["id"]))).offering_id)


# ---------------------------------------------------------------------------
# Areas
# ---------------------------------------------------------------------------


async def test_areas_count_what_can_be_eaten_at_lunch(user: User, db: AsyncSession) -> None:
    assert await user.ok("GET", "/areas") == {"areas": []}
    places = await fill_area(db)
    await _add(db, "more", 1)  # the same dish at a second place
    await _add(db, "next", 2, NEXT)

    # None of these count.
    await _add(db, "side", 7)
    await _add(db, "tray", 2, cents=1500)
    await db.execute(text("UPDATE menu_items SET name = 'Party TRAY' WHERE name = 'Menu tray'"))
    await _add(db, "cheap", 2, cents=100)
    await _add(db, "no", 2, recommended=False, decided_at=datetime.now(UTC))
    await _add(db, "closed", 2, FAR)
    await db.execute(
        text(
            "DELETE FROM place_hours h USING pilot_places p "
            "WHERE p.place_id = h.place_id AND p.area = :far"
        ),
        {"far": FAR},
    )
    db.add(PlaceDishExclusion(place_id=places[6], dish_id=6, meal_type="lunch"))
    db.add(PlaceDishExclusion(place_id=places[5], dish_id=5, meal_type="dinner"))
    await db.commit()

    assert await user.ok("GET", "/areas") == {
        "areas": [
            {
                "id": AREA,
                "name": "San Mateo",
                "group": "San Mateo County",
                "dish_count": 5,
                "place_count": 6,
                "ready": False,
            },
            {
                "id": NEXT,
                "name": "Burlingame and Millbrae",
                "group": "San Mateo County",
                "dish_count": 1,
                "place_count": 1,
                "ready": False,
            },
        ]
    }


async def test_an_area_is_ready_from_both_marks(
    user: User, http: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert (dishes.READY_PLACES, dishes.READY_DISHES) == (8, 15)
    await fill_area(db)

    async def ready(places: int, mains: int) -> bool:
        monkeypatch.setattr(dishes, "READY_PLACES", places)
        monkeypatch.setattr(dishes, "READY_DISHES", mains)
        (area,) = (await user.ok("GET", "/areas"))["areas"]
        return bool(area["ready"])

    assert await ready(6, 6)
    assert not await ready(7, 6)
    assert not await ready(6, 7)
    assert (await http.get("/v1/areas")).status_code == 401


# ---------------------------------------------------------------------------
# Options
# ---------------------------------------------------------------------------


async def test_options_before_the_first_pick(user: User, db: AsyncSession) -> None:
    places = await fill_area(db)
    await db.execute(
        update(PilotPlace).where(PilotPlace.place_id == places[2]).values(exact_point=True)
    )
    await db.commit()
    answer = await user.options()
    assert (answer["session_id"], answer["picks_left"]) == (None, 3)
    first, second = answer["options"]
    assert {key: first[key] for key in ("place_id", "place_point", "dish_id", "pick_kind")} == {
        "place_id": str(places[1]),
        "place_point": None,
        "dish_id": 1,
        "pick_kind": "familiar",
    }
    assert second == {
        "offering_id": second["offering_id"],
        "place_id": str(places[2]),
        "place_name": "Store s2",
        "area": AREA,
        "dish_id": 2,
        "dish_name": "Pork pasta",
        "pick_kind": "familiar",
        "score": second["score"],
        "place_point": [37.79, -122.4],
    }
    assert first["score"] > second["score"] > 0
    assert await _count(db, SuggestionSession) == 0

    # Without a choice, the server takes the first.
    session = await user.open()
    pick = session["current_proposal"]
    assert await _offering_of(db, pick) == first["offering_id"]
    assert await user.options() == {"session_id": session["id"], "picks_left": 3, "options": []}

    # What an Another would lead to, and does.
    after = await user.options(after_another=True)
    assert (after["picks_left"], {o["pick_kind"] for o in after["options"]}) == (3, {"adjacent"})
    following = (await user.another(pick))["next_proposal"]
    assert await _offering_of(db, following) == after["options"][0]["offering_id"]

    await user.respond(following, "go")
    for flag in (False, True):
        done = await user.options(after_another=flag)
        assert done == {"session_id": session["id"], "picks_left": 0, "options": []}


async def test_options_end_with_the_third_pick(user: User, db: AsyncSession) -> None:
    await fill_area(db)
    pick = (await user.open())["current_proposal"]
    for _ in range(2):
        pick = (await user.another(pick))["next_proposal"]
    assert (await user.options(after_another=True))["options"] == []
    await user.another(pick)
    answer = await user.options(after_another=True)
    assert (answer["picks_left"], answer["options"]) == (0, [])


async def test_options_nearby(user: User, db: AsyncSession) -> None:
    await _add(db, "here", 1)
    near = await _add(db, "near", 2, NEXT, exact_point=True)
    await _add(db, "vague", 2, NEXT)
    await _add(db, "far", 2, FAR, exact_point=True)
    await _add(db, "other-kind", 3, NEXT, exact_point=True)
    assert _dishes(await user.options()) == [1]
    answer = await user.options(nearby=True)
    assert [(o["dish_id"], o["area"]) for o in answer["options"]] == [(1, AREA), (2, NEXT)]
    assert answer["options"][1]["offering_id"] == near
    assert answer["options"][1]["place_point"] == [37.79, -122.4]


async def test_options_are_at_most_sixty_and_keep_the_area_itself(
    user: User, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert dishes.MAX_OPTIONS == 60
    monkeypatch.setattr(dishes, "MAX_OPTIONS", 4)
    for number in range(3):
        await _add(db, f"here{number}", 2)
    for number in range(5):
        await _add(db, f"near{number}", 1, NEXT, exact_point=True)
    answer = await user.options(nearby=True)
    assert [option["area"] for option in answer["options"]] == [NEXT, NEXT, AREA, AREA]
    scores = [option["score"] for option in answer["options"]]
    assert scores == sorted(scores, reverse=True)
    assert len((await user.options())["options"]) == 3


async def test_options_refuse_what_opening_refuses(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    await fill_area(db)
    bodies = [
        {"meal_window_key": KEY, "area": "elsewhere"},
        {"meal_window_key": KEY, "area": FAR},  # a real area without restaurants
        {"meal_window_key": KEY, "area": ""},
        {"meal_window_key": "2030-02-30#lunch", "area": AREA},
        {"meal_window_key": "2030-01-09#dinner", "area": AREA},
        {"meal_window_key": "lunch", "area": AREA},
    ]
    for body in bodies:
        opened = await user.call("POST", "/suggestion-sessions", json=body)
        refused = await user.call("POST", "/suggestion-options", json=body)
        assert refused.status_code == 422
        assert refused.json() == opened.json()
    await user.schedule(active_days=[0])
    refused = await user.call("POST", "/suggestion-options", json={**bodies[0], "area": AREA})
    assert error_of(refused) == (422, "validation_error", "meal_window_key")
    assert (await http.post("/v1/suggestion-options", json=bodies[0])).status_code == 401
    assert await _count(db, SuggestionSession) == 0


async def test_options_are_the_users_own(user: User, http: AsyncClient, db: AsyncSession) -> None:
    await fill_area(db)
    await user.open()
    other = User(http)
    await other.onboard(5, limits=("pork",))
    await other.schedule()
    answer = await other.options()
    assert (answer["session_id"], _dishes(answer)) == (None, [5])


async def test_options_while_the_meal_is_off_or_a_restaurant_session_is_open(
    user: User, db: AsyncSession
) -> None:
    await fill_area(db)
    await load_fixture_data(db)
    session = await user.open()
    await user.schedule(enabled=False)
    off = await user.options(after_another=True)
    assert off == {"session_id": session["id"], "picks_left": 3, "options": []}
    await user.schedule()
    body = {
        "meal_window_key": "2030-01-10#lunch",
        "location": {"latitude": 37.759, "longitude": -122.419},
    }
    located = await user.ok("POST", "/suggestion-sessions", json=body)
    answer = await user.options("2030-01-10#lunch")
    assert answer == {"session_id": located["id"], "picks_left": 0, "options": []}


async def test_a_pick_that_opening_would_replace_does_not_hide_the_options(
    user: User, db: AsyncSession
) -> None:
    await fill_area(db)
    await user.open()
    await unpublish_offerings(db, store=f"{AREA}/s1")
    await db.commit()
    assert _dishes(await user.options()) == [2]
    (choice,) = (await user.options())["options"]
    pick = (await user.open(offering_id=choice["offering_id"]))["current_proposal"]
    assert pick["dish"]["id"] == 2


async def test_options_while_another_request_makes_the_pick(
    user: User, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Options take no lock, so a pick can appear while they are read."""
    place = await add_place(db, "late")
    await db.commit()
    assert (await user.open())["state"] == "no_candidates"
    offering = await publish(db, place, 2, ("Menu late", None, 1500))
    await db.commit()
    load = dishes._load_situation

    async def load_then_pick(*args: Any) -> Any:
        situation = await load(*args)
        monkeypatch.setattr(dishes, "_load_situation", load)
        await user.open()
        return situation

    monkeypatch.setattr(dishes, "_load_situation", load_then_pick)
    answer = await user.options(after_another=True)
    assert [option["offering_id"] for option in answer["options"]] == [str(offering)]


# ---------------------------------------------------------------------------
# Choosing one
# ---------------------------------------------------------------------------


async def test_the_phones_choice_becomes_the_pick(user: User, db: AsyncSession) -> None:
    await fill_area(db)
    choice = (await user.options())["options"][1]
    session = await user.open(offering_id=choice["offering_id"])
    first = session["current_proposal"]
    assert (first["dish"]["id"], first["place_id"]) == (2, choice["place_id"])
    assert first["total_score"] == choice["score"]
    (stored,) = await _stored(db, session)
    assert stored.candidate_snapshot["position"] == 2

    # The open pick stays, whatever is sent.
    other = await _add(db, "late", 1)
    assert await user.open(offering_id=other) == session

    wanted = (await user.options(after_another=True))["options"][1]
    event_id = str(uuid.uuid4())
    answer = (
        await user.respond(first, "another", event_id, offering_id=wanted["offering_id"])
    ).json()
    second = answer["next_proposal"]
    assert second["dish"]["id"] == wanted["dish_id"]
    for replay_id in (event_id, str(uuid.uuid4())):
        replay = await user.respond(first, "another", replay_id, offering_id=other)
        assert replay.json() == answer
    assert len(await _stored(db, session)) == 2


async def test_a_stale_choice_gives_the_servers_own(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    places = await fill_area(db)
    away = await _add(db, "far", 1, FAR, exact_point=True)
    vague = await _add(db, "vague", 1, NEXT)
    wrong_kind = await db.scalar(
        text("SELECT id FROM dish_offerings WHERE place_id = :place"), {"place": places[3]}
    )
    for choice in (str(uuid.uuid4()), away, vague, str(wrong_kind)):
        other = User(http)
        await other.onboard(1)
        await other.schedule()
        pick = (await other.open(offering_id=choice))["current_proposal"]
        assert pick["place_id"] == str(places[1])

    # Nor is one from an area around used when it was not chosen.
    await unpublish_offerings(db, store=None)
    await _add(db, "near", 1, NEXT, exact_point=True)
    assert _dishes(await user.options(nearby=True)) == [1]
    assert (await user.open(offering_id=str(uuid.uuid4())))["state"] == "no_candidates"


async def test_only_another_takes_a_choice(user: User, db: AsyncSession) -> None:
    await fill_area(db)
    session = await user.open()
    pick = session["current_proposal"]
    for response in ("go", "not_today", "been_here"):
        refused = await user.respond(pick, response, offering_id=str(uuid.uuid4()))
        assert error_of(refused) == (422, "validation_error", "offering_id")
    malformed = await user.respond(pick, "another", offering_id="soup")
    assert error_of(malformed) == (422, "validation_error", "offering_id")
    assert await user.open() == session


async def test_a_pick_from_an_area_around_stays_and_can_be_answered(
    user: User, db: AsyncSession
) -> None:
    await fill_area(db)
    near = await _add(db, "near", 1, NEXT, exact_point=True)
    session = await user.open(offering_id=near)
    pick = session["current_proposal"]
    assert (session["area"], pick["place_name"]) == (AREA, "Store near")
    assert await user.open() == session
    # The mark only decides what is offered; the pick stays without it.
    await db.execute(update(PilotPlace).values(exact_point=False))
    await db.commit()
    assert await user.open() == session
    went = await user.respond(pick, "go")
    assert (went.status_code, went.json()["session_state"]) == (201, "accepted")


async def test_a_pick_from_an_area_around_is_checked_like_any_other(
    user: User, db: AsyncSession
) -> None:
    await fill_area(db)
    near = await _add(db, "near", 1, NEXT, exact_point=True)
    session = await user.open(offering_id=near)
    await unpublish_offerings(db, store=f"{AREA}/near")
    await db.commit()
    stale = await user.respond(session["current_proposal"], "go")
    assert error_of(stale)[:2] == (409, "proposal_stale")
    assert (await user.open())["current_proposal"]["place_name"] == "Store s2"
    assert [p.superseded_reason for p in await _stored(db, session)] == ["unpublished", None]


async def test_an_area_with_nothing_open_can_use_a_choice_nearby(
    user: User, db: AsyncSession
) -> None:
    await _add(db, "side", 7)
    near = await _add(db, "near", 1, NEXT, exact_point=True)
    session = await user.open()
    assert session["state"] == "no_candidates"
    assert _dishes(await user.options(nearby=True)) == [1]
    again = await user.open(offering_id=near)
    assert (again["id"], again["state"]) == (session["id"], "active")
    assert again["current_proposal"]["dish"]["id"] == 1


# ---------------------------------------------------------------------------
# Moving to another area
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("answered", [0, 1, 2])
async def test_moving_far_replaces_the_open_pick_only(
    user: User, db: AsyncSession, answered: int
) -> None:
    await fill_area(db)
    for dish_id in range(1, 7):
        await _add(db, f"far{dish_id}", dish_id, FAR)
    session = await user.open()
    pick = session["current_proposal"]
    for _ in range(answered):
        pick = (await user.another(pick))["next_proposal"]
    options = await user.options(area=FAR)
    assert options["options"] and {option["area"] for option in options["options"]} == {FAR}

    moved = await user.open(area=FAR)
    assert (moved["id"], moved["area"], moved["state"]) == (session["id"], FAR, "active")
    assert moved["picks_left"] == 3 - answered
    new = moved["current_proposal"]
    assert await _offering_of(db, new) == options["options"][0]["offering_id"]
    stored = await _stored(db, session)
    assert [p.superseded_reason for p in stored] == [None] * answered + ["area_changed", None]
    assert error_of(await user.respond(pick, "go"))[:2] == (409, "proposal_stale")
    assert await user.open(area=FAR) == moved
    for _ in range(2 - answered):
        new = (await user.another(new))["next_proposal"]
    assert (await user.another(new))["session_state"] == "exhausted"


async def test_moving_next_door_keeps_the_pick(user: User, db: AsyncSession) -> None:
    await fill_area(db)
    await _add(db, "next", 3, NEXT)
    session = await user.open()
    moved = await user.open(area=NEXT)
    assert (moved["area"], moved["current_proposal"]) == (NEXT, session["current_proposal"])
    following = (await user.another(moved["current_proposal"]))["next_proposal"]
    assert following["place_name"] == "Store next"


async def test_where_a_session_cannot_move(user: User, db: AsyncSession) -> None:
    await fill_area(db)
    await _add(db, "far", 2, FAR)
    session = await user.open()
    for path in ("/suggestion-sessions", "/suggestion-options"):
        refused = await user.call("POST", path, json={"meal_window_key": KEY, "area": "elsewhere"})
        assert error_of(refused) == (422, "validation_error", "area")
    await user.schedule(enabled=False)
    assert await user.open(area=FAR) == session
    await user.schedule()
    await user.respond(session["current_proposal"], "go")
    done = await user.open(area=FAR)
    assert (done["area"], done["state"]) == (AREA, "accepted")
    assert [p.superseded_reason for p in await _stored(db, session)] == [None]


async def test_a_session_that_found_nothing_looks_in_the_new_area(
    user: User, db: AsyncSession
) -> None:
    await _add(db, "side", 7)
    await _add(db, "far", 1, FAR)
    session = await user.open()
    assert session["state"] == "no_candidates"
    moved = await user.open(area=FAR)
    assert (moved["id"], moved["state"], moved["nothing_fits"]) == (session["id"], "active", None)


# ---------------------------------------------------------------------------
# The next lunch, opened early
# ---------------------------------------------------------------------------


async def test_a_lunch_opened_early_uses_the_hours_of_its_day(
    user: User, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    class FridayAfternoon(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> FridayAfternoon:
            return cls(2030, 1, 11, 23, 0, tzinfo=tz)  # 15:00 in San Mateo

    monkeypatch.setattr(dishes, "datetime", FridayAfternoon)
    places = await fill_area(db)
    # s1 is closed on Monday, s2 is closed on Friday and shuts at 13:00 on Monday.
    for place, weekday in ((places[1], 0), (places[2], 4)):
        await db.execute(
            text("DELETE FROM place_hours WHERE place_id = :place AND weekday = :weekday"),
            {"place": place, "weekday": weekday},
        )
    await db.execute(
        update(PlaceHours)
        .where(PlaceHours.place_id == places[2], PlaceHours.weekday == 0)
        .values(close_minute=780)
    )
    await db.commit()
    monday = "2030-01-14#lunch"
    assert _dishes(await user.options(monday)) == [2]
    # Friday's own lunch is judged by Friday.
    assert _dishes(await user.options("2030-01-11#lunch")) == [1]
    card = (await user.open(monday))["current_proposal"]["dish"]
    assert (card["id"], card["open_until"]) == (2, "13:00")


# ---------------------------------------------------------------------------
# A higher price
# ---------------------------------------------------------------------------


async def test_a_price_raise_takes_a_choice(user: User, db: AsyncSession) -> None:
    for slug, dish_id, cents in (("a", 1, 2800), ("b", 2, 2900), ("c", 2, 3900)):
        await _add(db, slug, dish_id, cents=cents)
    near = await _add(db, "near", 2, NEXT, cents=2950, exact_point=True)
    before = await user.options(price_limit_cents=3000, nearby=True)
    session = await user.open()
    assert (session["state"], session["nothing_fits"]["price_raise"]["dish_count"]) == (
        "no_candidates",
        2,
    )
    assert (await user.options(nearby=True))["options"] == []
    answer = await user.options(price_limit_cents=3000, nearby=True)
    assert answer["options"] == before["options"]
    # b and near have the same score, so either may come first.
    choices = {option["place_name"]: option["offering_id"] for option in answer["options"]}
    assert choices.keys() == {"Store a", "Store b", "Store near"}
    # Only a question: the limit is as it was.
    assert await user.open() == session

    async def raised(cents: int, choice: str) -> dict[str, Any]:
        body = {"price_limit_cents": cents, "offering_id": choice}
        path = f"/suggestion-sessions/{session['id']}/price-raise"
        return await user.ok("POST", path, json=body)

    done = await raised(3000, near)
    assert (done["state"], done["current_proposal"]["place_name"]) == ("active", "Store near")
    # A repeat, and a higher raise while a pick is open, leave the pick.
    other = choices["Store b"]
    assert await raised(3000, other) == done
    assert (await raised(4000, other))["current_proposal"] == done["current_proposal"]
    assert (await user.options(price_limit_cents=5000))["options"] == []


async def test_a_price_raise_with_a_stale_choice_gives_the_servers_own(
    user: User, db: AsyncSession
) -> None:
    await _add(db, "a", 1, cents=2800)
    dear = await _add(db, "b", 2, cents=3900)
    session = await user.open()
    body = {"price_limit_cents": 3000, "offering_id": dear}
    path = f"/suggestion-sessions/{session['id']}/price-raise"
    done = await user.ok("POST", path, json=body)
    assert done["current_proposal"]["place_name"] == "Store a"
    malformed = await user.call("POST", path, json={**body, "offering_id": "soup"})
    assert error_of(malformed) == (422, "validation_error", "offering_id")


async def test_options_refuse_a_price_that_a_raise_refuses(user: User, db: AsyncSession) -> None:
    await _add(db, "dear", 1, cents=2800)
    body = {"meal_window_key": KEY, "area": AREA}

    async def refused(cents: int) -> tuple[int, str, str | None]:
        answer = await user.call(
            "POST", "/suggestion-options", json={**body, "price_limit_cents": cents}
        )
        return error_of(answer)

    for cents in (2500, 2000, 50):
        assert await refused(cents) == (422, "validation_error", "price_limit_cents")
    session = await user.open()
    await user.ok(
        "POST",
        f"/suggestion-sessions/{session['id']}/price-raise",
        json={"price_limit_cents": 2700},
    )
    assert await refused(2600) == (422, "validation_error", "price_limit_cents")
    # The amount in force is what a repeated raise sends.
    assert (await user.options(price_limit_cents=2700))["options"] == []
    assert _dishes(await user.options(price_limit_cents=2800)) == [1]
    await user.schedule(price_limit_cents=None)
    assert await refused(9000) == (422, "validation_error", "price_limit_cents")


# ---------------------------------------------------------------------------
# A pick opened early gives way on the day
# ---------------------------------------------------------------------------

EVENING = datetime(2030, 1, 8, 23, 0, tzinfo=UTC)  # 15:00 in San Mateo, the day before KEY
LATE = datetime(2030, 1, 9, 7, 59, tzinfo=UTC)  # 23:59 of that day
MORNING = datetime(2030, 1, 9, 17, 0, tzinfo=UTC)  # 9:00 on the day itself


def _set_clock(monkeypatch: pytest.MonkeyPatch, moment: datetime) -> None:
    class Clock(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> Any:
            return moment.astimezone(tz)

    monkeypatch.setattr(dishes, "datetime", Clock)


async def test_an_evening_pick_gives_way_on_the_day(
    user: User, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await fill_area(db)
    near = await _add(db, "near", 2, NEXT, exact_point=True)
    _set_clock(monkeypatch, EVENING)
    fresh = (await user.options(nearby=True))["options"]
    session = await user.open()
    old = session["current_proposal"]
    assert old["dish"]["id"] == 1
    # Not yet, up to midnight where the user is.
    for moment in (EVENING, LATE):
        _set_clock(monkeypatch, moment)
        assert (await user.options(repick=True, nearby=True))["options"] == []
        assert await user.open(offering_id=near, repick=True) == session

    _set_clock(monkeypatch, MORNING)
    assert (await user.options(nearby=True))["options"] == []
    answer = await user.options(repick=True, nearby=True)
    assert (answer["picks_left"], answer["options"]) == (3, fresh)
    assert _dishes(answer) == [1, 2, 2]
    same = answer["options"][0]["offering_id"]
    for body in (
        {},
        {"repick": True},
        {"repick": True, "offering_id": str(uuid.uuid4())},
        {"repick": True, "offering_id": same},
        {"offering_id": near},
    ):
        assert await user.open(**body) == session

    chosen = await user.open(offering_id=near, repick=True)
    new = chosen["current_proposal"]
    assert (new["place_name"], new["sequence_number"], chosen["picks_left"]) == ("Store near", 2, 3)
    # Repeats change nothing, not even with another choice.
    for choice in (near, same):
        assert await user.open(offering_id=choice, repick=True) == chosen
    assert (await user.options(repick=True))["options"] == []
    stored = await _stored(db, session)
    assert [p.superseded_reason for p in stored] == ["closer_pick", None]
    assert error_of(await user.respond(old, "go"))[:2] == (409, "proposal_stale")

    # The old pick was never shown: it keeps its full score on the next familiar day.
    await user.open("2030-01-10#lunch")
    later = (await user.options("2030-01-11#lunch"))["options"]
    assert (later[0]["dish_id"], later[0]["score"]) == (1, fresh[0]["score"])

    # Three picks can still be answered, and the kinds go on from the new one.
    kinds = []
    for number in (3, 4):
        new = (await user.another(new))["next_proposal"]
        assert new["sequence_number"] == number
        kinds.append(new["dish"]["pick_kind"])
    assert kinds[0] == "adjacent"
    assert (await user.another(new))["session_state"] == "exhausted"


async def test_what_does_not_give_way(
    user: User, http: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await fill_area(db)
    _set_clock(monkeypatch, EVENING)
    answered = await user.open()
    second = (await user.another(answered["current_proposal"]))["next_proposal"]
    late = User(http)
    await late.onboard(1)
    await late.schedule()
    choices = (await late.options())["options"]

    _set_clock(monkeypatch, MORNING)
    # An answer was given.
    assert (await user.options(repick=True))["options"] == []
    following = (await user.options(after_another=True))["options"]
    for choice in (*choices, *following):
        kept = await user.open(offering_id=choice["offering_id"], repick=True)
        assert kept["current_proposal"] == second
    # The pick was made on the day.
    made = await late.open(repick=True)
    assert (await late.options(repick=True))["options"] == []
    assert await late.open(offering_id=choices[1]["offering_id"], repick=True) == made
    # The meal is over.
    await late.respond(made["current_proposal"], "not_today")
    ended = await late.open(offering_id=choices[1]["offering_id"], repick=True)
    assert (ended["state"], ended["current_proposal"]) == ("skipped", None)

    both = {"meal_window_key": KEY, "area": AREA, "after_another": True, "repick": True}
    refused = await user.call("POST", "/suggestion-options", json=both)
    assert error_of(refused) == (422, "validation_error", "repick")


async def test_an_evening_pick_that_is_gone_can_give_way(
    user: User, http: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await fill_area(db)
    other = User(http)
    await other.onboard(1)
    await other.schedule()
    _set_clock(monkeypatch, EVENING)
    session, others = await user.open(), await other.open()
    await unpublish_offerings(db, store=f"{AREA}/s1")
    await db.commit()
    _set_clock(monkeypatch, MORNING)
    (choice,) = (await user.options(repick=True))["options"]
    # Without a valid choice it is replaced as always.
    await other.open(offering_id=str(uuid.uuid4()), repick=True)
    assert [p.superseded_reason for p in await _stored(db, others)] == ["unpublished", None]
    chosen = await user.open(offering_id=choice["offering_id"], repick=True)
    assert chosen["current_proposal"]["dish"]["id"] == 2
    assert [p.superseded_reason for p in await _stored(db, session)] == ["closer_pick", None]


async def test_an_evening_pick_gives_way_in_another_area(
    user: User, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await fill_area(db)
    away = await _add(db, "far", 1, FAR)
    _set_clock(monkeypatch, EVENING)
    session = await user.open()
    _set_clock(monkeypatch, MORNING)
    # The same dish: the old pick does not count as shown.
    options = (await user.options(area=FAR, repick=True))["options"]
    assert [option["offering_id"] for option in options] == [away]
    moved = await user.open(area=FAR, offering_id=away, repick=True)
    assert (moved["area"], moved["current_proposal"]["place_name"]) == (FAR, "Store far")
    assert [p.superseded_reason for p in await _stored(db, session)] == ["closer_pick", None]


# ---------------------------------------------------------------------------
# Committed data: several requests at a time, the job and the migration
# ---------------------------------------------------------------------------


async def test_reading_options_and_areas_only_reads(
    engine: AsyncEngine, committed: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        session = await get_or_create_session(db, committed, KEY, area=AREA)
        await unpublish_offerings(db, store=f"{AREA}/s1")  # so the open pick is stale
        await db.commit()
        before = await _stored(db, {"id": str(session.id)})
    _set_clock(monkeypatch, MORNING)
    statements: list[str] = []

    def note(*arguments: Any) -> None:
        statements.append(arguments[2])

    event.listen(engine.sync_engine, "before_cursor_execute", note)
    try:
        for key, flags in (
            (KEY, {}),
            (KEY, {"after_another": True}),
            (KEY, {"repick": True}),
            ("2030-01-10#lunch", {"price_limit_cents": 3000}),
        ):
            async with AsyncSession(engine, expire_on_commit=False) as db:
                answer = await list_options(
                    db, committed, key, AREA, nearby=True, **{"after_another": False, **flags}
                )
                assert answer.options
                assert not db.new and not db.dirty
                assert await dishes.list_areas(db)
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", note)
    assert statements
    assert all(statement.lstrip().startswith("SELECT") for statement in statements)
    assert not any("FOR UPDATE" in statement for statement in statements)
    async with AsyncSession(engine) as db:
        assert await _count(db, SuggestionSession) == 1
        (stored,) = await _stored(db, {"id": str(session.id)})
        assert (stored.id, stored.superseded_at) == (before[0].id, None)


async def test_simultaneous_choices_make_one_pick(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    async with AsyncSession(engine) as db:
        rows = await db.execute(text("SELECT dish_id, id FROM dish_offerings"))
        offerings = {row.dish_id: row.id for row in rows}

    async def opened(dish_id: int) -> uuid.UUID:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            session = await get_or_create_session(
                db, committed, KEY, area=AREA, offering_id=offerings[dish_id]
            )
            (proposal,) = session.proposals
            return proposal.id

    first, *others = await asyncio.gather(*(opened(dish_id) for dish_id in (1, 2, 1, 2)))
    assert {first} == set(others)

    async def another(number: int) -> uuid.UUID:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            outcome = await record_response(
                db,
                first,
                committed,
                "another",
                f"event-{number}",
                offering_id=offerings[3 + number % 2],
            )
            assert outcome.next_proposal is not None
            return outcome.next_proposal.id

    assert len(set(await asyncio.gather(*(another(number) for number in range(4))))) == 1
    async with AsyncSession(engine) as db:
        assert await _count(db, Proposal) == 2


async def test_simultaneous_repicks_replace_the_evening_pick_once(
    engine: AsyncEngine, committed: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    _set_clock(monkeypatch, EVENING)
    async with AsyncSession(engine, expire_on_commit=False) as db:
        choices = [await _add(db, f"more{number}", 2) for number in range(2)]
        await get_or_create_session(db, committed, KEY, area=AREA)
    _set_clock(monkeypatch, MORNING)

    async def repick(number: int) -> uuid.UUID:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            choice = uuid.UUID(choices[number % 2])
            session = await get_or_create_session(
                db, committed, KEY, area=AREA, offering_id=choice, repick=True
            )
            return max(session.proposals, key=lambda pick: pick.sequence_number).id

    assert len(set(await asyncio.gather(*(repick(number) for number in range(4))))) == 1
    async with AsyncSession(engine) as db:
        reasons = await db.scalars(
            select(Proposal.superseded_reason).order_by(Proposal.sequence_number)
        )
        assert list(reasons) == ["closer_pick", None]


async def test_moving_and_answering_at_once(engine: AsyncEngine, committed: uuid.UUID) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        await _add(db, "far", 1, FAR)
        (pick,) = (await get_or_create_session(db, committed, KEY, area=AREA)).proposals

    async def move() -> None:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            await get_or_create_session(db, committed, KEY, area=FAR)

    async def go() -> str:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            try:
                await record_response(db, pick.id, committed, "go", "event")
            except NoshError as exc:
                return exc.code
            return "answered"

    answer, *_ = await asyncio.gather(go(), move(), move())
    async with AsyncSession(engine) as db:
        stored = await db.get_one(Proposal, pick.id)
        session = (await db.scalars(select(SuggestionSession))).one()
        assert (answer, stored.superseded_reason, session.state, session.area) in [
            ("answered", None, "accepted", AREA),
            ("proposal_stale", "area_changed", "no_candidates", FAR),
            ("proposal_stale", "area_changed", "active", FAR),
        ]


def _write(path: Path, *rows: tuple[object, ...]) -> None:
    with path.open("w", newline="", encoding="utf-8") as file:
        csv.writer(file).writerows(rows)


def _run(*command: str, url: str = DB_URL) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["uv", "run", "--frozen", *command],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": url},
    )


async def test_the_job_reads_the_new_columns(
    engine: AsyncEngine, committed: uuid.UUID, tmp_path: Path
) -> None:
    job = ("python", "-m", "jobs.load_place_facts.loader", str(tmp_path), "--apply")
    _write(
        tmp_path / "hours.csv",
        ("store", "weekday", "open_minute", "close_minute", "source_url", "checked_on"),
    )
    _write(tmp_path / "exclusions.csv", ("store", "dish_id", "meal_type"))
    stores = [f"{AREA}/s1", f"{AREA}/s2", f"{AREA}/s3"]

    async def marks() -> list[tuple[bool, bool, bool | None]]:
        async with AsyncSession(engine) as db:
            rows = await db.execute(
                select(PilotPlace.exact_point, PilotPlace.is_chain, PilotPlace.recommended)
                .join(Place, Place.id == PilotPlace.place_id)
                .where(Place.canonical_name.in_(["Store s1", "Store s2", "Store s3"]))
                .order_by(Place.canonical_name)
            )
            return [(exact, chain, yes) for exact, chain, yes in rows]

    header = ("store", "area", "recommended", "exact_point", "chain")
    _write(
        tmp_path / "places.csv",
        header,
        (stores[0], AREA, "yes", "yes", "Yes"),
        (stores[1], AREA, "", "yes", ""),
        (stores[2], AREA, "no", "no", "yes"),
    )
    done = _run(*job)
    assert "exact point: 2, not: 1, no answer: 0" in done.stdout, done.stderr
    first = [(True, True, True), (True, False, None), (False, True, False)]
    assert await marks() == first

    # Blank, and a file from before the columns existed, leave the marks.
    _write(tmp_path / "places.csv", header, *((store, NEXT, "", "", "") for store in stores))
    assert _run(*job).returncode == 0
    _write(tmp_path / "places.csv", header[:3], *((store, AREA, "") for store in stores))
    assert _run(*job).returncode == 0
    assert await marks() == first
    _write(tmp_path / "places.csv", header, (stores[0], AREA, "", "no", "no"))
    assert _run(*job).returncode == 0
    assert (await marks())[0] == (False, False, True)

    for row, message in (
        ((stores[0], "centre", "", "", ""), "'centre' is not an area id"),
        ((stores[0], "", "", "", ""), "not an area id"),
        ((stores[0], AREA, "", "maybe", ""), "yes, no or nothing"),
    ):
        _write(tmp_path / "places.csv", header, row)
        refused = _run(*job)
        assert refused.returncode == 1
        assert "places.csv, line 2" in refused.stderr and message in refused.stderr


async def test_migration_0012_downgrades_and_reapplies_with_data(
    engine: AsyncEngine, committed: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    def alembic(*arguments: str) -> None:
        result = _run("alembic", *arguments, url=DB_SYNC_URL)
        assert result.returncode == 0, result.stderr

    reasons = text("SELECT superseded_reason FROM proposals ORDER BY sequence_number")
    # Its own connections, so none in the shared pool remember the dropped columns.
    own = create_async_engine(DB_URL)
    try:
        async with AsyncSession(own, expire_on_commit=False) as db:
            await _add(db, "far", 1, FAR)
            other = uuid.UUID(await _add(db, "far2", 2, FAR, exact_point=True, is_chain=True))
            await _add(db, "far3", 2, FAR)
            _set_clock(monkeypatch, EVENING)
            await get_or_create_session(db, committed, KEY, area=AREA)
            await get_or_create_session(db, committed, KEY, area=FAR)
            _set_clock(monkeypatch, MORNING)
            await get_or_create_session(
                db, committed, KEY, area=FAR, offering_id=other, repick=True
            )
            assert list(await db.scalars(reasons)) == ["area_changed", "closer_pick", None]
        alembic("downgrade", "0011")
        async with own.connect() as conn:
            assert list(await conn.scalars(reasons)) == ["place_removed", "place_removed", None]
            columns = await conn.scalars(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'pilot_places'"
                )
            )
            assert set(columns) == {"place_id", "area", "recommended", "decided_at"}
        await own.dispose()
        alembic("upgrade", "head")
        async with AsyncSession(own) as db:
            rows = await db.execute(select(PilotPlace.exact_point, PilotPlace.is_chain))
            assert {tuple(row) for row in rows} == {(False, False)}
            assert list(await db.scalars(reasons)) == ["place_removed", "place_removed", None]
        assert "No new upgrade operations" in _run("alembic", "check", url=DB_SYNC_URL).stdout
    finally:
        alembic("upgrade", "head")
        await own.dispose()
