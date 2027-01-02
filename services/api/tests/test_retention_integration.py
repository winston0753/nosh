"""Deleting everyone's data after the pilot (D079), against the test database.

The checks commit, and delete every user in it.
"""

from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import sys
import uuid
from collections.abc import AsyncIterator, Iterable, Iterator
from datetime import UTC, date, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, inspect, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.auth.admin import IdentityAdmin, IdentityDeletionError
from app.catalog.models import Dish
from app.config import get_settings
from app.core.database import Base, get_db
from app.main import create_app
from app.menus.models import MenuItem
from app.notifications.models import DeviceToken
from app.offerings.models import DishOffering
from app.places.models import Place
from app.retention import background
from app.retention.models import PilotRetention
from app.retention.service import (
    _LOCK_KEY,
    DeletionResult,
    RetentionReport,
    check_retention,
    forget_end_date,
    plan_deletion,
)
from app.users.models import Profile
from app.users.service import list_user_ids
from jobs.delete_after_pilot import delete as job
from tests.conftest import DB_SYNC_URL, DB_URL
from tests.test_integration import _fill_account, _rows_owned_by, _seed_fixtures

pytestmark = pytest.mark.integration

# Our lock in this database only.  Advisory locks of other databases are listed too, and a
# one-number lock is shown in two halves with objsubid 1.
OUR_LOCK = (
    "locktype = 'advisory' AND objsubid = 1 "
    f"AND classid = {_LOCK_KEY >> 32} AND objid = {_LOCK_KEY & 0xFFFFFFFF} "
    "AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"
)

END = date(2030, 1, 1)
SET = datetime(2030, 1, 2, 9, 0, tzinfo=UTC)
DUE = datetime(2030, 4, 1, 9, 0, tzinfo=UTC)
HOST = "project.supabase.co"


class FakeAdmin:
    """Supabase Auth as a list of deletions.  ``broken`` maps a user to an error."""

    def __init__(self) -> None:
        self.deleted: list[uuid.UUID] = []
        self.broken: dict[uuid.UUID, Exception] = {}

    async def check_access(self, user_id: uuid.UUID) -> None: ...

    async def delete_identity(self, user_id: uuid.UUID) -> bool:
        if user_id in self.broken:
            raise self.broken[user_id]
        self.deleted.append(user_id)
        return True


class KnowsOnly(FakeAdmin):
    """A Supabase project that has only these users, or none."""

    def __init__(self, *known: uuid.UUID) -> None:
        super().__init__()
        self.known = set(known)

    async def delete_identity(self, user_id: uuid.UUID) -> bool:
        return user_id in self.known and await super().delete_identity(user_id)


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
    already_gone: bool = False,
    host: str | None = HOST,
) -> RetentionReport:
    return await check_retention(
        engine,
        end_date=end_date,
        identity_admin=admin,
        supabase_host=host,
        now=now,
        apply=apply,
        identities_already_gone=already_gone,
    )


async def _user_ids(engine: AsyncEngine) -> set[uuid.UUID]:
    async with AsyncSession(engine) as db:
        return set(await list_user_ids(db))


async def _record(engine: AsyncEngine) -> PilotRetention | None:
    async with AsyncSession(engine) as db:
        return await db.scalar(select(PilotRetention))


def _counts(record: PilotRetention) -> tuple[int | None, ...]:
    """Identities deleted, not found and left, and users that failed."""
    return (
        record.last_run_identities_deleted,
        record.last_run_identities_not_found,
        record.last_run_identities_left,
        record.last_run_failed,
    )


async def _assert_only_empty_profiles(engine: AsyncEngine, user_ids: Iterable[uuid.UUID]) -> None:
    async with AsyncSession(engine) as db:
        for user_id in user_ids:
            owned = await _rows_owned_by(db, user_id)
            assert owned.pop("profiles") == 1
            assert not any(owned.values())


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

    assert report.result == DeletionResult(users=4, identities_deleted=4)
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
    assert _counts(record) == (4, 0, 0, 0)

    # The next day there is nobody left, and the record of the deletion stays.
    again = await _check(engine, DUE + timedelta(days=1), admin=admin)
    assert again.result == DeletionResult(users=0)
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
    assert await forget_end_date(engine) is None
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


