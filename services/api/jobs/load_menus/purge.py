"""Remove what came from one source (D034), in one transaction.

Supported invocation (from ``services/api``)::

    DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \\
      uv run --frozen python -m jobs.load_menus.purge mealme

This prints what would go and removes nothing; add ``--apply`` to remove it.
``--store <area>/<slug>`` limits it to one store.

A place that a visit, suggestion, place state, cuisine or other source refers to
stays, with the name, address and location the source gave.  Its metadata then
names the purged source.  Later purges list it, and remove it once nothing
refers to it.

Dish offerings built only from the source go, reviewed and published ones
included, and so do the owner's answers for those restaurants.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy.exc import SQLAlchemyError

from app.core.errors import NoshError
from app.menus.service import PURGEABLE_SOURCES, purge_source
from jobs.load_menus.loader import error_text, run_in_transaction


async def main() -> None:
    """Report on, or purge, the source named on the command line."""
    parser = argparse.ArgumentParser(description="Remove one source's content.")
    parser.add_argument("source", choices=PURGEABLE_SOURCES)
    parser.add_argument("--apply", action="store_true", help="remove; without it, only report")
    parser.add_argument("--store", metavar="AREA/SLUG", help="remove only this store")
    arguments = parser.parse_args()
    try:
        report = await run_in_transaction(
            lambda db: purge_source(
                db, arguments.source, apply=arguments.apply, store=arguments.store
            ),
            apply=arguments.apply,
        )
    except (NoshError, OSError, SQLAlchemyError) as exc:
        sys.exit(f"Nothing was removed. {error_text(exc)}")
    print(
        f"Content from {arguments.source}" + (f", {arguments.store}:" if arguments.store else ":")
    )
    print(f"  menu items: {report.menu_items}")
    print(f"  dish offerings built from them, reviewed ones included: {report.offerings}")
    print(f"  menu questions, answered ones included: {report.menu_questions}")
    print(f"  place sources: {report.place_sources}")
    print(f"  places: {report.places}")
    print(f"  places kept, another source lists them: {report.places_kept_other_source}")
    print(
        "  places kept, a visit, suggestion, place state or cuisine refers to them: "
        f"{report.places_kept_referenced}"
    )
    if report.places_kept_other_source or report.places_kept_referenced:
        print("    kept places keep the source's name, address and location")
    print(f"  of the kept places, already kept by an earlier purge: {len(report.kept_before)}")
    for place in report.kept_before:
        print(f"    {place}")
    print("Removed." if arguments.apply else "Dry run: nothing was removed. Add --apply to remove.")


if __name__ == "__main__":
    asyncio.run(main())
