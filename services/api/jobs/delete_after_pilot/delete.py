"""Delete everyone's data once the pilot has been over for 90 days (D079).

Supported invocation (from ``services/api``), with the same PILOT_END_DATE as the
server, and its SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY::

    DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \\
      PILOT_END_DATE=YYYY-MM-DD uv run --frozen python -m jobs.delete_after_pilot.delete

This prints the state and what would go, and changes nothing.  With ``--apply`` it does
what the server does by itself every day while it is awake: it records the date, and
deletes only if the date is 90 days past and was recorded at least 7 days ago.  A date
that differs from the recorded one replaces it and starts the 7 days again.

Without a usable key the product data still goes, and the sign-in identities that stay
are counted.  Run it again with the key to delete those.

It exits with 1 when something due for deletion is left.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import UTC, datetime

from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import get_settings
from app.retention.service import (
    RetentionReport,
    check_retention,
    describe,
    describe_result,
    find_identity_admin,
)


def _print_report(report: RetentionReport, *, has_key: bool) -> None:
    print(f"State: {describe(report)}")
    if report.busy or report.plan is None:
        return
    if report.recorded_date not in (None, report.plan.end_date):
        print(f"The database had another end date recorded: {report.recorded_date}")
    if report.result is None:
        print(f"Due now: {'yes' if report.plan.is_due else 'no'}")
        print(f"Users with data: {report.users}")
        for table, count in (report.rows or {}).items():
            print(f"  {table}: {count}")
    if not has_key:
        print("No usable SUPABASE_SERVICE_ROLE_KEY here: sign-in identities cannot be deleted.")


async def main() -> None:
    """Report on, or run, the deletion."""
    parser = argparse.ArgumentParser(description="Delete all pilot data once that is due.")
    parser.add_argument("--apply", action="store_true", help="delete; without it, only report")
    apply: bool = parser.parse_args().apply

    settings = get_settings()
    if settings.pilot_end_date is None:
        # Clearing the server's record is left to the server: it may have a date.
        print("PILOT_END_DATE is not set here. Nothing was changed.")
        return
    identity_admin = find_identity_admin()
    engine = create_async_engine(settings.async_database_url, hide_parameters=True)
    try:
        report = await check_retention(
            engine,
            end_date=settings.pilot_end_date,
            identity_admin=identity_admin,
            now=datetime.now(UTC),
            apply=apply,
        )
    except (OSError, SQLAlchemyError) as exc:
        detail = exc.orig if isinstance(exc, DBAPIError) else type(exc).__name__
        sys.exit(f"The run stopped: {detail}. It is safe to run again.")
    finally:
        await engine.dispose()

    _print_report(report, has_key=identity_admin is not None)
    if report.result is not None:
        if not report.result.complete:
            sys.exit(f"Not everything was deleted: {describe_result(report.result)}. Run it again.")
        print("Deleted.")
    elif not apply:
        print("Dry run: nothing was written. Add --apply to run it.")
    elif not report.busy:
        print("Not due: the end date is recorded and nothing was deleted.")


if __name__ == "__main__":
    asyncio.run(main())