async def test_unsetting_the_date_forgets_it(
    engine: AsyncEngine, clean: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _check(engine, SET)
    monkeypatch.setattr(background, "get_engine", lambda: engine)
    # At once: a wait here would be 30 seconds.
    await asyncio.wait_for(background.watch_retention(None), timeout=10)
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
    assert report.result == DeletionResult(
        users=4, identities_deleted=2, identities_left=1, failed=1, users_now=2, rows_now=2
    )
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
    assert report.result == DeletionResult(users=2, identities_deleted=2)
    assert set(admin.deleted) == set(users.values())
    assert await _user_ids(engine) == set()


async def test_without_a_key_the_product_data_still_goes(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=None)
    assert report.result == DeletionResult(users=4, identities_left=4, users_now=4, rows_now=4)
    await _assert_only_empty_profiles(engine, users.values())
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
        async def delete_identity(self, user_id: uuid.UUID) -> bool:
            # In the middle of the first run, another machine starts its own.
            reports.append(await _check(engine, DUE, admin=second))
            return await admin.delete_identity(user_id)

    first = await _check(engine, DUE, admin=Overlapping())
    assert first.result == DeletionResult(users=4, identities_deleted=4)
    assert len(reports) == 4
    assert all(report.busy and report.result is None for report in reports)
    assert second.deleted == []
    # The lock is free again.
    assert not (await _check(engine, DUE, admin=admin)).busy


@pytest.mark.parametrize("error", [IdentityDeletionError(), TimeoutError()])
async def test_a_broken_auth_service_keeps_no_product_data(
    engine: AsyncEngine, users: dict[str, uuid.UUID], error: Exception
) -> None:
    admin = FakeAdmin()
    admin.broken = dict.fromkeys(users.values(), error)
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=admin)
    assert report.result is not None and not report.result.complete
    await _assert_only_empty_profiles(engine, users.values())


