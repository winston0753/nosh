"""Onboarding, dish suggestions and pilot facts against a real PostgreSQL (D063, D064)."""

from __future__ import annotations

import asyncio
import contextlib
import csv
import os
import subprocess
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import delete, event, func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.catalog.service import merge_dishes
from app.config import get_settings
from app.core.database import get_db
from app.core.errors import NoshError
from app.main import create_app
from app.menus.models import MenuItem
from app.menus.service import MEALME, PULLED_AS, purge_source
from app.offerings.models import DishOffering
from app.offerings.service import unpublish_offerings
from app.places.models import PilotPlace, Place, PlaceDishExclusion, PlaceHours
from app.places.service import load_fixture_data
from app.schedules.models import MealSchedule
from app.suggestions.models import Proposal, ProposalResponse, SuggestionSession
from app.suggestions.service import get_or_create_session, record_response
from app.users.models import Profile
from app.users.service import delete_product_data
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.dish_samples import AREA, add_place, load_dishes, publish

pytestmark = pytest.mark.integration

KEY = "2030-01-09#lunch"  # A Wednesday, so the moment is the window's start.
LUNCH = {
    "meal_type": "lunch",
    "enabled": True,
    "local_window_start": "12:00",
    "local_window_end": "14:00",
    "active_days": [0, 1, 2, 3, 4, 5, 6],
}


@pytest.fixture(autouse=True)
def publishable(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("AUTH_LOCAL_DEV", "true")
    monkeypatch.setenv("APP_ENVIRONMENT", "test")
    monkeypatch.setenv("OFFERING_PUBLISHABLE_SOURCES", MEALME)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


class User:
    """One signed-in person and what the app would send for them."""

    def __init__(self, http: AsyncClient) -> None:
        self.id = uuid.uuid4()
        self._http = http

    async def call(self, method: str, path: str, **options: Any) -> Response:
        headers = {"Authorization": f"Bearer {self.id}"}
        return await self._http.request(method, f"/v1{path}", headers=headers, **options)

    async def ok(self, method: str, path: str, **options: Any) -> dict[str, Any]:
        response = await self.call(method, path, **options)
        assert response.is_success, response.text
        answer: dict[str, Any] = response.json()
        return answer

    async def onboard(self, *loved: int, limits: tuple[str, ...] = ()) -> dict[str, Any]:
        body = {"food_limits": limits, "loved_dish_ids": loved, "completed": True}
        return await self.ok("PUT", "/me/onboarding", json=body)

    async def schedule(self, **changes: Any) -> dict[str, Any]:
        body = {"time_zone": "America/Los_Angeles", "meals": [{**LUNCH, **changes}]}
        return await self.ok("PUT", "/me/meal-schedule", json=body)

    async def open(self, key: str = KEY) -> dict[str, Any]:
        body = {"meal_window_key": key, "area": AREA}
        return await self.ok("POST", "/suggestion-sessions", json=body)

    async def respond(
        self, proposal: dict[str, Any], response: str, event_id: str | None = None
    ) -> Response:
        return await self.call(
            "POST",
            f"/proposals/{proposal['id']}/responses",
            json={"response": response, "client_event_id": event_id or str(uuid.uuid4())},
        )

    async def another(self, proposal: dict[str, Any]) -> dict[str, Any]:
        response = await self.respond(proposal, "another")
        assert response.status_code == 201, response.text
        answer: dict[str, Any] = response.json()
        return answer


@pytest_asyncio.fixture
async def http(db: AsyncSession) -> AsyncIterator[AsyncClient]:
    await load_dishes(db)
    application = create_app()
    application.dependency_overrides[get_db] = lambda: db
    async with AsyncClient(transport=ASGITransport(app=application), base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def user(http: AsyncClient) -> User:
    """Loves dish 1 and eats lunch for up to $25."""
    user = User(http)
    await user.onboard(1)
    await user.schedule()
    return user


async def _fill_area(db: AsyncSession) -> dict[int, uuid.UUID]:
    """Dish 1 to 6, each at its own restaurant, for $11 to $16.  Returns the places."""
    places = {}
    for dish_id in range(1, 7):
        places[dish_id] = await add_place(db, f"s{dish_id}")
        await publish(db, places[dish_id], dish_id, (f"Menu {dish_id}", None, 1000 + dish_id * 100))
    await db.commit()
    return places


async def _proposals(db: AsyncSession, session: dict[str, Any]) -> list[Proposal]:
    found = await db.scalars(
        select(Proposal)
        .where(Proposal.suggestion_session_id == uuid.UUID(session["id"]))
        .order_by(Proposal.sequence_number)
        .execution_options(populate_existing=True)
    )
    return list(found)


def _error(response: Response) -> tuple[int, str, str | None]:
    body = response.json()
    return response.status_code, body["code"], body.get("field")


# ---------------------------------------------------------------------------
# Onboarding
# ---------------------------------------------------------------------------


async def test_onboarding_is_replaced_whole_and_stays_complete(http: AsyncClient) -> None:
    user = User(http)
    assert await user.ok("GET", "/me/onboarding") == {
        "state": "pending",
        "food_limits": [],
        "loved_dishes": [],
    }
    body = {
        "food_limits": ["dairy", "pork", "pork"],
        "loved_dish_ids": [5, 1, 1],
        "completed": False,
    }
    first = await user.ok("PUT", "/me/onboarding", json=body)
    assert (first["state"], first["food_limits"]) == ("pending", ["pork", "dairy"])
    assert first["loved_dishes"][0] == {
        "id": 1,
        "name": "Loved pasta",
        "home_country": "Italy",
        "region": "Southern Europe",
        "description": "A test dish.",
        "us_familiarity": 1,
    }
    assert [dish["id"] for dish in first["loved_dishes"]] == [1, 5]
    assert await user.ok("PUT", "/me/onboarding", json=body) == first
    assert await user.ok("GET", "/me/onboarding") == first
    assert await User(http).ok("GET", "/me/onboarding") != first

    # Skipping, then editing later.
    assert (await user.onboard())["loved_dishes"] == []
    later = await user.ok("PUT", "/me/onboarding", json={**body, "loved_dish_ids": [2]})
    assert (later["state"], [dish["id"] for dish in later["loved_dishes"]]) == ("complete", [2])
    assert (await user.ok("GET", "/me"))["onboarding_state"] == "complete"


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"loved_dish_ids": [1, 999]}, "loved_dish_ids"),
        ({"loved_dish_ids": [2**40]}, "loved_dish_ids.0"),
        ({"loved_dish_ids": [1] * 51}, "loved_dish_ids"),
        ({"food_limits": ["nuts"]}, "food_limits.0"),
    ],
)
async def test_onboarding_refuses_what_it_does_not_know(
    http: AsyncClient, changes: dict[str, Any], field: str
) -> None:
    user = User(http)
    body = {"food_limits": ["pork"], "loved_dish_ids": [1], "completed": True, **changes}
    refused = await user.call("PUT", "/me/onboarding", json=body)
    assert _error(refused) == (422, "validation_error", field)
    assert (await user.ok("GET", "/me/onboarding"))["state"] == "pending"


