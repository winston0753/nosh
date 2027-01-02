"""Makes the throwaway database of the browser tests: created, migrated, emptied, and filled with invented data.

Run by local-api.sh, with DATABASE_URL set. It empties every table, so it refuses any database that is not on this
computer or whose name lacks the words "test" and "e2e".
"""

import asyncio
import importlib.util
import json
import os
import subprocess
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import asyncpg
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

HERE = Path(__file__).resolve().parent
API = HERE.parents[3] / "services/api"
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
# Before the day on which the tests play (e2e/support/clock.ts).
LOADED = datetime(2027, 1, 1, tzinfo=UTC)

url = make_url(os.environ["DATABASE_URL"])
if url.host not in ("localhost", "127.0.0.1", "::1") or not {"test", "e2e"} <= set((url.database or "").split("_")):
    sys.exit(f"Refused: {url.database} on {url.host} is not a throwaway database such as nosh_test_e2e on localhost.")


def fixture():
    spec = importlib.util.spec_from_file_location("e2e_fixture", HERE.parent / "fixtures/build.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.build()


async def create_database() -> None:
    where = {"host": url.host, "port": url.port or 5432, "user": url.username, "password": url.password}
    conn = await asyncpg.connect(database="postgres", **where)
    try:
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", url.database):
            await conn.execute(f'CREATE DATABASE "{url.database}"')
    finally:
        await conn.close()


async def fill() -> None:
    from app.catalog.loading import load_release, parse_catalog_file
    from app.menus.models import MenuItem
    from app.menus.service import MEALME, PULLED_AS, UNPUBLISHED
    from app.offerings.mapping import line_key
    from app.offerings.models import DishOffering, OfferingEvidence
    from app.places.models import PilotPlace, Place, PlaceHours, PlaceSource
    from app.places.service import load_fixture_data

    data, catalog = fixture()
    engine = create_async_engine(url)
    async with AsyncSession(engine) as db, db.begin():
        tables = await db.scalars(
            text(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public' "
                "AND tablename NOT IN ('alembic_version', 'spatial_ref_sys')"
            )
        )
        await db.execute(text(f"TRUNCATE {', '.join(tables)} CASCADE"))
        await load_release(db, parse_catalog_file(json.dumps(catalog).encode(), "1.0", allow_sample=True))
        for n, r in enumerate(data["restaurants"], start=1):
            latitude, longitude = r["at"]
            place = Place(
                canonical_name=r["name"],
                location=f"SRID=4326;POINT({longitude} {latitude})",
                address=r["address"],
                status=UNPUBLISHED,
                metadata_={PULLED_AS: f"{r['area']}/r{n}"},
            )
            db.add(place)
            await db.flush()
            source = PlaceSource(place_id=place.id, provider=MEALME, provider_place_id=f"invented-{n}")
            db.add(source)
            db.add(PilotPlace(place_id=place.id, area=r["area"], exact_point=True, is_chain=r.get("chain", False)))
            db.add_all(
                PlaceHours(
                    place_id=place.id, weekday=WEEKDAYS.index(day), open_minute=start, close_minute=end,
                    source_url=r["website"], checked_on=date(2027, 1, 1),
                )
                for day, spans in r["hours"].items()
                for start, end in spans
            )  # fmt: skip
            await db.flush()
            for offer in r["offers"]:
                name = offer["names"][0]
                key = line_key(name, None)
                item = MenuItem(
                    place_source_id=source.id, source=MEALME, name=name, retrieved_at=LOADED - timedelta(days=1),
                    price_cents=None if offer["price"] is None else round(float(offer["price"]) * 100),
                )  # fmt: skip
                offering = DishOffering(
                    place_id=place.id, dish_id=offer["d"], status="approved", reviewed_at=LOADED,
                    reviewed_lines=[key], published_at=LOADED,
                )  # fmt: skip
                db.add_all([item, offering])
                await db.flush()
                db.add(OfferingEvidence(menu_item_id=item.id, offering_id=offering.id, method="name", line_key=key))
    # The app's own twenty fictional restaurants in San Francisco, for the older suggestions by location (D079).
    async with AsyncSession(engine) as db:
        await load_fixture_data(db)
    await engine.dispose()
    print(f"{url.database}: {len(data['restaurants'])} invented restaurants loaded")


asyncio.run(create_database())
subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True, cwd=API)
asyncio.run(fill())
