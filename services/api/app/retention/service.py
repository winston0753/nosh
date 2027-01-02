"""Delete everyone's data 90 days after the pilot ends (D079).

Does nothing until PILOT_END_DATE is set.  The deletion cannot be undone, so it also
waits until the server has known that exact date for a week: a mistyped year cannot
delete everything at the next start.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.auth.admin import IdentityAdmin, IdentityDeletionError, get_identity_admin
from app.core.errors import NoshError
from app.retention.models import PilotRetention
from app.users.service import (
    count_personal_rows,
    delete_all_but_id,
    delete_product_data,
    list_user_ids,
)

# What the privacy policy promises.
RETENTION = timedelta(days=90)
# How long a date must have been known before it may delete anything.
NOTICE = timedelta(days=7)

# Any fixed number does; nothing else in Nosh takes an advisory lock.
_LOCK_KEY = 7_900_090

# Uvicorn prints this logger's INFO lines.  A logger of our own would stay silent.
logger = logging.getLogger("uvicorn.error")


@dataclass(frozen=True)
class DeletionPlan:
    end_date: date
    # The first day (UTC) on which the data may go, by the policy.
    due_on: date
    # The end of the week's notice.  None: this date is not recorded yet.
    allowed_from: datetime | None
    is_due: bool


@dataclass(frozen=True)
class DeletionResult:
    users: int
    # Supabase deleted these sign-in identities now.
    identities_deleted: int = 0
    # Supabase does not know these.  They count as gone, but it may be the wrong project.
    identities_not_found: int = 0
    # Users whose product data is gone but whose sign-in identity is not.
    identities_left: int = 0
    # Users whose deletion stopped with an error.  The next run tries them again.
    failed: int = 0

    @property
    def complete(self) -> bool:
        return not (self.identities_left or self.failed)

    @property
    def found_no_identity(self) -> bool:
        """None was deleted but some were not found, as in another Supabase project."""
        return bool(self.identities_not_found) and not self.identities_deleted


@dataclass(frozen=True)
class RetentionReport:
    """What a check found, and did.  Counts only, never who."""

    # None: no end date is set.
    plan: DeletionPlan | None
    # The date the database had before this check.
    recorded_date: date | None = None
    users: int = 0
    rows: dict[str, int] | None = None
    # None: nothing was deleted, because it is not due or was only reported.
    result: DeletionResult | None = None
    # Another server or job was already at it, so this check did nothing.
    busy: bool = False


def plan_deletion(
    now: datetime, end_date: date | None, first_seen_at: datetime | None
) -> DeletionPlan | None:
    """Whether the deletion is due, and from when.  Pure.

    ``first_seen_at`` is when this same ``end_date`` was first recorded, or None.
    """
    if end_date is None:
        return None
    due_on = end_date + RETENTION
    allowed_from = None if first_seen_at is None else first_seen_at + NOTICE
    return DeletionPlan(
        end_date=end_date,
        due_on=due_on,
        allowed_from=allowed_from,
        is_due=(
            allowed_from is not None
            and now >= allowed_from
            and now.astimezone(UTC).date() >= due_on
        ),
    )


def describe(report: RetentionReport) -> str:
    """One line for the log, without personal data."""
    plan = report.plan
    if report.busy:
        return "another check is running, so this one did nothing"
    if plan is None:
        return "no end date set"
    allowed = (
        f"allowed from {plan.allowed_from.astimezone(UTC):%Y-%m-%d %H:%M} UTC at the earliest"
        if plan.allowed_from
        else f"allowed {NOTICE.days} days after this date is recorded at the earliest"
    )
    line = f"end date {plan.end_date}, deletion due on {plan.due_on}, {allowed}"
    if report.result is not None:
        line += f". Deletion ran: {describe_result(report.result)}"
    return line


def describe_result(result: DeletionResult) -> str:
    return (
        f"users: {result.users}, sign-in identities deleted: {result.identities_deleted}, "
        f"not found: {result.identities_not_found}, could not be deleted: "
        f"{result.identities_left}, users not finished because of an error: {result.failed}"
    )


def find_identity_admin() -> IdentityAdmin | None:
    """The Auth admin client, or None without a usable key or in local-dev mode."""
    try:
        return get_identity_admin()
    except NoshError:
        return None


async def forget_end_date(engine: AsyncEngine) -> date | None:
    """Remove the record, because no date is set any more.  Returns the date it had."""
    async with AsyncSession(engine) as db, db.begin():
        return await db.scalar(delete(PilotRetention).returning(PilotRetention.end_date))


async def check_retention(
    engine: AsyncEngine,
    *,
    end_date: date | None,
    identity_admin: IdentityAdmin | None,
    now: datetime,
    apply: bool,
) -> RetentionReport:
    """Record the end date, and delete everyone's data if that is due.

    Without ``apply`` it only reads and reports, and without a date it does nothing.
    Repeating it is safe: a run finishes what an earlier one left, and deletes what was
    added since.
    """
    if end_date is None:
        return RetentionReport(plan=None)
    if not apply:
        return (await _look(engine, end_date, now, record=False))[0]

    async with _only_one_run(engine) as alone:
        if not alone:
            return RetentionReport(plan=plan_deletion(now, end_date, None), busy=True)
        report, user_ids = await _look(engine, end_date, now, record=True)
        if report.plan is None or not report.plan.is_due:
            return report
        return replace(report, result=await _delete_users(engine, user_ids, identity_admin, now))


@asynccontextmanager
async def _only_one_run(engine: AsyncEngine) -> AsyncIterator[bool]:
    """Hold the lock on a connection of its own.  Gives False if another run has it.

    The lock lasts as long as that connection's transaction, whatever other sessions
    commit, and goes with the connection if the server dies.
    """
    guard = await engine.connect()
    try:
        yield bool(await guard.scalar(select(func.pg_try_advisory_xact_lock(_LOCK_KEY))))
    finally:
        try:
            await guard.close()
        except Exception as exc:
            # The connection was lost, and the lock with it.  What the run did stands.
            logger.warning("Pilot retention: the lock was lost: %s", type(exc).__name__)


async def _look(
    engine: AsyncEngine, end_date: date, now: datetime, *, record: bool
) -> tuple[RetentionReport, list[uuid.UUID]]:
    """Read the state, and with ``record`` store a date not seen before."""
    async with AsyncSession(engine) as db:
        recorded = (
            await db.execute(select(PilotRetention.end_date, PilotRetention.first_seen_at))
        ).one_or_none()
        first_seen_at = None
        if recorded is not None and recorded.end_date == end_date:
            first_seen_at = recorded.first_seen_at
        elif record:
            await _record(db, end_date, now)
            first_seen_at = now
        user_ids = await list_user_ids(db)
        report = RetentionReport(
            plan=plan_deletion(now, end_date, first_seen_at),
            recorded_date=recorded.end_date if recorded else None,
            users=len(user_ids),
            rows=await count_personal_rows(db),
        )
    return report, user_ids


async def _record(db: AsyncSession, end_date: date, now: datetime) -> None:
    """Store a date not seen before.  It replaces the old one, and the week starts again."""
    await db.execute(delete(PilotRetention))
    await db.execute(pg_insert(PilotRetention).values(id=1, end_date=end_date, first_seen_at=now))
    await db.commit()


async def _delete_users(
    engine: AsyncEngine,
    user_ids: list[uuid.UUID],
    identity_admin: IdentityAdmin | None,
    now: datetime,
) -> DeletionResult:
    """Delete everyone's product data, and only then the sign-in identities.

    In this order a slow or broken Supabase Auth keeps nobody's product data.  Each user
    has their own transactions, so that an error with one does not keep the others.
    """
    if not user_ids:
        return DeletionResult(users=0)
    async with AsyncSession(engine) as db, db.begin():
        await db.execute(
            update(PilotRetention).values(
                last_run_at=now,
                last_run_users=len(user_ids),
                last_run_identities_deleted=None,
                last_run_identities_not_found=None,
                last_run_identities_left=None,
                last_run_failed=None,
            )
        )

    failed = 0
    emptied: list[uuid.UUID] = []
    for user_id in user_ids:
        try:
            async with AsyncSession(engine) as db:
                await delete_all_but_id(db, user_id)
            emptied.append(user_id)
        except Exception as exc:
            failed += 1
            _log_failure(exc)

    deleted = not_found = left = 0
    for user_id in emptied:
        if identity_admin is None:
            left += 1
            continue
        try:
            if await identity_admin.delete_identity(user_id):
                deleted += 1
            else:
                not_found += 1
            async with AsyncSession(engine) as db:
                # The empty profile, and whatever was written since.
                await delete_product_data(db, user_id)
        except IdentityDeletionError:
            left += 1
        except Exception as exc:
            failed += 1
            _log_failure(exc)

    result = DeletionResult(
        users=len(user_ids),
        identities_deleted=deleted,
        identities_not_found=not_found,
        identities_left=left,
        failed=failed,
    )
    try:
        async with AsyncSession(engine) as db, db.begin():
            await db.execute(
                update(PilotRetention).values(
                    last_run_identities_deleted=deleted,
                    last_run_identities_not_found=not_found,
                    last_run_identities_left=left,
                    last_run_failed=failed,
                )
            )
    except Exception as exc:  # The deletion is done: still report it.
        logger.error("Pilot retention: the counts were not saved: %s", type(exc).__name__)
    return result


def _log_failure(exc: Exception) -> None:
    logger.error("Pilot retention: one user's deletion failed: %s", type(exc).__name__)