async def test_a_merged_pin_is_the_dish_it_became(http: AsyncClient, db: AsyncSession) -> None:
    user = User(http)
    await user.onboard(2, 4)
    await merge_dishes(db, 2, 1)
    await merge_dishes(db, 4, 1)
    pinned = (await user.ok("GET", "/me/onboarding"))["loved_dishes"]
    assert [dish["id"] for dish in pinned] == [1]
    assert [dish["id"] for dish in (await user.onboard(2, 5))["loved_dishes"]] == [1, 5]


async def test_dishes_to_pin_take_turns_between_regions(http: AsyncClient) -> None:
    user = User(http)
    dishes = (await user.ok("GET", "/onboarding/dishes"))["dishes"]
    # Best known first in each region.  A side is left out.
    assert [dish["id"] for dish in dishes] == [1, 5, 2, 6, 3, 4]
    few = (await user.ok("GET", "/onboarding/dishes", params={"limit": 2}))["dishes"]
    assert few == dishes[:2]
    assert (await http.get("/v1/onboarding/dishes")).status_code == 401


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("PASTA", [1, 2, 3, 4]),
        ("no", [5]),
        ("creme", [2]),  # an alias, without its accent
        ("crème p", [2]),
        ("pa", [1, 2, 3, 4]),
        ("rice", [6]),
        ("so", [5]),
        ("%a", []),
        ("_o", []),
        ("\u0301\u0301", []),  # only accents
        ("\u00b4\u00b4", []),
    ],
)
async def test_dish_search(http: AsyncClient, query: str, expected: list[int]) -> None:
    found = await User(http).ok("GET", "/dishes/search", params={"q": query})
    assert [dish["id"] for dish in found["dishes"]] == expected


async def test_dish_search_order_length_and_merges(http: AsyncClient, db: AsyncSession) -> None:
    user = User(http)

    async def ids(q: str, **more: Any) -> list[int]:
        found = await user.ok("GET", "/dishes/search", params={"q": q, **more})
        return [dish["id"] for dish in found["dishes"]]

    assert await ids("pasta", limit=1) == [1]
    await merge_dishes(db, 6, 5)
    assert await ids("rice bowl") == [5]  # the merged name is now an alias
    for query in ("p", " p ", "x" * 81, "pa\0sta"):
        refused = await user.call("GET", "/dishes/search", params={"q": query})
        assert _error(refused) == (422, "validation_error", "q")


# ---------------------------------------------------------------------------
# Price limit in the schedule
# ---------------------------------------------------------------------------


async def test_price_limit_defaults_to_25_dollars_and_bumps_the_version(http: AsyncClient) -> None:
    user = User(http)

    async def put(**changes: Any) -> tuple[int | None, int]:
        (meal,) = (await user.schedule(**changes))["meals"]
        return meal["price_limit_cents"], meal["version"]

    assert await put() == (2500, 1)
    assert await put(price_limit_cents=2500) == (2500, 1)
    assert await put(price_limit_cents=None) == (None, 2)
    assert await put(price_limit_cents=1500) == (1500, 3)
    for bad in (99, 100_001):
        body = {
            "time_zone": "America/Los_Angeles",
            "meals": [{**LUNCH, "price_limit_cents": bad}],
        }
        assert (await user.call("PUT", "/me/meal-schedule", json=body)).status_code == 422


# ---------------------------------------------------------------------------
# The dish loop
# ---------------------------------------------------------------------------


