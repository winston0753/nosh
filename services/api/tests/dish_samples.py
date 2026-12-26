"""An invented pilot area with published dishes, and a user.  No real restaurant or menu."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from httpx import AsyncClient, Response
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.loading import load_release, parse_catalog_file
from app.menus.models import MenuItem
from app.menus.service import MEALME, PULLED_AS, UNPUBLISHED
from app.offerings.mapping import line_key
from app.offerings.models import DishOffering, OfferingEvidence
from app.places.models import PilotPlace, Place, PlaceHours, PlaceSource
from tests.catalog_samples import file_bytes, raw_dish

AREA = "san-mateo"
NEXT = "burlingame-millbrae"  # A neighbor of it.
FAR = "sonoma"  # Not one.
KEY = "2030-01-09#lunch"  # A Wednesday, so the moment is the window's start.
LUNCH = {
    "meal_type": "lunch",
    "enabled": True,
    "local_window_start": "12:00",
    "local_window_end": "14:00",
    "active_days": [0, 1, 2, 3, 4, 5, 6],
}

# Like the loved dish by its pasta, cheese and pepper.
_PASTA = [["pasta", "base", 3], ["parmesan", "base", 3], ["black pepper", "seasoning", 2]]
_PLAIN = {"protein": ["none"], "contains": []}


def pilot_dishes() -> list[dict[str, Any]]:
    """Dish 1 is the loved one: 2 is familiar, 3 and 4 adjacent, the others neither."""
    japan = {"primary": "Japan", "tags": ["Japanese"], "flavour": ["briny"], "texture": ["brothy"]}
    return [
        raw_dish(1, "Loved pasta", ing=_PASTA, fam=1, **_PLAIN),
        raw_dish(2, "Pork pasta", ing=[*_PASTA, ["guanciale", "base", 2]], aliases=["Crème pasta"]),
        raw_dish(
            3,
            "Clam pasta",
            ing=[_PASTA[0], _PASTA[2], ["clam", "base", 3]],
            protein=["shellfish"],
            contains=["shellfish"],
            flavour=["briny"],
            texture=["chewy"],
        ),
        raw_dish(
            4,
            "Tomato pasta",
            ing=[_PASTA[0], _PASTA[2], ["tomato", "base", 3]],
            flavour=["sour"],
            texture=["soft"],
            **_PLAIN,
        ),
        raw_dish(
            5,
            "Noodle soup",
            format="noodle soup",
            starch="rice noodle",
            method=["simmered"],
            ing=[["noodle", "base", 3], ["seaweed", "base", 3]],
            fam=1,
            **{**japan, **_PLAIN},
        ),
        raw_dish(
            6,
            "Rice bowl",
            format="rice dish",
            starch="rice",
            method=["steamed"],
            ing=[["rice", "base", 3], ["egg", "base", 3]],
            **{**japan, **_PLAIN},
        ),
        raw_dish(7, "Side salad", role="side", ing=[["lettuce", "base", 3]], **_PLAIN),
    ]


async def load_dishes(db: AsyncSession) -> None:
    await db.execute(
        text(
            "TRUNCATE menu_questions, offering_evidence, dish_offerings, menu_items, "
            "dish_fact_marks, dish_ingredients, dish_aliases, dishes, catalog_releases CASCADE"
        )
    )
    await load_release(db, parse_catalog_file(file_bytes(pilot_dishes()), "1.0"))


async def add_place(
    db: AsyncSession, slug: str, area: str | None = AREA, **marks: Any
) -> uuid.UUID:
    """Add a branch as the menu loader does, in an area and open from 10 to 22 each day."""
    place = Place(
        canonical_name=f"Store {slug}",
        location="SRID=4326;POINT(-122.4 37.79)",
        address="1 Invented St",
        status=UNPUBLISHED,
        metadata_={PULLED_AS: f"{AREA}/{slug}"},
    )
    db.add(place)
    await db.flush()
    db.add(PlaceSource(place_id=place.id, provider=MEALME, provider_place_id=f"mm-{slug}"))
    if area is not None:
        db.add(PilotPlace(place_id=place.id, area=area, **marks))
        for weekday in range(7):
            db.add(
                PlaceHours(
                    place_id=place.id,
                    weekday=weekday,
                    open_minute=600,
                    close_minute=1320,
                    source_url="https://store.example/hours",
                    checked_on=date(2026, 12, 1),
                )
            )
    await db.flush()
    return place.id


async def publish(
    db: AsyncSession, place_id: uuid.UUID, dish_id: int, *lines: tuple[str, str | None, int | None]
) -> uuid.UUID:
    """Publish a dish with reviewed menu lines, each (name, description, cents)."""
    source_id = (
        await db.scalars(select(PlaceSource.id).where(PlaceSource.place_id == place_id))
    ).one()
    now = datetime.now(UTC)
    offering = DishOffering(
        place_id=place_id,
        dish_id=dish_id,
        status="approved",
        reviewed_at=now,
        reviewed_lines=[line_key(name, description) for name, description, _ in lines],
        published_at=now,
    )
    db.add(offering)
    await db.flush()
    for name, description, price_cents in lines:
        item = MenuItem(
            place_source_id=source_id,
            source=MEALME,
            name=name,
            description=description,
            price_cents=price_cents,
            retrieved_at=now - timedelta(days=1),
            expires_at=now + timedelta(days=30),
        )
        db.add(item)
        await db.flush()
        db.add(
            OfferingEvidence(
                menu_item_id=item.id,
                offering_id=offering.id,
                method="name",
                line_key=line_key(name, description),
            )
        )
    await db.flush()
    return offering.id


async def fill_area(db: AsyncSession) -> dict[int, uuid.UUID]:
    """Dish 1 to 6, each at its own restaurant, for $11 to $16.  Returns the places."""
    places = {}
    for dish_id in range(1, 7):
        places[dish_id] = await add_place(db, f"s{dish_id}")
        await publish(db, places[dish_id], dish_id, (f"Menu {dish_id}", None, 1000 + dish_id * 100))
    await db.commit()
    return places


class User:
    """One signed-in person and what the app would send for them."""

    def __init__(self, http: AsyncClient) -> None:
        self.id = uuid.uuid4()
        self._http = http

    async def call(self, method: str, path: str, **options: Any) -> Response:
        headers = {"Authorization": f"Bearer {self.id}", "Content-Type": "application/json"}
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

    async def open(self, key: str = KEY, **body: Any) -> dict[str, Any]:
        body = {"meal_window_key": key, "area": AREA, **body}
        return await self.ok("POST", "/suggestion-sessions", json=body)

    async def options(self, key: str = KEY, **body: Any) -> dict[str, Any]:
        body = {"meal_window_key": key, "area": AREA, **body}
        return await self.ok("POST", "/suggestion-options", json=body)

    async def respond(
        self, proposal: dict[str, Any], response: str, event_id: str | None = None, **body: Any
    ) -> Response:
        return await self.call(
            "POST",
            f"/proposals/{proposal['id']}/responses",
            json={
                "response": response,
                "client_event_id": event_id or str(uuid.uuid4()),
                **body,
            },
        )

    async def another(self, proposal: dict[str, Any], **body: Any) -> dict[str, Any]:
        response = await self.respond(proposal, "another", **body)
        assert response.status_code == 201, response.text
        answer: dict[str, Any] = response.json()
        return answer


def error_of(response: Response) -> tuple[int, str, str | None]:
    body = response.json()
    return response.status_code, body["code"], body.get("field")