async def test_a_run_stopped_midway_is_finished_by_the_next(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    """A shutdown while Supabase Auth hangs on the second user."""
    reached = asyncio.Event()

    class Hanging(FakeAdmin):
        async def delete_identity(self, user_id: uuid.UUID) -> bool:
            if self.deleted:
                reached.set()
                await asyncio.Event().wait()
            return await super().delete_identity(user_id)

    first = Hanging()
    await _check(engine, SET)
    run = asyncio.create_task(_check(engine, DUE, admin=first))
    await asyncio.wait_for(reached.wait(), timeout=10)
    # Nobody waits for Auth: the product data of all four is already gone.
    left = set(users.values()) - set(first.deleted)
    assert len(left) == 3
    await _assert_only_empty_profiles(engine, left)
    run.cancel()
    with pytest.raises(asyncio.CancelledError):
        await run

    record = await _record(engine)
    assert record is not None
    assert (record.last_run_at, record.last_run_users) == (DUE, 4)
    assert _counts(record) == (None, None, None, None)
    async with engine.connect() as conn:
        locks = text(f"SELECT count(*) FROM pg_locks WHERE {OUR_LOCK}")
        assert await conn.scalar(locks) == 0

    second = FakeAdmin()
    report = await _check(engine, DUE + timedelta(hours=1), admin=second)
    assert report.result == DeletionResult(users=3, identities_deleted=3)
    assert set(second.deleted) == left
    assert await _user_ids(engine) == set()


async def test_losing_the_lock_does_not_hide_what_was_done(
    engine: AsyncEngine, users: dict[str, uuid.UUID], caplog: pytest.LogCaptureFixture
) -> None:
    class CutsTheLock(FakeAdmin):
        async def delete_identity(self, user_id: uuid.UUID) -> bool:
            if not self.deleted:
                async with engine.connect() as conn:
                    await conn.execute(
                        text(f"SELECT pg_terminate_backend(pid) FROM pg_locks WHERE {OUR_LOCK}")
                    )
            return await super().delete_identity(user_id)

    await _check(engine, SET)
    report = await _check(engine, DUE, admin=CutsTheLock())
    assert report.result == DeletionResult(users=4, identities_deleted=4)
    record = await _record(engine)
    assert record is not None and _counts(record) == (4, 0, 0, 0)
    assert "the lock was lost" in caplog.text
    # The lost connection is not kept, and the next check gets the lock.
    assert engine.pool.checkedout() == 0
    assert not (await _check(engine, DUE, admin=FakeAdmin())).busy


async def test_identities_that_supabase_does_not_know_are_counted_apart(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=KnowsOnly())
    assert report.result == DeletionResult(
        users=4, identities_not_found=4, unconfirmed=4, users_now=4, rows_now=4
    )
    assert not report.result.complete
    record = await _record(engine)
    assert record is not None and _counts(record) == (0, 4, 0, 0)
    # Their IDs stay: they are the only list of the sign-ins in the right project.
    await _assert_only_empty_profiles(engine, users.values())

    # The right key finds them after all.
    admin = FakeAdmin()
    report = await _check(engine, DUE + timedelta(days=1), admin=admin)
    assert set(admin.deleted) == set(users.values())
    assert report.result is not None and report.result.complete
    assert await _user_ids(engine) == set()


async def test_the_owner_can_say_that_the_identities_are_gone(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=KnowsOnly(), already_gone=True)
    assert report.result == DeletionResult(users=4, identities_not_found=4)
    assert report.result.complete
    assert await _user_ids(engine) == set()


async def test_one_identity_found_is_enough_to_trust_the_project(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    # The last one asked for, so the others were "not found" before it.
    admin = KnowsOnly(max(users.values()))
    await _check(engine, SET)
    report = await _check(engine, DUE, admin=admin)
    assert report.result == DeletionResult(users=4, identities_deleted=1, identities_not_found=3)
    assert report.result.complete
    assert await _user_ids(engine) == set()


async def _come_back(engine: AsyncEngine, user_id: uuid.UUID) -> None:
    """A phone whose token is still valid writes again, after its sign-in was deleted."""
    async with AsyncSession(engine) as db, db.begin():
        db.add(Profile(user_id=user_id))
        db.add(DeviceToken(user_id=user_id, platform="ios", expo_push_token=f"t-{user_id}"))


async def _confirmed_host(engine: AsyncEngine) -> str | None:
    record = await _record(engine)
    assert record is not None
    return record.confirmed_supabase_host


async def test_a_phone_that_writes_after_the_deletion_is_cleared_by_the_next_run(
    engine: AsyncEngine, clean: None
) -> None:
    user_id = uuid.uuid4()
    await _come_back(engine, user_id)
    await _check(engine, SET)
    assert await _confirmed_host(engine) is None
    first = await _check(engine, DUE, admin=KnowsOnly(user_id))
    assert first.result == DeletionResult(users=1, identities_deleted=1)
    assert await _confirmed_host(engine) == HOST

    for days in (1, 2):
        await _come_back(engine, user_id)
        report = await _check(engine, DUE + timedelta(days=days), admin=KnowsOnly())
        assert report.result == DeletionResult(users=1, identities_not_found=1)
        assert background._level(report) == logging.INFO
        assert await _user_ids(engine) == set()


async def test_another_project_than_the_confirmed_one_is_not_trusted(
    engine: AsyncEngine, clean: None
) -> None:
    user_id = uuid.uuid4()
    await _come_back(engine, user_id)
    await _check(engine, SET)
    await _check(engine, DUE, admin=FakeAdmin())
    await _come_back(engine, user_id)
    for host in ("other.supabase.co", None):
        report = await _check(engine, DUE, admin=KnowsOnly(), host=host)
        assert report.result is not None and report.result.unconfirmed == 1
        await _assert_only_empty_profiles(engine, [user_id])
    assert await _confirmed_host(engine) == HOST


async def test_a_run_stopped_after_one_sign_in_has_confirmed_the_project(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    class Stops(FakeAdmin):
        async def delete_identity(self, user_id: uuid.UUID) -> bool:
            if self.deleted:
                raise asyncio.CancelledError
            return await super().delete_identity(user_id)

    await _check(engine, SET)
    with pytest.raises(asyncio.CancelledError):
        await _check(engine, DUE, admin=Stops())
    assert await _confirmed_host(engine) == HOST
    report = await _check(engine, DUE, admin=KnowsOnly())
    assert report.result == DeletionResult(users=3, identities_not_found=3)


async def test_the_owners_word_is_remembered_for_the_server(
    engine: AsyncEngine, clean: None
) -> None:
    user_id = uuid.uuid4()
    await _come_back(engine, user_id)
    await _check(engine, SET)
    await _check(engine, DUE, admin=KnowsOnly())
    assert await _confirmed_host(engine) is None
    # Supabase has to answer: without a key there is nothing to vouch for.
    await _check(engine, DUE, admin=None, already_gone=True)
    assert await _confirmed_host(engine) is None
    await _check(engine, DUE, admin=KnowsOnly(), already_gone=True)
    assert await _confirmed_host(engine) == HOST
    await _come_back(engine, user_id)
    report = await _check(engine, DUE, admin=KnowsOnly())
    assert report.result is not None and report.result.complete


async def test_the_confirmed_project_goes_with_the_end_date(
    engine: AsyncEngine, clean: None
) -> None:
    user_id = uuid.uuid4()
    await _come_back(engine, user_id)
    await _check(engine, SET)
    await _check(engine, DUE, admin=FakeAdmin())
    assert await _confirmed_host(engine) == HOST
    other = END - timedelta(days=1)
    await _check(engine, DUE, end_date=other)
    assert await _confirmed_host(engine) is None
    await _come_back(engine, user_id)
    later = DUE + timedelta(days=7)
    report = await _check(engine, later, end_date=other, admin=KnowsOnly())
    assert report.result is not None and report.result.unconfirmed == 1


async def test_someone_who_signs_up_during_the_run_is_reported(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    newcomer = uuid.uuid4()

    class SignsUp(FakeAdmin):
        async def delete_identity(self, user_id: uuid.UUID) -> bool:
            if not self.deleted:
                async with AsyncSession(engine) as db, db.begin():
                    db.add(Profile(user_id=newcomer))
            return await super().delete_identity(user_id)

    await _check(engine, SET)
    report = await _check(engine, DUE, admin=SignsUp())
    assert report.result == DeletionResult(users=4, identities_deleted=4, users_now=1, rows_now=1)
    assert not report.result.complete
    assert await _user_ids(engine) == {newcomer}


@pytest.fixture
def job_env(monkeypatch: pytest.MonkeyPatch) -> Iterator[pytest.MonkeyPatch]:
    """Settings as for the real server, with invented values."""
    for name, value in {
        "DATABASE_URL": "postgresql://someone:s3cret@db.example.co:5432/nosh_test",
        "SUPABASE_URL": "https://project.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "k3y",
        "AUTH_LOCAL_DEV": "false",
        "PILOT_END_DATE": str(END),
    }.items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    yield monkeypatch
    get_settings.cache_clear()


async def test_the_job_names_its_targets_and_warns_about_the_project(
    job_env: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async def check(
        engine: object,
        *,
        apply: bool,
        identities_already_gone: bool,
        supabase_host: str,
        **_: object,
    ) -> RetentionReport:
        assert supabase_host == HOST
        kept = 0 if identities_already_gone else 2
        result = DeletionResult(
            users=2, identities_not_found=2, unconfirmed=kept, users_now=kept, rows_now=kept
        )
        plan = plan_deletion(DUE, END, SET)
        return RetentionReport(plan=plan, result=result if apply else None)

    job_env.setattr(job, "check_retention", check)
    for arguments, fails in (
        ([], False),
        (["--apply"], True),
        (["--apply", "--identities-already-gone"], False),
    ):
        job_env.setattr(sys, "argv", ["delete", *arguments])
        if fails:
            with pytest.raises(SystemExit, match="left now: 2 users with 2 rows") as stopped:
                await job.main()
            assert "2 user IDs are kept" in str(stopped.value)
            assert "Run it again" not in str(stopped.value)
        else:
            await job.main()
        out = capsys.readouterr().out
        assert "Database: nosh_test on db.example.co\nSupabase: project.supabase.co\n" in out
        assert not any(secret in out for secret in ("someone", "s3cret", "k3y"))
        assert ("WARNING: 0 sign-in identities deleted, 2 not found" in out) is fails
        assert ("Deleted." in out) is (len(arguments) == 2)


async def test_the_job_fails_when_another_run_is_at_it(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    async with engine.connect() as conn:
        await conn.execute(select(func.pg_advisory_xact_lock(_LOCK_KEY)))
        busy = _job("--apply", PILOT_END_DATE="2020-01-01")
    assert busy.returncode == 1
    assert "another check is running" in busy.stdout
    assert "This run deleted nothing" in busy.stderr
    assert await _record(engine) is None
    assert await _user_ids(engine) == set(users.values())


async def test_the_job_never_sends_the_key_without_tls(job_env: pytest.MonkeyPatch) -> None:
    async def check(*_: object, **__: object) -> RetentionReport:
        raise AssertionError("the job must stop before it does anything")

    job_env.setattr(job, "check_retention", check)
    job_env.setenv("SUPABASE_URL", "http://project.supabase.co")
    get_settings.cache_clear()
    for arguments in ([], ["--apply"]):
        job_env.setattr(sys, "argv", ["delete", *arguments])
        with pytest.raises(SystemExit, match="Nothing was changed.*https://"):
            await job.main()


def test_the_job_refuses_the_flag_alone() -> None:
    refused = _job("--identities-already-gone", PILOT_END_DATE="2020-01-01")
    assert refused.returncode == 2 and "needs --apply" in refused.stderr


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
    # Also with neither local mode nor Supabase settings.
    due = _job(PILOT_END_DATE=ended, AUTH_LOCAL_DEV="false", SUPABASE_URL="")
    assert "Due now: yes" in due.stdout and "Dry run" in due.stdout
    assert await _user_ids(engine) == set(users.values())
    # Without the server's date, the job leaves the server's record alone.
    assert _job("--apply").returncode == 0
    assert await _record(engine) is not None

    ran = _job("--apply", PILOT_END_DATE=ended)
    assert ran.returncode == 1
    assert "could not be deleted: 4" in ran.stderr and "Run it again." in ran.stderr
    async with AsyncSession(engine) as db:
        assert await db.scalar(text("SELECT count(*) FROM suggestion_sessions")) == 0
    for output in (report, applied, due, ran):
        for user_id in users.values():
            assert str(user_id) not in output.stdout + output.stderr

    refused = _job(PILOT_END_DATE="soon")
    assert refused.returncode != 0 and "PILOT_END_DATE must be a date" in refused.stderr


async def test_a_server_goes_by_the_date_that_the_job_recorded(
    engine: AsyncEngine, users: dict[str, uuid.UUID]
) -> None:
    """Documented in D079: the week counts from the record, whoever made it."""
    assert _job("--apply", PILOT_END_DATE="2020-01-01").returncode == 0
    recorded = datetime.now(UTC)
    early = await _check(engine, recorded + timedelta(days=6), end_date=date(2020, 1, 1))
    assert early.result is None
    later = await _check(engine, recorded + timedelta(days=7), end_date=date(2020, 1, 1))
    assert later.result is not None and later.result.users == 4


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
