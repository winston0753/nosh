"""Deleting everyone's data after the pilot (D079), against the test database.

The checks commit, and delete every user in it.
"""

from __future__ import annotations

import os
import subprocess
import sys
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, inspect, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.auth.admin import IdentityAdmin, IdentityDeletionError
from app.catalog.models import Dish
from app.core.database import Base, get_db
from app.main import create_app
from app.menus.models import MenuItem
from app.notifications.models import DeviceToken
from app.offerings.models import DishOffering
from app.places.models import Place
from app.retention.models import PilotRetention
from app.retention.service import DeletionResult, RetentionReport, check_retention
from app.users.models import Profile
from app.users.service import list_user_ids
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.test_integration import _fill_account, _rows_owned_by, _seed_fixtures

pytestmark = pytest.mark.integration

END = date(2030, 1, 1)
SET = datetime(2030, 1, 2, 9, 0, tzinfo=UTC)
DUE = datetime(2030, 4, 1, 9, 0, tzinfo=UTC)


class FakeAdmin:
    """Supabase Auth as a list of deletions.  ``broken`` maps a user to an error."""

    def __init__(self) -> None:
        self.deleted: list[uuid.UUID] = []
        self.broken: dict[uuid.UUID, Exception] = {}

    async def check_access(self, user_id: uuid.UUID) -> None: ...

    async def delete_identity(self, user_id: uuid.UUID) -> None:
        if user_id in self.broken:
            raise self.broken[user_id]
        self.deleted.append(user_id)


@pytest_asyncio.fixture
async def clean(engine: AsyncEngine) -> AsyncIterator[None]:
    """No record and no users, before and after."""

    async def empty() -> None:
        async with AsyncSession(engine) as db, db.begin():
            await db.execute(text("DELETE FROM pilot_retention"))
            for table in reversed(Base.metadata.sorted_tables):
                if "user_id" in table.c:
                    await db.execute(table.delete())

    await empty()
    yield
    await empty()


@pytest_asyncio.fixture
async def users(
    clean: None, committed: uuid.UUID, publishable: None, engine: AsyncEngine
) -> dict[str, uuid.UUID]:
    """One with rows in every personal table, one with a schedule only, two more."""
    full, bare, orphan = (uuid.uuid4() for _ in range(3))
    async with AsyncSession(engine, expire_on_commit=False) as db:
        await _seed_fixtures(db)
        application = create_app()
        application.dependency_overrides[get_db] = lambda: db
        async with AsyncClient(
            transport=ASGITransport(app=application), base_url="http://test"
        ) as client:
            await _fill_account(client, db, full, {"Authorization": f"Bearer {full}"})
        db.add(Profile(user_id=bare))
        # Without a profile, as a write that came just after a deletion leaves it.
        db.add(DeviceToken(user_id=orphan, platform="ios", expo_push_token=f"t-{orphan}"))
        await db.commit()
    return {"full": full, "schedule": committed, "bare": bare, "orphan": orphan}


async def _check(
    engine: AsyncEngine,
    now: datetime,
    *,
    end_date: date | None = END,
    admin: IdentityAdmin | None = None,
    apply: bool = True,
) -> RetentionReport:
    return await check_retention(
        engine, end_date=end_date, identity_admin=admin, now=now, apply=apply
    )


async def _user_ids(engine: AsyncEngine) -> set[uuid.UUID]:
    async with AsyncSession(engine) as db:
        return set(await list_user_ids(db))


async def _record(engine: AsyncEngine) -> PilotRetention | None:
    async with AsyncSession(engine) as db:
        return await db.scalar(select(PilotRetention))


async def _shared_rows(engine: AsyncEngine) -> list[int]:
    async with AsyncSession(engine) as db:
        return [
            await db.scalar(select(func.count()).select_from(model)) or 0
            for model in (Place, Dish, MenuItem, DishOffering)
        ]