async def test_a_meal_from_the_first_pick_to_the_third_another(
    user: User, db: AsyncSession
) -> None:
    places = await _fill_area(db)
    await publish(
        db, await add_place(db, "side"), 7, ("Side salad", None, 900)
    )  # never a meal by itself
    session = await user.open()
    first = session["current_proposal"]
    assert {key: session[key] for key in ("state", "area", "anchor_source", "policy_version")} == {
        "state": "active",
        "area": AREA,
        "anchor_source": "area",
        "policy_version": "dish_v1",
    }
    assert (session["picks_left"], session["nothing_fits"]) == (3, None)
    assert first["kind_of_proposal"] == "dish"
    assert (first["place_id"], first["place_name"]) == (str(places[1]), "Store s1")
    assert (first["cuisine_name"], first["distance_meters"]) == ("", None)
    assert first["dish"] == {
        "id": 1,
        "name": "Loved pasta",
        "home_country": "Italy",
        "region": "Southern Europe",
        "description": "A test dish.",
        "menu_names": ["Menu 1"],
        "price_cents": 1100,
        "open_until": "22:00",
        "pick_kind": "familiar",
        "is_new": False,
        "like_dish": None,
        "shared_ingredients": [],
    }
    assert await user.open() == session
    assert await user.ok("GET", f"/suggestion-sessions/{session['id']}") == session

    event_id = str(uuid.uuid4())
    answer = (await user.respond(first, "another", event_id)).json()
    second = answer["next_proposal"]
    assert (answer["session_state"], second["dish"]["pick_kind"]) == ("active", "adjacent")
    assert second["dish"]["is_new"]
    assert second["dish"]["like_dish"] == {"id": 1, "name": "Loved pasta"}
    assert second["dish"]["shared_ingredients"] == ["pasta", "black pepper"]
    # A replay returns the pick that was stored.
    assert (await user.respond(first, "another", event_id)).json() == answer
    third = (await user.another(second))["next_proposal"]
    assert (await user.open())["picks_left"] == 1

    # Three different dishes and restaurants, and then no more.
    assert len({p["dish"]["id"] for p in (first, second, third)}) == 3
    assert len({p["place_id"] for p in (first, second, third)}) == 3
    last = await user.another(third)
    assert (last["session_state"], last["next_proposal"]) == ("exhausted", None)
    assert last["no_candidates"]
    ended = await user.open()
    assert (ended["state"], ended["picks_left"]) == ("exhausted", 0)
    assert (ended["current_proposal"], ended["nothing_fits"]) == (None, None)
    assert len(await _proposals(db, session)) == 3


