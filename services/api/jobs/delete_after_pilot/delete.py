"""Delete everyone's data once the pilot has been over for 90 days (D079).

Supported invocation (from ``services/api``), with the same PILOT_END_DATE as the
server, and its SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY::

    DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \\
      PILOT_END_DATE=YYYY-MM-DD uv run --frozen python -m jobs.delete_after_pilot.delete

This prints the state and what would go, and changes nothing.  With ``--apply`` it does
what the server does by itself every day while it is awake: it records the date, and
deletes only if the date is 90 days past and was recorded at least 7 days ago.  A date
that differs from the recorded one replaces it and starts the 7 days again.  The server
uses the same record: once it is a week old, a server given that date can delete too.

Without a usable key the product data still goes, and the sign-in identities that stay
are counted.  Run it again with the key to delete those.

It first prints which database and which Supabase project it acts on.  If Supabase knows
none of the sign-ins, this may be the wrong project.  The run then keeps the users' IDs,
in empty profiles, and exits with 1.  Look at the project, and if the sign-ins really are
gone, run it again with ``--apply --identities-already-gone``.  Once a project has deleted
a sign-in, or you have used that flag, its host is remembered with the end date, and the
server and this job take a sign-in that it does not know as gone.

It exits with 1 when something due for deletion is left, or was added during the run, and
when ``--apply`` did nothing because another run was at it.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import UTC, datetime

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


def _check_settings(settings: Settings) -> None:
    """Refuse what the server refuses, such as sending the key without TLS.

    With neither sign-in setting there is no key to send, and product data can still go.
    """
    if settings.auth_local_dev or settings.normalised_supabase_url:
        try:
            settings.validate_auth_config()
        except RuntimeError as exc:
            sys.exit(f"Nothing was changed. {exc}")


def _print_targets(settings: Settings) -> None:
    """Name the two places this acts on, without user names, passwords or keys."""
    database = make_url(settings.async_database_url)
    print(f"Database: {database.database} on {database.host}")
    print(f"Supabase: {settings.supabase_host or 'not set'}", flush=True)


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
    parser.add_argument(
        "--identities-already-gone",
        action="store_true",
        help="with --apply: you checked that this is the right Supabase project, and the "
        "sign-ins it does not know are gone. Its host is then remembered as the right one, "
        "for the server too, until the end date is changed or removed",
    )
    arguments = parser.parse_args()
    apply: bool = arguments.apply
    already_gone: bool = arguments.identities_already_gone
    if already_gone and not apply:
        parser.error("--identities-already-gone needs --apply")

    settings = get_settings()
    _check_settings(settings)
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
            supabase_host=settings.supabase_host,
            now=datetime.now(UTC),
            apply=apply,
            identities_already_gone=already_gone,
        )
    except (OSError, SQLAlchemyError) as exc:
        detail = exc.orig if isinstance(exc, DBAPIError) else type(exc).__name__
        sys.exit(f"The run stopped: {detail}. It is safe to run again.")
    finally:
        await engine.dispose()

    _print_report(report, has_key=identity_admin is not None)
    if report.busy:
        sys.exit("This run deleted nothing. Run it again when the other one has ended.")
    if report.result is not None:
        if report.result.unconfirmed:
            print(
                f"WARNING: 0 sign-in identities deleted, {report.result.identities_not_found} "
                "not found. This may be the wrong Supabase project, so the users' IDs are kept. "
                "Compare the Supabase host above, and look at the project's users. If the "
                "sign-ins really are gone, add --identities-already-gone."
            )
        if not report.result.complete:
            # Repeating it as it is would not help while the project is in doubt.
            advice = "" if report.result.unconfirmed else " Run it again."
            sys.exit(f"Not everything was deleted: {describe_result(report.result)}.{advice}")
        print("Deleted.")
    elif not apply:
        print("Dry run: nothing was written. Add --apply to run it.")
    else:
        print(
            "Not due: the end date is recorded and nothing was deleted. Once it is due, this "
            "job or a server with the same date deletes."
        )


if __name__ == "__main__":
    asyncio.run(main())
