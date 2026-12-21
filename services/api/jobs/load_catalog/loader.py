"""Catalog loader: puts one catalog release into the database.

Supported invocation (from ``services/api``)::

    DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \\
      uv run --frozen python -m jobs.load_catalog.loader /path/to/catalog.json 1.0

The full catalog is kept outside this repository.  Every automatic check runs
first, and everything loads in one transaction: a failure loads nothing.
Running the same file and number again changes nothing.

A dish number whose name differs from the loaded one is refused, because it may
have been reused for another dish.  If it is the same dish with a better name,
allow it with ``--rename <number>``, once for each dish.

``--allow-sample`` accepts ``catalog/catalog-sample.json``.  Use it only on a
disposable database: the sample takes the release number, so the full file can
no longer load under it.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.catalog.loading import CatalogFile, LoadReport, load_release, parse_catalog_file
from app.config import get_settings
from app.core.errors import NoshError


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Load a dish catalog release.")
    parser.add_argument("path", type=Path, help="the catalog JSON file")
    parser.add_argument("release", help="its edition.release number, such as 1.0")
    parser.add_argument("--allow-sample", action="store_true", help="accept a sample file")
    parser.add_argument(
        "--rename",
        type=int,
        action="append",
        default=[],
        metavar="NUMBER",
        help="let the file change this dish's name; repeat for each dish",
    )
    return parser.parse_args()


def _database_error(exc: SQLAlchemyError) -> str:
    """Say what the database answered, without the SQL, its values or the URL."""
    return str(exc.orig) if isinstance(exc, DBAPIError) else type(exc).__name__


def _print_report(catalog: CatalogFile, report: LoadReport) -> None:
    if report.already_loaded:
        print(f"Catalog {catalog.number} is already loaded. Nothing changed.")
        return
    print(f"Catalog {catalog.number} loaded: {len(catalog.dishes)} dishes in the file.")
    print(f"  added: {report.dishes_added}")
    print(f"  changed: {report.dishes_changed} dishes, {report.facts_changed} facts")
    print(f"  merged dishes left alone: {report.merged_left_alone}")
    print(
        f"  aliases skipped: {report.aliases_same_as_name} the same as the dish's name, "
        f"{report.aliases_repeated} repeated"
    )
    print(f"  reviewed or source-backed facts kept against the file: {len(report.protected_facts)}")
    for dish_id, name in report.protected_facts:
        print(f"    dish {dish_id}: {name}")


async def main() -> None:
    """Load the catalog file named on the command line."""
    arguments = _arguments()
    try:
        catalog = parse_catalog_file(
            arguments.path.read_bytes(), arguments.release, allow_sample=arguments.allow_sample
        )
        engine = create_async_engine(
            get_settings().async_database_url, echo=False, isolation_level="READ COMMITTED"
        )
        factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
        try:
            async with factory.begin() as db:
                report = await load_release(db, catalog, allowed_renames=arguments.rename)
        finally:
            await engine.dispose()
    except (NoshError, OSError) as exc:
        code = exc.code if isinstance(exc, NoshError) else "catalog_unreadable"
        sys.exit(f"Nothing was loaded. {code}: {exc}")
    except SQLAlchemyError as exc:
        sys.exit(f"Nothing was loaded. catalog_database_error: {_database_error(exc)}")
    _print_report(catalog, report)


if __name__ == "__main__":
    asyncio.run(main())
