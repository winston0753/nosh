"""Runs the retention check inside the API process (D079)."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, date, datetime

from app.config import get_settings
from app.core.database import get_engine
from app.retention.service import (
    RetentionReport,
    check_retention,
    describe,
    find_identity_admin,
    forget_end_date,
    plan_deletion,
)

# Shortly after the start rather than during it, so that it never delays the first
# request or keeps a broken database from being reported by /health/ready.
FIRST_CHECK_SECONDS = 30.0
INTERVAL_SECONDS = 24 * 60 * 60.0
# The longest wait before another try at removing the record.
MAX_RETRY_SECONDS = 60 * 60.0

logger = logging.getLogger("uvicorn.error")


async def watch_retention(end_date: date | None) -> None:
    """Check after the start and then daily, until cancelled.

    An error is logged and the next check tries again; it never reaches the API.
    Without an end date, it only removes the record of an earlier one.
    """
    plan = plan_deletion(datetime.now(UTC), end_date, None)
    logger.info("Pilot retention: %s", describe(RetentionReport(plan=plan)))
    if end_date is None:
        await _forget_earlier_date()
        return
    await asyncio.sleep(FIRST_CHECK_SECONDS)
    while True:
        try:
            report = await check_retention(
                get_engine(),
                end_date=end_date,
                identity_admin=find_identity_admin(),
                supabase_host=get_settings().supabase_host,
                now=datetime.now(UTC),
                apply=True,
            )
            logger.log(_level(report), "Pilot retention: %s", describe(report))
        except Exception as exc:
            logger.error("Pilot retention: the check failed: %s", type(exc).__name__)
        await asyncio.sleep(INTERVAL_SECONDS)


def _level(report: RetentionReport) -> int:
    incomplete = report.result is not None and not report.result.complete
    return logging.ERROR if incomplete else logging.INFO


async def _forget_earlier_date() -> None:
    """Remove the record at once, so that the same date set again waits its full week."""
    wait = FIRST_CHECK_SECONDS
    while True:
        try:
            forgotten = await forget_end_date(get_engine())
        except Exception as exc:
            logger.error(
                "Pilot retention: an earlier end date may still be recorded: %s",
                type(exc).__name__,
            )
            await asyncio.sleep(wait)
            wait = min(wait * 2, MAX_RETRY_SECONDS)
            continue
        if forgotten is not None:
            logger.info("Pilot retention: the earlier end date %s was removed", forgotten)
        return
