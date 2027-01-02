"""When the pilot's data may be deleted, and the setting that says so (D079).  No database."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.retention import background
from app.retention.service import (
    _LOCK_KEY,
    DeletionResult,
    RetentionReport,
    describe,
    describe_result,
    find_identity_admin,
    plan_deletion,
)

END = date(2030, 1, 1)
DUE = datetime(2030, 4, 1, tzinfo=UTC)  # 90 days later
LONG_AGO = datetime(2029, 1, 1, tzinfo=UTC)


def _is_due(now: datetime, first_seen_at: datetime | None, end_date: date | None = END) -> bool:
    plan = plan_deletion(now, end_date, first_seen_at)
    return plan is not None and plan.is_due


@pytest.mark.parametrize(
    ("now", "due"),
    [
        (DUE - timedelta(days=1), False),  # day 89
        (DUE - timedelta(seconds=1), False),
        (DUE, True),  # day 90
        (DUE + timedelta(days=1), True),  # day 91
        (datetime(2029, 1, 20, tzinfo=UTC), False),  # the pilot has not ended
    ],
)
def test_due_ninety_days_after_the_end(now: datetime, due: bool) -> None:
    assert _is_due(now, LONG_AGO) is due


@pytest.mark.parametrize(
    ("known_for", "due"),
    [
        (timedelta(0), False),
        (timedelta(days=6), False),
        (timedelta(days=7) - timedelta(seconds=1), False),
        (timedelta(days=7), True),
        (timedelta(days=8), True),
    ],
)
def test_the_date_must_have_been_known_for_a_week(known_for: timedelta, due: bool) -> None:
    now = datetime(2031, 6, 1, 15, 30, tzinfo=UTC)
    assert _is_due(now, now - known_for) is due


def test_not_due_without_a_date_or_a_record() -> None:
    assert plan_deletion(DUE, None, LONG_AGO) is None
    assert not _is_due(DUE, None)


def test_the_day_is_counted_in_utc() -> None:
    plan = plan_deletion(datetime.fromisoformat("2030-03-31T18:00:00-07:00"), END, LONG_AGO)
    assert plan is not None
    assert (plan.due_on, plan.is_due) == (date(2030, 4, 1), True)


def test_the_log_line_says_what_will_happen_and_when() -> None:
    assert describe(RetentionReport(plan=None)) == "no end date set"
    plan = plan_deletion(LONG_AGO, END, LONG_AGO)
    line = describe(RetentionReport(plan=plan))
    assert "end date 2030-01-01, deletion due on 2030-04-01" in line
    assert "allowed from 2029-01-08 00:00 UTC" in line
    assert "ran" not in line
    done = DeletionResult(users=3, identities_deleted=1, identities_not_found=1, identities_left=1)
    assert (
        "users: 3, sign-in identities deleted: 1, not found: 1, could not be deleted: 1"
        in describe(RetentionReport(plan=plan, result=done))
    )


def test_the_log_line_says_what_is_left() -> None:
    line = describe_result(DeletionResult(users=3, users_now=2, rows_now=5))
    assert line.endswith("left now: 2 users with 5 rows")
    line = describe_result(DeletionResult(users=3, users_now=None, rows_now=None))
    assert "left now: an unknown number of users" in line
    line = describe_result(DeletionResult(users=3, identities_not_found=3, unconfirmed=3))
    assert "3 user IDs are kept" in line and '"End the pilot" in the README' in line


def test_the_lock_is_not_the_catalogs_or_the_menus() -> None:
    from app.catalog.service import _CATALOG_LOCK
    from app.menus.service import _MENU_LOCK

    assert len({_LOCK_KEY, _CATALOG_LOCK, _MENU_LOCK}) == 3


# --- The setting ---


@pytest.mark.parametrize(("value", "expected"), [("", None), ("2030-01-31", date(2030, 1, 31))])
def test_setting_accepts_a_date_or_nothing(
    monkeypatch: pytest.MonkeyPatch, value: str, expected: date | None
) -> None:
    monkeypatch.setenv("PILOT_END_DATE", value)
    assert Settings(_env_file=None).pilot_end_date == expected


def test_setting_is_unset_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PILOT_END_DATE", raising=False)
    assert Settings(_env_file=None).pilot_end_date is None


@pytest.mark.parametrize(
    "value",
    [
        "1767225600",  # Pydantic alone would read this as a date
        "2030-01-31T00:00:00",
        "2030-02-30",
        "31/01/2030",
        "2030-1-31",
        "20300131",
        "0230-01-31",
        "2030-01-31\n",
        " ",
        "none",
    ],
)
def test_setting_refuses_anything_else(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("PILOT_END_DATE", value)
    with pytest.raises(ValidationError, match="pilot_end_date"):
        Settings(_env_file=None)


def test_no_identity_admin_in_local_mode_or_without_a_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "test-key")
    try:
        for local, key, usable in (
            ("true", "k", False),
            ("false", "", False),
            ("false", "k", True),
        ):
            monkeypatch.setenv("AUTH_LOCAL_DEV", local)
            monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", key)
            get_settings.cache_clear()
            assert (find_identity_admin() is not None) is usable
    finally:
        get_settings.cache_clear()


# --- The background task ---


@pytest.fixture
def checks(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[dict]]:
    """Runs the task without waiting, with a check that only records how it was called."""
    calls: list[dict] = []

    async def check(engine: object, **arguments: object) -> RetentionReport:
        calls.append(arguments)
        if len(calls) == 1 and arguments["end_date"]:
            raise OSError("the database at secret-host is down")
        return RetentionReport(plan=None)

    monkeypatch.setattr(background, "FIRST_CHECK_SECONDS", 0)
    monkeypatch.setattr(background, "INTERVAL_SECONDS", 0)
    monkeypatch.setattr(background, "get_engine", lambda: None)
    monkeypatch.setattr(background, "check_retention", check)
    yield calls


async def test_background_goes_on_after_an_error(
    checks: list[dict], caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    caplog.set_level(logging.INFO)
    settings = Settings(supabase_url="https://Project.supabase.co/")
    monkeypatch.setattr(background, "get_settings", lambda: settings)
    task = asyncio.create_task(background.watch_retention(END))
    while len(checks) < 3:
        await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert all(call["apply"] and call["end_date"] == END for call in checks)
    assert all(call["supabase_host"] == "project.supabase.co" for call in checks)
    assert "end date 2030-01-01, deletion due on 2030-04-01" in caplog.text
    assert "the check failed: OSError" in caplog.text
    assert "secret-host" not in caplog.text


async def test_without_a_date_the_record_goes_at_once_and_is_retried(
    checks: list[dict], caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    caplog.set_level(logging.INFO)
    outcomes: list[object] = [OSError("secret-host"), OSError("secret-host"), END]
    waits: list[float] = []

    async def forget(engine: object) -> object:
        outcome = outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    async def sleep(seconds: float) -> None:
        assert len(outcomes) < 3, "it must try before it waits"
        waits.append(seconds)

    monkeypatch.setattr(background, "FIRST_CHECK_SECONDS", 30)
    monkeypatch.setattr(background, "forget_end_date", forget)
    monkeypatch.setattr(background.asyncio, "sleep", sleep)
    await background.watch_retention(None)
    assert waits == [30, 60]
    assert checks == []
    assert caplog.messages[0] == "Pilot retention: no end date set"
    assert caplog.messages[-1] == "Pilot retention: the earlier end date 2030-01-01 was removed"
    assert "secret-host" not in caplog.text


async def test_without_a_record_nothing_is_said_to_be_removed(
    checks: list[dict], caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    caplog.set_level(logging.INFO)

    async def forget(engine: object) -> None: ...

    monkeypatch.setattr(background, "forget_end_date", forget)
    await background.watch_retention(None)
    assert caplog.messages == ["Pilot retention: no end date set"]


@pytest.mark.parametrize(
    ("result", "level"),
    [
        (None, logging.INFO),
        (DeletionResult(users=2, identities_deleted=1, identities_not_found=1), logging.INFO),
        (DeletionResult(users=2, identities_not_found=2), logging.INFO),
        (DeletionResult(users=2, identities_not_found=2, unconfirmed=2), logging.ERROR),
        (DeletionResult(users=1, identities_deleted=1, users_now=1, rows_now=1), logging.ERROR),
        (DeletionResult(users=1, identities_deleted=1, users_now=None), logging.ERROR),
        (DeletionResult(users=2, identities_not_found=1, identities_left=1), logging.ERROR),
        (DeletionResult(users=1, failed=1), logging.ERROR),
    ],
)
def test_what_needs_a_look_stands_out_in_the_log(result: DeletionResult | None, level: int) -> None:
    assert background._level(RetentionReport(plan=None, result=result)) == level


def test_the_app_starts_the_task_and_stops_it(app, monkeypatch: pytest.MonkeyPatch) -> None:
    from fastapi.testclient import TestClient

    seen: list[object] = []

    async def watch(end_date: date | None) -> None:
        seen.append(end_date)
        try:
            await asyncio.Event().wait()
        finally:
            seen.append("stopped")

    monkeypatch.setattr("app.main.watch_retention", watch)
    monkeypatch.setenv("PILOT_END_DATE", "2030-01-01")
    get_settings.cache_clear()
    try:
        with TestClient(app) as client:
            assert client.get("/health/live").status_code == 200
        assert seen == [END, "stopped"]
    finally:
        get_settings.cache_clear()
