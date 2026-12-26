"""Menu loader: stores the menus of a MealMe pull as provider content (D034).

Supported invocation (from ``services/api``)::

    DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \\
      uv run --frozen python -m jobs.load_menus.loader /path/to/pull

The folder holds one folder per area.  This prints a report and writes nothing;
add ``--apply`` to write.  Everything loads in one transaction, and loading the
same pull again changes nothing.  A store the database would refuse is listed
and left out; a dry run finds it too, by writing and taking it back.

``jobs.load_menus.purge`` removes the menu items and source rows.  It keeps a
place that a visit, suggestion, place state, cuisine or other source refers to,
with the name, address and location from the pull.

Pulls carry a date and no time.  A pull from the stored menu's day with other
content is therefore listed and left out; ``--replace-same-day`` loads it.

MealMe has not confirmed that its content may be stored (D042).  Menus
have no time limit unless ``--expires-after-days`` sets one, for a licence that
states a term (D076).  Nothing deletes expired rows yet.
Menus are third-party content: never commit a pull.

Replacing a menu withdraws the offerings built from it until
``jobs.map_menus.mapper`` runs again.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from collections import Counter
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TypeVar

from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import get_settings
from app.core.errors import NoshError
from app.menus.pull import FEW_ITEMS, HIGH_PRICE_CENTS, Pull, read_pull
from app.menus.service import LoadReport, check_dishes_loaded, load_menus

T = TypeVar("T")


def _days(text: str) -> int:
    days = int(text)
    if not 1 <= days <= 3650:
        raise ValueError
    return days


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Load the menus of a MealMe pull.")
    parser.add_argument("path", type=Path, help="the pull's folder, with one folder per area")
    parser.add_argument("--apply", action="store_true", help="write; without it, only report")
    parser.add_argument(
        "--expires-after-days",
        type=_days,
        metavar="DAYS",
        help="days from retrieval to expiry, if the source's terms set one (default: no limit)",
    )
    parser.add_argument(
        "--accept-review",
        action="append",
        default=[],
        metavar="AREA/SLUG",
        help="load this store although its match needs review; repeat for each store",
    )
    parser.add_argument(
        "--without-matches", action="store_true", help="ignore dish_matches.csv and store no dish"
    )
    parser.add_argument(
        "--replace-same-day",
        action="store_true",
        help="replace a menu retrieved on the same day with this pull's different one",
    )
    return parser.parse_args()


async def run_in_transaction(work: Callable[[AsyncSession], Awaitable[T]], *, apply: bool) -> T:
    """Run ``work`` in one transaction and commit only if ``apply`` is set."""
    engine = create_async_engine(
        get_settings().async_database_url, echo=False, isolation_level="READ COMMITTED"
    )
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with factory() as db:
            result = await work(db)
            await (db.commit() if apply else db.rollback())
            return result
    finally:
        await engine.dispose()


def error_text(exc: NoshError | OSError | SQLAlchemyError) -> str:
    """Say what went wrong, without SQL, its values or the database URL."""
    if isinstance(exc, NoshError):
        return f"{exc.code}: {exc}"
    if isinstance(exc, SQLAlchemyError):
        detail = str(exc.orig) if isinstance(exc, DBAPIError) else type(exc).__name__
        return f"menu_database_error: {detail}"
    return f"menu_unreadable: {exc}"


def _print_stores(title: str, stores: list[str]) -> None:
    print(f"  {title}: {len(stores)}")
    for store in stores:
        print(f"    {store}")


def _print_report(pull: Pull, report: LoadReport, expires_after: timedelta | None) -> None:
    items = [(store.key, item) for store in pull.stores for item in store.items]
    now = datetime.now(UTC)
    print(f"Restaurants in the pull: {pull.restaurants}")
    print(f"  without a menu file: {pull.without_menu_file}")
    print(f"  skipped: {len(pull.skipped)}")
    for reason, count in Counter(reason for _, reason, _ in pull.skipped).items():
        print(f"    {reason}: {count}")
        for key, why, detail in pull.skipped:
            if why == reason:
                print(f"      {key}" + (f" ({detail})" if detail else ""))
    print(f"Usable stores: {len(pull.stores)}")
    print(f"  added: {len(report.added)}")
    _print_stores("of these, back on a place that a purge had kept", report.reattached)
    print(f"  replaced: {len(report.replaced)}")
    _print_stores(
        "of these, moved to a new MealMe id",
        [f"{key} ({old} to {new})" for key, old, new in report.id_changed],
    )
    print(f"  unchanged: {len(report.unchanged)}")
    _print_stores("left alone, a newer pull is stored", report.older_than_stored)
    _print_stores(
        "left alone, a different menu from the same day is stored (--replace-same-day loads it)",
        report.same_day,
    )
    _print_stores("refused, the MealMe id is stored for another restaurant", report.id_taken)
    _print_stores(
        "skipped, the database refuses them", [f"{key} ({why})" for key, why in report.refused]
    )
    _print_stores(
        f"under {FEW_ITEMS} items", [s.key for s in pull.stores if len(s.items) < FEW_ITEMS]
    )
    if expires_after is not None:
        _print_stores(
            "already past their expiry",
            [s.key for s in pull.stores if s.retrieved_at + expires_after <= now],
        )
    print(f"Stored earlier, not loadable from this pull: {len(report.left_stored)}")
    for key, why in report.left_stored:
        print(f"  {key} ({why})")
    if report.left_stored:
        print("  They keep their old menu. To remove one: jobs.load_menus.purge --store")
    print(f"Item rows to add: {report.items_written}, to remove: {report.items_removed}")
    print(f"Items in the usable stores: {len(items)}")
    tiers = Counter(item.match_tier or "no catalog match" for _, item in items)
    for tier, count in tiers.most_common():
        print(f"  {tier}: {count}")
    print(f"  no MealMe item id: {sum(item.provider_item_id is None for _, item in items)}")
    print(f"  price of 0, stored as no single price: {pull.zero_prices}")
    print(f"  price that cannot be read, stored as none: {pull.unreadable_prices}")
    high = [key for key, item in items if (item.price_cents or 0) > HIGH_PRICE_CENTS]
    print(f"  over ${HIGH_PRICE_CENTS // 100}: {len(high)}")
    for key, count in Counter(high).items():
        print(f"    {key}: {count}")
    print(
        f"Lines left out: {pull.duplicate_lines} exact duplicates, {pull.unnamed_lines} unnamed, "
        f"{pull.unreadable_lines} marked unreadable"
    )


async def main() -> None:
    """Report on, or load, the pull named on the command line."""
    arguments = _arguments()
    days = arguments.expires_after_days
    expires_after = None if days is None else timedelta(days=days)
    try:
        pull = read_pull(
            arguments.path,
            accept_review=arguments.accept_review,
            with_matches=not arguments.without_matches,
        )

        async def work(db: AsyncSession) -> LoadReport:
            await check_dishes_loaded(db, pull.dish_ids)
            return await load_menus(
                db,
                pull,
                expires_after=expires_after,
                apply=arguments.apply,
                replace_same_day=arguments.replace_same_day,
            )

        report = await run_in_transaction(work, apply=arguments.apply)
    except (NoshError, OSError, SQLAlchemyError) as exc:
        sys.exit(f"Nothing was loaded. {error_text(exc)}")
    _print_report(pull, report, expires_after)
    if report.added or report.replaced:
        print("Next: jobs.map_menus.mapper. Replaced menus have no published offering until then.")
    print("Loaded." if arguments.apply else "Dry run: nothing was written. Add --apply to load.")


if __name__ == "__main__":
    asyncio.run(main())
