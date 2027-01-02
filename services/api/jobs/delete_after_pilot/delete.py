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

It first prints which database and which Supabase project it acts on.  Check that they
belong together: a sign-in that Supabase does not know counts as already gone, so with
another project's address and key the real sign-ins would stay.

It exits with 1 when something due for deletion is left.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import UTC, datetime
from urllib.parse import urlparse

from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import Settings, get_settings
from app.retention.service import (
    RetentionReport,
    check_retention,
    describe,
    describe_result,
    find_identity_admin,
)


def _print_targets(settings: Settings) -> None:
    """Name the two places this acts on, without user names, passwords or keys."""
    database = make_url(settings.async_database_url)
    supabase = urlparse(settings.normalised_supabase_url).hostname
    print(f"Database: {database.database} on {database.host}")
    print(f"Supabase: {supabase or 'not set'}", flush=True)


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
    _print_targets(settings)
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
        if report.result.found_no_identity:
            print(
                f"WARNING: 0 sign-in identities deleted, {report.result.identities_not_found} "
                "not found. If an earlier run did not delete them, this is the wrong Supabase "
                "project: compare the Supabase host above, and look at the project's users."
            )
        if not report.result.complete:
            sys.exit(f"Not everything was deleted: {describe_result(report.result)}. Run it again.")
        print("Deleted.")
    elif not apply:
        print("Dry run: nothing was written. Add --apply to run it.")
    elif not report.busy:
        print("Not due: the end date is recorded and nothing was deleted.")


if __name__ == "__main__":
    asyncio.run(main())
