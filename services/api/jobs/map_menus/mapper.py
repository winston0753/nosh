"""Map the stored menus to catalog dishes (D034, D054).  No model is called.

Supported invocation (from ``services/api``)::

    DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \\
      uv run --frozen python -m jobs.map_menus.mapper

This prints a report and writes nothing; add ``--apply`` to write.  Run it after
loading menus, loading a catalog release, merging dishes or answering questions.
Running it again changes nothing.

It writes dish offerings that wait for review, and questions for the owner.  It
approves and publishes nothing: see ``jobs.review_offerings.review``.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy.exc import SQLAlchemyError

from app.core.errors import NoshError
from app.offerings.mapping import Method
from app.offerings.service import MapReport, map_menus
from jobs.load_menus.loader import error_text, run_in_transaction

_MOST_COMMON = 20


def _print_report(report: MapReport) -> None:
    print(f"Menu lines: {report.lines}, at {report.places} restaurants")
    print(f"  past their expiry (mapped, never published): {report.expired_lines}")
    print(f"  mapped to a dish: {report.mapped.total()}")
    for method in Method:
        print(f"    {method}: {report.mapped[method]}")
    print(f"  waiting for the owner's answer: {report.lines_asked}")
    print(f"  the owner said no dish fits: {report.lines_answered_none}")
    print(f"  the owner's answer is a dish of another protein: {report.lines_answer_unfit}")
    print(f"  not in the catalog: {report.not_in_catalog.total()}")
    for name, count in report.not_in_catalog.most_common(_MOST_COMMON):
        print(f"    {name}: {count}")
    print(f"Restaurants with a cuisine, needed to infer a dish: {report.places_with_cuisine}")
    print(f"Offerings supported by a line: {report.offerings}")
    print(f"  added, waiting for review: {report.offerings_added}")
    print(f"  removed, no line supports them: {report.offerings_removed}")
    print(f"  back to waiting, the reviewed lines are gone: {report.back_to_pending}")
    print(
        "  moved to the dish theirs was merged into, where any review is that dish's own: "
        f"{report.moved_to_merged_dish}"
    )
    print(f"Evidence rows to add: {report.evidence_written}, to remove: {report.evidence_removed}")
    print(f"Open questions: {report.open_questions}")
    print(f"  added: {report.questions_added}, removed: {report.questions_removed}")


async def main() -> None:
    """Report on, or write, the mapping of every stored menu."""
    parser = argparse.ArgumentParser(description="Map the stored menus to catalog dishes.")
    parser.add_argument("--apply", action="store_true", help="write; without it, only report")
    arguments = parser.parse_args()
    try:
        report = await run_in_transaction(
            lambda db: map_menus(db, apply=arguments.apply), apply=arguments.apply
        )
    except (NoshError, OSError, SQLAlchemyError) as exc:
        sys.exit(f"Nothing was mapped. {error_text(exc)}")
    _print_report(report)
    print("Mapped." if arguments.apply else "Dry run: nothing was written. Add --apply to write.")


if __name__ == "__main__":
    asyncio.run(main())
