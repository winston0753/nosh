"""Test configuration and fixtures.

Unit tests run without a database.
Integration tests (marked @pytest.mark.integration) require DATABASE_URL.
"""

from __future__ import annotations

import os
import subprocess
import uuid
from collections.abc import AsyncIterator, Iterator

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.config import get_settings
from app.core.database import get_db
from app.main import create_app
from app.menus.service import MEALME, PULLED_AS
from app.places.models import Place
from app.schedules.models import MealSchedule
from app.suggestions.models import SuggestionSession
from app.users.models import Profile
from tests.dish_samples import AREA, LUNCH, User, fill_area, load_dishes


def is_test_database(url: str) -> bool:
    """Tell whether the database's name has the word "test" in it, as in nosh_test."""
    try:
        name = make_url(url).database or ""
    except ArgumentError:
        return False
    return "test" in name.lower().split("_")


# The integration tests empty tables, so they must never reach real data.  This
# stops the whole run, because unit tests build the app from the same variable.
if "DATABASE_URL" in os.environ and not is_test_database(os.environ["DATABASE_URL"]):
    pytest.exit(
        "DATABASE_URL does not name a test database (such as nosh_test). "
        "Tests delete data, so nothing was run. Unset it or point it at db_test.",
        returncode=4,
    )


def _dev_user_id() -> uuid.UUID:
    return uuid.UUID("00000000-0000-0000-0000-000000000001")


@pytest.fixture
def user_id() -> uuid.UUID:
    return _dev_user_id()


@pytest.fixture
def auth_headers(user_id: uuid.UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer {user_id}"}


@pytest.fixture(autouse=True)
def no_retention_task(monkeypatch: pytest.MonkeyPatch) -> None:
    """An app started by a test must not touch a database by itself (D079)."""

    async def nothing(end_date: object) -> None: ...

    monkeypatch.setattr("app.main.watch_retention", nothing)


@pytest.fixture
def app():
    os.environ["AUTH_LOCAL_DEV"] = "true"
    os.environ["APP_ENVIRONMENT"] = "local"
    os.environ.setdefault(
        "DATABASE_URL", "postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_test"
    )
    # Clear the lru_cache so the test env vars are picked up.
    get_settings.cache_clear()
    return create_app()


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


# Default to local port 5433 (db_test); CI overrides via DATABASE_URL env var.
DB_URL = os.getenv("DATABASE_URL", "postgresql+asyncpg://nosh:nosh_dev@localhost:5433/nosh_test")
DB_SYNC_URL = DB_URL.replace("asyncpg", "psycopg2")

# ---------------------------------------------------------------------------
# Session-scoped engine + schema setup
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture(scope="session")
async def engine():
    e = create_async_engine(DB_URL, echo=False)
    subprocess.run(
        ["uv", "run", "--frozen", "alembic", "upgrade", "head"],
        check=True,
        env={**os.environ, "DATABASE_URL": DB_SYNC_URL},
    )
    yield e
    await e.dispose()


@pytest_asyncio.fixture
async def db(engine):
    """Per-test rollback-isolated session."""
    async with engine.connect() as conn:
        await conn.begin()
        factory = async_sessionmaker(
            bind=conn,
            class_=AsyncSession,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
        async with factory() as session:
            yield session
        await conn.rollback()


# ---------------------------------------------------------------------------
# Dishes: an invented pilot area, and a signed-in user
# ---------------------------------------------------------------------------


@pytest.fixture
def publishable(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("AUTH_LOCAL_DEV", "true")
    monkeypatch.setenv("APP_ENVIRONMENT", "test")
    monkeypatch.setenv("OFFERING_PUBLISHABLE_SOURCES", MEALME)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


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


@pytest_asyncio.fixture
async def committed(engine: AsyncEngine) -> AsyncIterator[uuid.UUID]:
    """An area and one user that several connections can see.  Removed afterwards."""
    user_id = uuid.uuid4()
    async with AsyncSession(engine) as db:
        await load_dishes(db)
        await fill_area(db)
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
