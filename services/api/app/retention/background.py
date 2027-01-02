"""Runs the retention check inside the API process (D079)."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, date, datetime

from app.core.database import get_engine
from app.retention.service import (
    RetentionReport,
    check_retention,
    describe,
    find_identity_admin,
    plan_deletion,
)

# Shortly after the start rather than during it, so that it never delays the first
# request or keeps a broken database from being reported by /health/ready.
FIRST_CHECK_SECONDS = 30.0
INTERVAL_SECONDS = 24 * 60 * 60.0

logger = logging.getLogger("uvicorn.error")


async def watch_retention(end_date: date | None) -> None:
    """Check after the start and then daily, until cancelled.

    An error is logged and the next check tries again; it never reaches the API.
    Without an end date, one check clears a record left from an earlier date, and
    that is all.
    """
    now = datetime.now(UTC)
    logger.info(
        "Pilot retention: %s", describe(RetentionReport(plan=plan_deletion(now, end_date, None)))
    )
    await asyncio.sleep(FIRST_CHECK_SECONDS)
    while True:
        try:
            report = await check_retention(
                get_engine(),
                end_date=end_date,
                identity_admin=find_identity_admin(),
                now=datetime.now(UTC),
                apply=True,
            )
            incomplete = report.result is not None and not report.result.complete
            logger.log(
                logging.ERROR if incomplete else logging.INFO,
                "Pilot retention: %s",
                describe(report),
            )
            if end_date is None:
                return
        except Exception as exc:
            logger.error("Pilot retention: the check failed: %s", type(exc).__name__)
        await asyncio.sleep(INTERVAL_SECONDS)
