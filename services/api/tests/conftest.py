"""Test configuration and fixtures.

Unit tests run without a database.
Integration tests (marked @pytest.mark.integration) require DATABASE_URL.
"""

from __future__ import annotations

import os
import subprocess
import uuid

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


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


@pytest.fixture
def app():
    os.environ["AUTH_LOCAL_DEV"] = "true"
    os.environ["APP_ENVIRONMENT"] = "local"
    os.environ.setdefault(
        "DATABASE_URL", "postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_test"
    )
    # Clear the lru_cache so the test env vars are picked up.
    from app.config import get_settings

    get_settings.cache_clear()
    from app.main import create_app

    return create_app()


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


@pytest_asyncio.fixture
async def async_client(app):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


# --- Integration DB fixture ---


@pytest_asyncio.fixture
async def db_session():
    """Async DB session connected to the test database. Rolls back after each test."""
    pytest.importorskip("asyncpg")
    db_url = os.getenv(
        "DATABASE_URL", "postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_test"
    )
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    engine = create_async_engine(db_url, echo=False)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        yield session
    await engine.dispose()


# Default to local port 5433 (db_test); CI overrides via DATABASE_URL env var.
DB_URL = os.getenv("DATABASE_URL", "postgresql+asyncpg://nosh:nosh_dev@localhost:5433/nosh_test")
DB_SYNC_URL = (
    DB_URL.replace("asyncpg", "psycopg2")
    .replace("+asyncpg", "+psycopg2")
    .replace("postgresql+asyncpg", "postgresql+psycopg2")
)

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