async def test_go_is_final_and_not_today_ends_the_meal(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    session = await user.open()
    went = await user.respond(session["current_proposal"], "go")
    assert (went.status_code, went.json()["session_state"]) == (201, "accepted")
    # Even when the dish goes away, an accepted pick is not replaced (D037).
    await unpublish_offerings(db, store=None)
    again = await user.open()
    assert (again["state"], again["picks_left"], again["current_proposal"]) == ("accepted", 0, None)
    refused = await user.respond(session["current_proposal"], "another")
    assert _error(refused)[:2] == (409, "conflict")

    other = await user.open("2030-01-10#lunch")
    assert other["state"] == "no_candidates"


async def test_a_dish_shown_yesterday_is_not_repeated_today(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    yesterday = (await user.open("2030-01-08#lunch"))["current_proposal"]["dish"]
    today = (await user.open())["current_proposal"]["dish"]
    assert (yesterday["pick_kind"], today["pick_kind"]) == ("familiar", "adjacent")


async def test_been_here_is_not_a_response_to_a_dish(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    session = await user.open()
    refused = await user.respond(session["current_proposal"], "been_here")
    assert _error(refused) == (422, "validation_error", "response")
    assert await user.open() == session


async def test_another_user_cannot_see_answer_or_raise(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    await _fill_area(db)
    session = await user.open()
    path = f"/suggestion-sessions/{session['id']}"
    stranger = User(http)
    raised = {"price_limit_cents": 3000}
    assert (await stranger.call("GET", path)).status_code == 403
    assert (await stranger.call("POST", f"{path}/price-raise", json=raised)).status_code == 403
    assert (await stranger.respond(session["current_proposal"], "go")).status_code == 403


async def test_a_session_needs_an_area_or_a_location(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    await load_fixture_data(db)
    here = {"latitude": 37.759, "longitude": -122.419}
    path = "/suggestion-sessions"
    for body in ({}, {"area": AREA, "location": here}):
        refused = await user.call("POST", path, json={"meal_window_key": KEY, **body})
        assert _error(refused) == (422, "validation_error", "location")
    refused = await user.call("POST", path, json={"meal_window_key": KEY, "area": "elsewhere"})
    assert _error(refused) == (422, "validation_error", "area")

    # A location still gives a restaurant, and the window keeps its one session.
    located = await user.ok("POST", path, json={"meal_window_key": KEY, "location": here})
    proposal = located["current_proposal"]
    assert (proposal["kind_of_proposal"], proposal["dish"]) == ("restaurant", None)
    assert (located["policy_version"], located["anchor_source"]) == ("policy_v0", "device")
    assert (located["area"], located["picks_left"], located["nothing_fits"]) == (None, None, None)
    assert await user.open() == located
    raised = await user.call(
        "POST", f"{path}/{located['id']}/price-raise", json={"price_limit_cents": 3000}
    )
    assert _error(raised)[:2] == (422, "invalid_state_transition")


async def test_a_nul_character_is_refused(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    first = (await user.open())["current_proposal"]
    body = {"meal_window_key": KEY, "area": f"{AREA}\0"}
    refused = await user.call("POST", "/suggestion-sessions", json=body)
    assert _error(refused) == (422, "validation_error", "area")
    refused = await user.respond(first, "go", "event\0")
    assert _error(refused) == (422, "validation_error", "client_event_id")


async def test_only_what_is_published_in_the_area_is_served(
    user: User, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = await add_place(db, "kept")
    pending = await publish(db, kept, 1, ("Menu", None, 1200))
    await db.execute(
        update(DishOffering).where(DishOffering.id == pending).values(published_at=None)
    )
    refused = await add_place(db, "refused")
    await publish(db, refused, 2, ("Menu", None, 1200))
    await db.execute(
        update(PilotPlace)
        .where(PilotPlace.place_id == refused)
        .values(recommended=False, decided_at=func.now())
    )
    await publish(db, await add_place(db, "outside", area=None), 3, ("Menu", None, 1200))
    await publish(db, await add_place(db, "far", area="south"), 4, ("Menu", None, 1200))
    expired = await publish(db, await add_place(db, "expired"), 5, ("Old", None, 1200))
    await db.execute(update(MenuItem).where(MenuItem.name == "Old").values(expires_at=func.now()))
    session = await user.open()
    assert (session["state"], session["nothing_fits"]) == (
        "no_candidates",
        {"blocked_by": ["none_published"], "price_raise": None},
    )

    # It looks again when asked again, but not when read.
    await db.execute(
        update(DishOffering).where(DishOffering.id == expired).values(reviewed_lines=["other"])
    )
    await db.execute(
        update(DishOffering).where(DishOffering.id == pending).values(published_at=func.now())
    )
    read = await user.ok("GET", f"/suggestion-sessions/{session['id']}")
    assert read["state"] == "no_candidates"
    monkeypatch.setenv("OFFERING_PUBLISHABLE_SOURCES", "")
    get_settings.cache_clear()
    assert (await user.open())["state"] == "no_candidates"
    monkeypatch.setenv("OFFERING_PUBLISHABLE_SOURCES", MEALME)
    get_settings.cache_clear()
    found = await user.open()
    assert (found["state"], found["current_proposal"]["dish"]["id"]) == ("active", 1)


async def test_menu_wording_price_and_exclusions_decide(user: User, db: AsyncSession) -> None:
    await user.onboard(1, limits=("pork",))
    place = await add_place(db, "a")
    await publish(
        db, place, 1, ("Big pasta", None, 1900), ("Pasta", None, 1300), ("Kids Pasta", None, 900)
    )
    await publish(db, await add_place(db, "e"), 1, ("Pasta (half pan)", None, 1200))
    # The catalog says no pork; this restaurant's menu does.
    await publish(db, await add_place(db, "b"), 4, ("Pasta", "with bacon", 1300))
    await publish(db, await add_place(db, "c"), 5, ("Soup", None, 300))  # looks wrong
    starter = await add_place(db, "d")
    await publish(db, starter, 6, ("Bowl", None, 1300))
    await merge_dishes(db, 3, 6)
    db.add(PlaceDishExclusion(place_id=starter, dish_id=3, meal_type="lunch"))
    await db.commit()

    session = await user.open()
    dish = session["current_proposal"]["dish"]
    assert (dish["menu_names"], dish["price_cents"]) == (["Pasta", "Big pasta"], 1300)
    answer = await user.another(session["current_proposal"])
    assert answer["session_state"] == "exhausted"
    ended = await user.open()
    assert ended["picks_left"] == 2
    assert set(ended["nothing_fits"]["blocked_by"]) == {"food_limits", "already_seen"}


async def test_nothing_of_the_menu_is_copied_to_the_proposal(user: User, db: AsyncSession) -> None:
    await publish(db, await add_place(db, "a"), 1, ("Secret Wording", "Hidden text", 1234))
    (proposal,) = await _proposals(db, await user.open())
    stored = {c.key: getattr(proposal, c.key) for c in Proposal.__table__.columns}
    assert not any(word in str(stored) for word in ("Secret", "Hidden", "1234"))
    assert stored["pick_kind"] == "familiar"
    assert stored["candidate_snapshot"] == {
        "policy_version": "dish_v1",
        "loosened": 0,
        "offer_count": 1,
        "held_back": {},
        "is_new": False,
        "like_dish_id": None,
        "shared_ingredients": [],
    }


# ---------------------------------------------------------------------------
# Superseding
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "reason", ["unpublished", "closed", "limits_changed", "price_changed", "place_removed"]
)
async def test_a_pick_that_no_longer_fits_is_replaced_when_the_app_asks(
    user: User, db: AsyncSession, reason: str
) -> None:
    places = await _fill_area(db)
    await user.onboard(2)  # so the first pick is dish 2, which has pork
    session = await user.open()
    old = session["current_proposal"]
    assert old["dish"]["id"] == 2

    if reason == "unpublished":
        await unpublish_offerings(db, store=f"{AREA}/s2")
    elif reason == "closed":
        await db.execute(delete(PlaceHours).where(PlaceHours.place_id == places[2]))
    elif reason == "limits_changed":
        await user.onboard(2, limits=("pork",))
    elif reason == "price_changed":
        await db.execute(update(MenuItem).where(MenuItem.name == "Menu 2").values(price_cents=2600))
    else:
        await db.execute(
            update(PilotPlace)
            .where(PilotPlace.place_id == places[2])
            .values(recommended=False, decided_at=func.now())
        )
    await db.commit()

    # Reading changes nothing.  A Go is refused, and nothing is written.
    read = await user.ok("GET", f"/suggestion-sessions/{session['id']}")
    assert read["current_proposal"]["id"] == old["id"]
    assert _error(await user.respond(old, "go"))[:2] == (409, "proposal_stale")
    (stored,) = await _proposals(db, session)
    assert stored.superseded_at is None
    assert await db.scalar(select(func.count()).select_from(ProposalResponse)) == 0

    replaced = await user.open()
    new = replaced["current_proposal"]
    assert (replaced["id"], replaced["state"], replaced["picks_left"]) == (
        session["id"],
        "active",
        3,
    )
    assert (new["sequence_number"], new["dish"]["id"] != 2) == (2, True)
    assert await user.open() == replaced
    first, second = await _proposals(db, session)
    assert (first.superseded_reason, first.superseded_at is None) == (reason, False)
    assert second.superseded_reason is None

    # The replaced pick can no longer be answered; the new one can.
    for response in ("go", "another", "not_today"):
        assert _error(await user.respond(old, response))[:2] == (409, "proposal_stale")
    assert (await user.respond(new, "go")).json()["session_state"] == "accepted"


async def test_another_is_accepted_for_a_stale_pick(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    first = (await user.open())["current_proposal"]
    await unpublish_offerings(db, store=f"{AREA}/s1")
    assert (await user.another(first))["next_proposal"]["dish"]["id"] != 1


async def test_a_replaced_pick_without_a_successor_closes_the_session(
    user: User, db: AsyncSession
) -> None:
    await publish(db, await add_place(db, "a"), 1, ("Menu", None, 1200))
    old = (await user.open())["current_proposal"]
    await unpublish_offerings(db, store=None)
    ended = await user.open()
    assert (ended["state"], ended["current_proposal"], ended["picks_left"]) == (
        "no_candidates",
        None,
        3,
    )
    assert _error(await user.respond(old, "go"))[:2] == (409, "proposal_stale")


@pytest.mark.parametrize("change", ["removed", "disabled"])
async def test_a_meal_that_is_off_keeps_its_session_but_picks_nothing(
    user: User, db: AsyncSession, change: str
) -> None:
    await _fill_area(db)
    sessions = [await user.open(f"2030-01-{day:02}#lunch") for day in (9, 10, 11)]
    if change == "removed":
        await user.schedule(
            meal_type="dinner", local_window_start="18:00", local_window_end="20:00"
        )
    else:
        await user.schedule(enabled=False)

    # The same session, also when its pick could no longer be eaten.
    going, declined, skipped = (session["current_proposal"] for session in sessions)
    await unpublish_offerings(db, store=f"{AREA}/s{declined['dish']['id']}")
    for session in sessions:
        again = await user.open(session["meal_window_key"])
        assert (again["id"], again["state"]) == (session["id"], "active")
        assert again["current_proposal"]["id"] == session["current_proposal"]["id"]
    assert (again["current_proposal"]["dish"]["open_until"] is None) == (change == "removed")

    went = await user.respond(going, "go")
    if change == "removed":  # Nothing is left to check the pick against.
        assert _error(went)[:2] == (409, "proposal_stale")
    else:
        assert went.json()["session_state"] == "accepted"
    ended = await user.another(declined)
    assert (ended["session_state"], ended["next_proposal"]) == ("exhausted", None)
    assert (await user.respond(skipped, "not_today")).json()["session_state"] == "skipped"
    raised = await user.call(
        "POST",
        f"/suggestion-sessions/{sessions[1]['id']}/price-raise",
        json={"price_limit_cents": 3000},
    )
    assert _error(raised) == (422, "validation_error", "meal_window_key")
    body = {"meal_window_key": "2030-01-14#lunch", "area": AREA}
    new = await user.call("POST", "/suggestion-sessions", json=body)
    assert _error(new) == (422, "validation_error", "meal_window_key")

    # Turned on again, the meal goes on where it was.
    await user.schedule()
    assert (await user.open("2030-01-10#lunch"))["picks_left"] == 2


async def test_a_replayed_another_gives_the_pick_that_is_open_now(
    user: User, db: AsyncSession
) -> None:
    await _fill_area(db)
    first = (await user.open())["current_proposal"]
    second = (await user.respond(first, "another", "event")).json()["next_proposal"]
    await unpublish_offerings(db, store=f"{AREA}/s{second['dish']['id']}")
    third = (await user.open())["current_proposal"]
    assert third["id"] != second["id"]
    for event_id in ("event", "a new event"):
        replayed = (await user.respond(first, "another", event_id)).json()
        assert (replayed["session_state"], replayed["next_proposal"]) == ("active", third)

    await user.respond(third, "go")
    replayed = (await user.respond(first, "another", "event")).json()
    assert (replayed["session_state"], replayed["next_proposal"]) == ("accepted", None)


# ---------------------------------------------------------------------------
# Nothing fits, and the price raise
# ---------------------------------------------------------------------------


async def test_price_raise_reopens_the_meal_for_that_day_only(user: User, db: AsyncSession) -> None:
    await publish(db, await add_place(db, "a"), 1, ("Menu 1", None, 2600))
    await publish(db, await add_place(db, "b"), 2, ("Menu 2", None, 2900))
    await publish(db, await add_place(db, "c"), 4, ("Menu 4", None, None))
    session = await user.open()
    assert (session["state"], session["nothing_fits"]) == (
        "no_candidates",
        {"blocked_by": ["price"], "price_raise": {"price_limit_cents": 3000, "dish_count": 2}},
    )
    path = f"/suggestion-sessions/{session['id']}/price-raise"
    for not_higher in (2000, 2500):
        refused = await user.call("POST", path, json={"price_limit_cents": not_higher})
        assert _error(refused) == (422, "validation_error", "price_limit_cents")

    raised = await user.ok("POST", path, json={"price_limit_cents": 3000})
    assert (raised["state"], raised["nothing_fits"], raised["picks_left"]) == ("active", None, 3)
    assert raised["current_proposal"]["dish"]["price_cents"] == 2600
    assert await user.ok("POST", path, json={"price_limit_cents": 3000}) == raised
    assert await user.open() == raised  # the pick fits the raised limit
    assert (await user.ok("GET", "/me/meal-schedule"))["meals"][0]["price_limit_cents"] == 2500

    # With a pick open, a raise keeps it.
    higher = await user.ok("POST", path, json={"price_limit_cents": 4000})
    assert higher == raised
    second = (await user.another(raised["current_proposal"]))["next_proposal"]
    # A dish without a price stays out at any raise.
    assert (await user.another(second))["session_state"] == "exhausted"
    again = await user.ok("POST", path, json={"price_limit_cents": 5000})
    assert (again["state"], again["picks_left"]) == ("exhausted", 1)

    assert (await user.open("2030-01-10#lunch"))["state"] == "no_candidates"


async def test_no_price_raise_after_go_or_three_picks(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    session = await user.open()
    body = {"price_limit_cents": 3000}
    await user.respond(session["current_proposal"], "go")
    refused = await user.call(
        "POST", f"/suggestion-sessions/{session['id']}/price-raise", json=body
    )
    assert _error(refused)[:2] == (422, "invalid_state_transition")

    session = await user.open("2030-01-10#lunch")
    proposal = session["current_proposal"]
    for _ in range(3):
        proposal = (await user.another(proposal))["next_proposal"]
    refused = await user.call(
        "POST", f"/suggestion-sessions/{session['id']}/price-raise", json=body
    )
    assert _error(refused)[:2] == (422, "invalid_state_transition")


async def test_any_price_shows_a_dish_without_one(user: User, db: AsyncSession) -> None:
    await publish(db, await add_place(db, "a"), 1, ("Menu 1", None, None))
    assert (await user.open())["nothing_fits"] == {"blocked_by": ["price"], "price_raise": None}
    await user.schedule(price_limit_cents=None)
    dish = (await user.open())["current_proposal"]["dish"]
    assert (dish["menu_names"], dish["price_cents"]) == (["Menu 1"], None)


async def test_a_holiday_has_no_picks(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    session = await user.open("2030-12-25#lunch")
    assert (session["state"], session["nothing_fits"]) == (
        "no_candidates",
        {"blocked_by": ["holiday"], "price_raise": None},
    )


# ---------------------------------------------------------------------------
# Deletion and purge
# ---------------------------------------------------------------------------


async def test_product_data_deletion_removes_limits_pins_and_dish_sessions(
    user: User, http: AsyncClient, db: AsyncSession
) -> None:
    await _fill_area(db)
    other = User(http)
    await other.onboard(5, limits=("beef",))
    await user.onboard(1, limits=("beef",))
    await user.another((await user.open())["current_proposal"])
    assert (await user.call("DELETE", "/me/product-data")).status_code == 204
    assert await user.ok("GET", "/me/onboarding") == {
        "state": "pending",
        "food_limits": [],
        "loved_dishes": [],
    }
    assert await db.scalar(select(func.count()).select_from(Proposal)) == 0
    assert (await other.ok("GET", "/me/onboarding"))["food_limits"] == ["beef"]


async def test_purge_keeps_the_place_and_the_dish_of_a_pick(user: User, db: AsyncSession) -> None:
    places = await _fill_area(db)
    session = await user.open()
    report = await purge_source(db, MEALME, apply=True)
    assert (report.offerings, report.places, report.places_kept_referenced) == (6, 5, 1)
    await db.commit()

    # The place the pick names is left, with our own facts about it.
    (kept,) = await db.scalars(select(PilotPlace.place_id))
    assert kept == places[1]
    (stored,) = await _proposals(db, session)
    assert (stored.offering_id, stored.dish_id) == (None, 1)
    card = (await user.ok("GET", f"/suggestion-sessions/{session['id']}"))["current_proposal"]
    assert (card["dish"]["name"], card["dish"]["menu_names"]) == ("Loved pasta", [])
    assert card["dish"]["price_cents"] is None

    ended = await user.open()
    assert ended["nothing_fits"]["blocked_by"] == ["none_published"]
    (stored,) = await _proposals(db, session)
    assert stored.superseded_reason == "unpublished"


async def test_database_rules(user: User, db: AsyncSession) -> None:
    await _fill_area(db)
    (good,) = await _proposals(db, await user.open())
    for changes in (
        {"dish_id": None},
        {"pick_kind": None},
        {"pick_kind": "best"},
        {"superseded_at": datetime.now(UTC)},
        {"superseded_at": datetime.now(UTC), "superseded_reason": "bored"},
    ):
        with pytest.raises(IntegrityError):
            async with db.begin_nested():
                await db.execute(update(Proposal).where(Proposal.id == good.id).values(**changes))


# ---------------------------------------------------------------------------
# Committed data: two requests at a time, the job and the migration
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def committed(engine: AsyncEngine) -> AsyncIterator[uuid.UUID]:
    """An area and one user that several connections can see.  Removed afterwards."""
    user_id = uuid.uuid4()
    async with AsyncSession(engine) as db:
        await load_dishes(db)
        await _fill_area(db)
        dinner = {"meal_type": "dinner", "local_window_start": "18:00", "local_window_end": "20:00"}
        for meal in (LUNCH, {**LUNCH, **dinner}):
            db.add(MealSchedule(user_id=user_id, time_zone="America/Los_Angeles", **meal))
        await db.commit()
    yield user_id
    async with AsyncSession(engine) as db, db.begin():
        await db.execute(delete(Profile).where(Profile.user_id == user_id))
        await db.execute(delete(MealSchedule).where(MealSchedule.user_id == user_id))
        await load_dishes(db)  # empties what refers to a dish, too
        await db.execute(delete(SuggestionSession).where(SuggestionSession.user_id == user_id))
        await db.execute(delete(Place).where(Place.metadata_[PULLED_AS].astext.like(f"{AREA}/%")))


async def test_simultaneous_requests_make_one_session_and_one_next_pick(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    async def opened() -> uuid.UUID:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            session = await get_or_create_session(db, committed, KEY, area=AREA)
            (proposal,) = session.proposals
            return proposal.id

    first, again = await asyncio.gather(opened(), opened())
    assert first == again

    async def another(event_id: str) -> uuid.UUID:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            outcome = await record_response(db, first, committed, "another", event_id)
            assert outcome.next_proposal is not None
            return outcome.next_proposal.id

    assert len(set(await asyncio.gather(another("one"), another("two"), another("one")))) == 1
    async with AsyncSession(engine) as db:
        assert await db.scalar(select(func.count()).select_from(Proposal)) == 2


async def test_simultaneous_lunch_and_dinner_never_offer_the_same_dish(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    async def opened(key: str) -> tuple[uuid.UUID, int | None]:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            (proposal,) = (await get_or_create_session(db, committed, key, area=AREA)).proposals
            return proposal.id, proposal.dish_id

    async def another(proposal_id: uuid.UUID) -> int | None:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            outcome = await record_response(db, proposal_id, committed, "another", str(proposal_id))
            assert outcome.next_proposal is not None
            assert outcome.next_proposal.dish is not None
            return outcome.next_proposal.dish.id

    for day in ("08", "09", "10"):
        (lunch, one), (dinner, other) = await asyncio.gather(
            opened(f"2030-01-{day}#lunch"), opened(f"2030-01-{day}#dinner")
        )
        third, fourth = await asyncio.gather(another(lunch), another(dinner))
        assert len({one, other, third, fourth}) == 4


async def test_deleting_while_picking_does_not_deadlock(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        await get_or_create_session(db, committed, KEY, area=AREA)

    async def pick() -> None:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            with contextlib.suppress(NoshError):  # Not found, or no schedule: deleted first.
                await get_or_create_session(db, committed, KEY, area=AREA)

    async def remove() -> None:
        async with AsyncSession(engine) as db:
            await delete_product_data(db, committed)

    await asyncio.gather(pick(), pick(), remove(), pick())


async def test_a_pick_is_answered_or_replaced_but_never_both(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        session = await get_or_create_session(db, committed, KEY, area=AREA)
        (old,) = session.proposals
        await unpublish_offerings(db, store=None)
        await db.commit()

    async def replace() -> None:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            await get_or_create_session(db, committed, KEY, area=AREA)

    async def not_today() -> str:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            try:
                await record_response(db, old.id, committed, "not_today", "event")
            except NoshError as exc:
                return exc.code
            return "answered"

    answer, *_ = await asyncio.gather(not_today(), replace(), replace())
    async with AsyncSession(engine) as db:
        stored = await db.get_one(Proposal, old.id)
        state = await db.scalar(select(SuggestionSession.state))
        assert (answer, stored.superseded_reason, state) in [
            ("answered", None, "skipped"),
            ("proposal_stale", "unpublished", "no_candidates"),
        ]


async def test_reading_a_session_writes_nothing(engine: AsyncEngine, committed: uuid.UUID) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as db:
        session = await get_or_create_session(db, committed, KEY, area=AREA)
        await unpublish_offerings(db, store=None)
        await db.commit()
    statements: list[str] = []

    def note(*arguments: Any) -> None:
        statements.append(arguments[2])

    async def own_db() -> AsyncIterator[AsyncSession]:
        async with AsyncSession(engine, expire_on_commit=False) as db:
            yield db

    application = create_app()
    application.dependency_overrides[get_db] = own_db
    event.listen(engine.sync_engine, "before_cursor_execute", note)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=application), base_url="http://test"
        ) as http:
            read = await http.get(
                f"/v1/suggestion-sessions/{session.id}",
                headers={"Authorization": f"Bearer {committed}"},
            )
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", note)
    assert read.json()["current_proposal"] is not None
    assert statements
    assert all(statement.lstrip().startswith("SELECT") for statement in statements)
    assert not any("FOR UPDATE" in statement for statement in statements)


def _job(folder: Path, *arguments: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            *("uv", "run", "--frozen", "python", "-m", "jobs.load_place_facts.loader"),
            *(str(folder), *arguments),
        ],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": DB_URL},
    )


def _write_facts(folder: Path, **rows: list[tuple[object, ...]]) -> None:
    headers = {
        "places": ("store", "area", "recommended"),
        "hours": (
            *("store", "weekday", "open_minute", "close_minute"),
            *("source_url", "checked_on"),
        ),
        "exclusions": ("store", "dish_id", "meal_type"),
    }
    for name, header in headers.items():
        with (folder / f"{name}.csv").open("w", newline="", encoding="utf-8") as file:
            csv.writer(file).writerows([header, *rows.get(name, [])])


async def test_place_facts_job(engine: AsyncEngine, committed: uuid.UUID, tmp_path: Path) -> None:
    async def facts() -> tuple[bool | None, str, int, int]:
        async with AsyncSession(engine) as db:
            place = await db.scalar(
                select(Place.id).where(Place.metadata_[PULLED_AS].astext == "north/s1")
            )
            pilot = await db.get_one(PilotPlace, place)
            counts = [
                await db.scalar(
                    select(func.count()).select_from(table).where(table.place_id == place)
                )
                or 0
                for table in (PlaceHours, PlaceDishExclusion)
            ]
            return pilot.recommended, pilot.area, counts[0], counts[1]

    before = await facts()
    url = "https://store.example"
    hours = [
        ("north/s1", "fri", 1020, 1560, url, "2026-12-20"),
        ("north/s1", "fri", 660, 840, url, "2026-12-20"),
    ]
    exclusions = [("north/s1", 2, "lunch"), ("north/s1", 2, "lunch")]
    places: list[tuple[object, ...]] = [("north/s1", "centre", "no")]
    _write_facts(tmp_path, places=places, hours=hours, exclusions=exclusions)
    dry = _job(tmp_path)
    assert "Dry run" in dry.stdout, dry.stderr
    assert await facts() == before == (None, "north", 7, 0)

    assert "Loaded." in _job(tmp_path, "--apply").stdout
    assert await facts() == (False, "centre", 2, 1)

    # An empty answer keeps the earlier one; everything else is replaced.
    _write_facts(tmp_path, places=[("north/s1", "north", "")])
    report = _job(tmp_path, "--apply").stdout
    assert "without hours, so never suggested: 1" in report
    assert await facts() == (False, "north", 0, 0)

    for bad, message in [
        ({"places": [("north/s1", "north", "maybe")]}, "places.csv, line 2"),
        ({"places": [("north/none", "north", "yes")]}, "place_facts_store_unknown"),
        ({"places": places, "hours": [("north/s2", *hours[0][1:])]}, "not in places.csv"),
        ({"places": places, "hours": [("north/s1", "fri", 600, 2041, url, "2026-12-20")]}, "24"),
        ({"places": places, "hours": [("north/s1", "Friday", 1, 2, url, "2026-12-20")]}, "read"),
        ({"places": places, "hours": [hours[0], hours[0]]}, "already opens"),
        ({"places": places, "exclusions": [("north/s1", 999, "lunch")]}, "dish_unknown"),
        ({"places": places, "exclusions": [("north/s1", 2, "brunch")]}, "meal_type"),
    ]:
        _write_facts(tmp_path, **bad)
        failed = _job(tmp_path, "--apply")
        assert failed.returncode == 1
        assert message in failed.stderr
    assert await facts() == (False, "north", 0, 0)


async def test_migration_0010_downgrades_without_dish_sessions_and_reapplies(
    engine: AsyncEngine, committed: uuid.UUID
) -> None:
    def alembic(*arguments: str) -> None:
        result = subprocess.run(
            ["uv", "run", "--frozen", "alembic", *arguments],
            capture_output=True,
            text=True,
            env={**os.environ, "DATABASE_URL": DB_SYNC_URL},
        )
        assert result.returncode == 0, result.stderr

    # Its own connections, so none in the shared pool remember the dropped columns.
    own = create_async_engine(DB_URL)
    try:
        async with AsyncSession(own, expire_on_commit=False) as db:
            await load_fixture_data(db)
            session = await get_or_create_session(db, committed, KEY, area=AREA)
            await record_response(db, session.proposals[0].id, committed, "another", "event")
            await get_or_create_session(
                db, committed, "2030-01-10#lunch", location=(-122.419, 37.759)
            )
        alembic("downgrade", "0009")
        async with own.connect() as conn:
            left = (
                await conn.execute(text("SELECT meal_window_key FROM suggestion_sessions"))
            ).all()
            assert [row[0] for row in left] == ["2030-01-10#lunch"]
            assert await conn.scalar(text("SELECT count(*) FROM proposals")) == 1
            assert await conn.scalar(text("SELECT to_regclass('pilot_places')")) is None
        alembic("upgrade", "head")
        async with AsyncSession(own) as db:
            plan = await db.get_one(MealSchedule, (committed, "lunch"))
            assert plan.price_limit_cents == 2500  # as every row from before
            assert (await db.scalar(select(func.count()).select_from(Proposal))) == 1
    finally:
        alembic("upgrade", "head")
        await own.dispose()
