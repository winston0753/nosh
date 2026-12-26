"""One DATABASE_URL must work for the API (asyncpg) and for Alembic (psycopg2)."""

from __future__ import annotations

import os
import subprocess

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine

from app.config import Settings, database_url_for
from tests.conftest import DB_SYNC_URL

_HOST = "db.example.supabase.co:5432/postgres"


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg2"])
@pytest.mark.parametrize("option", ["ssl", "sslmode"])
def test_each_driver_gets_its_own_name_for_tls(scheme: str, option: str) -> None:
    url = f"{scheme}://postgres:x@{_HOST}?{option}=require&application_name=nosh"

    for_api = make_url(Settings(database_url=url).async_database_url)
    assert for_api.drivername == "postgresql+asyncpg"
    assert for_api.query == {"ssl": "require", "application_name": "nosh"}

    for_alembic = make_url(database_url_for("psycopg2", url))
    assert for_alembic.drivername == "postgresql+psycopg2"
    assert for_alembic.query == {"sslmode": "require", "application_name": "nosh"}


def test_a_url_without_tls_options_gets_none() -> None:
    assert not make_url(database_url_for("asyncpg", f"postgresql://postgres:x@{_HOST}")).query


@pytest.mark.parametrize("driver", ["asyncpg", "psycopg2"])
def test_the_password_and_pooler_user_survive(driver: str) -> None:
    url = database_url_for(driver, f"postgresql://postgres.ref:p%40%2F%25%23w@{_HOST}")
    parsed = make_url(url)
    assert (parsed.username, parsed.password) == ("postgres.ref", "p@/%#w")
    assert parsed.host == "db.example.supabase.co"


def _alembic(*args: str, url: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["uv", "run", "--frozen", "alembic", *args],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": url},
    )


def test_alembic_accepts_a_percent_sign_in_the_password() -> None:
    # --sql prints the statements without connecting.
    url = "postgresql://nosh:p%2540%25w@localhost:1/nosh_test?sslmode=require"
    result = _alembic("upgrade", "0001", "--sql", url=url)
    assert result.returncode == 0, result.stderr
    assert "CREATE TABLE profiles" in result.stdout


@pytest.mark.integration
async def test_alembic_refuses_supabase_without_postgis_in_extensions(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        if await conn.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin'")):
            pytest.skip("this is a Supabase database")

    async with engine.begin() as conn:
        await conn.execute(text("CREATE ROLE supabase_admin"))
    try:
        refused = _alembic("current", url=DB_SYNC_URL)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text("DROP ROLE supabase_admin"))

    assert refused.returncode != 0
    assert "must be installed in the 'extensions' schema" in refused.stderr
    assert "found: public" in refused.stderr
    assert _alembic("current", url=DB_SYNC_URL).returncode == 0