async def test_everyone_and_everything_goes_when_due(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    shared = await _shared_rows(engine)
    assert all(shared)
    admin = FakeAdmin()
    assert (await _check(engine, SET, admin=admin)).result is None
    assert await _user_ids(engine) == set(users.values())

    report = await _check(engine, DUE, admin=admin)

    assert report.result == DeletionResult(users=4, identities_left=0, failed=0)
    assert sorted(admin.deleted) == sorted(users.values())
    async with AsyncSession(engine) as db:
        for user_id in users.values():
            assert not any((await _rows_owned_by(db, user_id)).values())
        # These have no user of their own, and go with the session.
        for table in ("suggestion_sessions", "proposals", "dish_experience_events"):
            assert await db.scalar(text(f"SELECT count(*) FROM {table}")) == 0
    assert await _shared_rows(engine) == shared
    record = await _record(engine)
    assert record is not None
    assert (record.end_date, record.first_seen_at) == (END, SET)
    assert (record.last_run_at, record.last_run_users) == (DUE, 4)
    assert (record.last_run_identities_left, record.last_run_failed) == (0, 0)

    # The next day there is nobody left, and the record of the deletion stays.
    again = await _check(engine, DUE + timedelta(days=1), admin=admin)
    assert again.result == DeletionResult(users=0, identities_left=0, failed=0)
    assert len(admin.deleted) == 4
    record = await _record(engine)
    assert record is not None and record.last_run_users == 4

    # Whoever signs up later is caught by the next run.
    async with AsyncSession(engine) as db, db.begin():
        db.add(Profile(user_id=uuid.uuid4()))
    later = await _check(engine, DUE + timedelta(days=2), admin=admin)
    assert later.result is not None and later.result.users == 1
    assert await _user_ids(engine) == set()


async def test_nothing_happens_without_a_date(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    admin = FakeAdmin()
    report = await _check(engine, DUE, end_date=None, admin=admin)
    assert (report.plan, report.result) == (None, None)
    assert await _record(engine) is None
    assert await _user_ids(engine) == set(users.values())
    assert admin.deleted == []


async def test_nothing_goes_before_ninety_days_or_within_the_week(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    admin = FakeAdmin()
    # First seen on the day after the pilot, and checked up to day 89.
    for now in (SET, SET + timedelta(days=30), DUE - timedelta(days=1)):
        assert (await _check(engine, now, admin=admin)).result is None
    record = await _record(engine)
    assert record is not None and record.first_seen_at == SET

    # Long past by another date, but that date is new: a mistyped year.
    mistyped = date(2020, 1, 1)
    for days in (0, 6):
        report = await _check(engine, DUE + timedelta(days=days), end_date=mistyped, admin=admin)
        assert report.plan is not None and not report.plan.is_due
    # The right date again, also due by now: the week starts once more.
    back = DUE + timedelta(days=6)
    assert (await _check(engine, back, admin=admin)).result is None
    assert (await _check(engine, back + timedelta(days=6), admin=admin)).result is None
    assert await _user_ids(engine) == set(users.values())
    assert admin.deleted == []
    done = await _check(engine, back + timedelta(days=7), admin=admin)
    assert done.result is not None and done.result.users == 4


async def test_unsetting_the_date_forgets_it(engine: AsyncEngine, clean: None) -> None:
    await _check(engine, SET)
    await _check(engine, SET + timedelta(days=1), end_date=None)
    assert await _record(engine) is None
    await _check(engine, DUE)
    record = await _record(engine)
    assert record is not None and record.first_seen_at == DUE


async def test_one_failure_does_not_stop_the_others_and_a_rerun_finishes(
    engine: AsyncEngine, users: dict[str, uuid.UUID], caplog: pytest.LogCaptureFixture
) -> None:
    admin = FakeAdmin()
    admin.broken = {
        users["full"]: IdentityDeletionError(),
        users["bare"]: RuntimeError(f"unexpected, about {users['bare']}"),
    }
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=admin)
    assert report.result == DeletionResult(users=4, identities_left=1, failed=1)
    assert set(admin.deleted) == {users["schedule"], users["orphan"]}
    assert str(users["bare"]) not in caplog.text

    # Their product data is gone; the empty profile is how the next run finds them.
    async with AsyncSession(engine) as db:
        owned = await _rows_owned_by(db, users["full"])
        assert owned.pop("profiles") == 1
        assert not any(owned.values())
    assert await _user_ids(engine) == {users["full"], users["bare"]}

    admin.broken = {}
    report = await _check(engine, DUE + timedelta(days=1), admin=admin)
    assert report.result == DeletionResult(users=2, identities_left=0, failed=0)
    assert set(admin.deleted) == set(users.values())
    assert await _user_ids(engine) == set()


async def test_without_a_key_the_product_data_still_goes(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=None)
    assert report.result == DeletionResult(users=4, identities_left=4, failed=0)
    async with AsyncSession(engine) as db:
        for user_id in users.values():
            owned = await _rows_owned_by(db, user_id)
            assert owned.pop("profiles") == 1
            assert not any(owned.values())
    record = await _record(engine)
    assert record is not None and record.last_run_identities_left == 4

    # Once the server has its key, the next run deletes the identities too.
    admin = FakeAdmin()
    await _check(engine, DUE + timedelta(days=1), admin=admin)
    assert set(admin.deleted) == set(users.values())
    assert await _user_ids(engine) == set()


async def test_a_second_run_at_the_same_time_does_nothing(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    await _check(engine, SET)
    admin, second = FakeAdmin(), FakeAdmin()
    reports: list[RetentionReport] = []

    class Overlapping(FakeAdmin):
        async def delete_identity(self, user_id: uuid.UUID) -> None:
            # In the middle of the first run, another machine starts its own.
            reports.append(await _check(engine, DUE, admin=second))
            await admin.delete_identity(user_id)

    first = await _check(engine, DUE, admin=Overlapping())
    assert first.result == DeletionResult(users=4, identities_left=0, failed=0)
    assert len(reports) == 4
    assert all(report.busy and report.result is None for report in reports)
    assert second.deleted == []
    # The lock is free again.
    assert not (await _check(engine, DUE, admin=admin)).busy


async def test_a_new_personal_table_is_found_without_a_list(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    """Every table that names a user is counted, and is emptied by the deletion."""
    async with engine.connect() as conn:
        columns = await conn.run_sync(
            lambda sync: {
                name: {column["name"] for column in inspect(sync).get_columns(name)}
                for name in inspect(sync).get_table_names()
            }
        )
    report = await _check(engine, SET, apply=False)
    assert report.rows is not None and all(report.rows.values())
    assert set(report.rows) == {name for name, names in columns.items() if "user_id" in names}


def _job(*arguments: str, **env: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "jobs.delete_after_pilot.delete", *arguments],
        capture_output=True,
        text=True,
        env={
            **os.environ,
            "DATABASE_URL": DB_URL,
            "SUPABASE_SERVICE_ROLE_KEY": "",
            "PILOT_END_DATE": "",
            **env,
        },
    )


async def test_the_job_only_reports_without_apply(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    unset = _job("--apply")
    assert unset.returncode == 0 and "PILOT_END_DATE is not set" in unset.stdout

    ended = "2020-01-01"
    report = _job(PILOT_END_DATE=ended)
    assert report.returncode == 0, report.stderr
    assert "deletion due on 2020-03-31" in report.stdout
    assert "Users with data: 4" in report.stdout and "Dry run" in report.stdout
    assert await _record(engine) is None

    # With --apply the date is recorded, and its week begins.
    applied = _job("--apply", PILOT_END_DATE=ended)
    assert applied.returncode == 0 and "Not due" in applied.stdout
    assert await _user_ids(engine) == set(users.values())

    async with AsyncSession(engine) as db, db.begin():
        await db.execute(
            text("UPDATE pilot_retention SET first_seen_at = first_seen_at - interval '7 days'")
        )
    due = _job(PILOT_END_DATE=ended)
    assert "Due now: yes" in due.stdout and "Dry run" in due.stdout
    assert await _user_ids(engine) == set(users.values())
    # Without the server's date, the job leaves the server's record alone.
    assert _job("--apply").returncode == 0
    assert await _record(engine) is not None

    ran = _job("--apply", PILOT_END_DATE=ended)
    assert ran.returncode == 1
    assert "sign-in identities that could not be deleted: 4" in ran.stderr
    async with AsyncSession(engine) as db:
        assert await db.scalar(text("SELECT count(*) FROM suggestion_sessions")) == 0
    for output in (report, applied, due, ran):
        for user_id in users.values():
            assert str(user_id) not in output.stdout + output.stderr

    refused = _job(PILOT_END_DATE="soon")
    assert refused.returncode != 0 and "PILOT_END_DATE must be a date" in refused.stderr


async def test_migration_0015_adds_and_drops_the_table(engine: AsyncEngine, clean: None) -> None:
    def alembic(*arguments: str) -> None:
        result = subprocess.run(
            ["uv", "run", "--frozen", "alembic", *arguments],
            capture_output=True,
            text=True,
            env={**os.environ, "DATABASE_URL": DB_SYNC_URL},
        )
        assert result.returncode == 0, result.stderr

    exists = text("SELECT to_regclass('pilot_retention') IS NOT NULL")
    await _check(engine, SET)
    own = create_async_engine(DB_URL)
    try:
        alembic("downgrade", "0014")
        async with own.connect() as conn:
            assert await conn.scalar(exists) is False
        alembic("upgrade", "0015")
        async with own.connect() as conn:
            assert await conn.scalar(exists) is True
            assert await conn.scalar(select(func.count()).select_from(PilotRetention)) == 0
    finally:
        alembic("upgrade", "head")
        await own.dispose()
