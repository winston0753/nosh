"""Load the hand-gathered facts about pilot restaurants (D064).

Supported invocation (from ``services/api``, with ``DATABASE_URL`` set)::

    uv run --frozen python -m jobs.load_place_facts.loader /path/to/folder

The folder holds three CSV files, each with a header row:

- ``places.csv``: store, area, recommended (yes, no or empty), and optionally
  exact_point (the stored location is the restaurant's own address) and chain, both
  yes, no or empty.  The area is an id from ``app/places/areas.json``.
- ``hours.csv``: store, weekday (mon..sun), open_minute, close_minute, source_url,
  checked_on (YYYY-MM-DD).  Minutes count from midnight.  A close past midnight is
  over 1440 and belongs to the day it opened.
- ``exclusions.csv``: store, dish_id, meal_type (lunch or dinner)

``store`` is the ``<area>/<slug>`` key that the menu jobs use.  ``places.csv``
names the stores; everything stored for them is replaced, and other stores stay.
An empty yes or no keeps the earlier answer.  A store without hours is never
suggested.

This prints a report and writes nothing; add ``--apply`` to write.  Never commit
these files.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import sys
from collections import Counter
from collections.abc import Iterator
from datetime import date
from pathlib import Path
from typing import Final

from sqlalchemy.exc import SQLAlchemyError

from app.core.errors import NoshError
from app.places.areas import is_known_area
from app.places.pilot import Hours, StoreFacts, replace_place_facts
from app.schedules.validation import MEAL_TYPES
from jobs.load_menus.loader import error_text, run_in_transaction

_WEEKDAYS: Final = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_ANSWERS: Final[dict[str, bool | None]] = {"yes": True, "no": False, "": None}


def _bad_row(path: Path, line: int, message: str) -> NoshError:
    return NoshError(
        code="place_facts_invalid", message=f"{path.name}, line {line}: {message}", status_code=422
    )


def _rows(
    path: Path, *columns: str, optional: tuple[str, ...] = ()
) -> Iterator[tuple[int, dict[str, str]]]:
    try:
        with path.open(newline="", encoding="utf-8-sig") as file:
            reader = csv.DictReader(file)
            if set(columns) - set(reader.fieldnames or ()):
                raise _bad_row(path, 1, f"the columns must be {', '.join(columns)}")
            for row in reader:
                yield (
                    reader.line_num,
                    {name: (row.get(name) or "").strip() for name in (*columns, *optional)},
                )
    except (UnicodeDecodeError, csv.Error) as exc:
        raise _bad_row(path, 1, "not a readable UTF-8 CSV file") from exc


def read_facts(folder: Path) -> list[StoreFacts]:
    """Read and check the three files."""
    stores: dict[str, StoreFacts] = {}
    path = folder / "places.csv"
    marks = ("exact_point", "chain")
    for line, row in _rows(path, "store", "area", "recommended", optional=marks):
        answers = [row[column].lower() for column in ("recommended", *marks)]
        if row["store"] in stores:
            raise _bad_row(path, line, "this store is listed twice")
        if not row["store"] or not set(answers) <= _ANSWERS.keys():
            raise _bad_row(path, line, "needs a store, an area, and yes, no or nothing")
        if not is_known_area(row["area"]):
            raise _bad_row(path, line, f"{row['area']!r} is not an area id")
        recommended, exact_point, is_chain = (_ANSWERS[answer] for answer in answers)
        stores[row["store"]] = StoreFacts(
            row["store"],
            row["area"],
            recommended,
            exact_point=exact_point,
            is_chain=is_chain,
        )

    def store_of(line: int, row: dict[str, str]) -> StoreFacts:
        if row["store"] not in stores:
            raise _bad_row(path, line, f"{row['store']!r} is not in places.csv")
        return stores[row["store"]]

    path = folder / "hours.csv"
    columns = ("store", "weekday", "open_minute", "close_minute", "source_url", "checked_on")
    for line, row in _rows(path, *columns):
        try:
            hours = Hours(
                weekday=_WEEKDAYS.index(row["weekday"].lower()),
                open_minute=int(row["open_minute"]),
                close_minute=int(row["close_minute"]),
                source_url=row["source_url"],
                checked_on=date.fromisoformat(row["checked_on"]),
            )
        except ValueError as exc:
            raise _bad_row(path, line, f"cannot be read: {exc}") from exc
        length = hours.close_minute - hours.open_minute
        if not (0 <= hours.open_minute < 1440 and 0 < length <= 1440 and hours.source_url):
            raise _bad_row(path, line, "needs a span of up to 24 hours and its source")
        store = store_of(line, row)
        if any(
            (h.weekday, h.open_minute) == (hours.weekday, hours.open_minute) for h in store.hours
        ):
            raise _bad_row(path, line, "this store already opens then")
        store.hours.append(hours)

    path = folder / "exclusions.csv"
    for line, row in _rows(path, "store", "dish_id", "meal_type"):
        if not (row["dish_id"].isascii() and row["dish_id"].isdigit()):
            raise _bad_row(path, line, "dish_id is a catalog number")
        if row["meal_type"] not in MEAL_TYPES:
            raise _bad_row(path, line, f"meal_type is {' or '.join(MEAL_TYPES)}")
        exclusion = int(row["dish_id"]), row["meal_type"]
        store = store_of(line, row)
        if exclusion not in store.exclusions:
            store.exclusions.append(exclusion)
    return list(stores.values())


def _print_report(stores: list[StoreFacts]) -> None:
    print(f"Restaurants: {len(stores)}")
    for area, count in Counter(facts.area for facts in stores).items():
        print(f"  {area}: {count}")
    answers = Counter(facts.recommended for facts in stores)
    print(f"  recommended: {answers[True]}, not: {answers[False]}, no answer: {answers[None]}")
    for name, marks in (
        ("exact point", Counter(facts.exact_point for facts in stores)),
        ("chain", Counter(facts.is_chain for facts in stores)),
    ):
        print(f"  {name}: {marks[True]}, not: {marks[False]}, no answer: {marks[None]}")
    print(f"Spans of opening hours: {sum(len(facts.hours) for facts in stores)}")
    checked = [span.checked_on for facts in stores for span in facts.hours]
    if checked:
        print(f"  checked between {min(checked)} and {max(checked)}")
    unknown = [facts.store for facts in stores if not facts.hours]
    print(f"  without hours, so never suggested: {len(unknown)}")
    for store in unknown:
        print(f"    {store}")
    print(f"Dishes left out of a meal: {sum(len(facts.exclusions) for facts in stores)}")


async def main() -> None:
    """Report on, or load, the folder named on the command line."""
    parser = argparse.ArgumentParser(description="Load facts about pilot restaurants.")
    parser.add_argument("path", type=Path, help="the folder with the three CSV files")
    parser.add_argument("--apply", action="store_true", help="write; without it, only report")
    arguments = parser.parse_args()
    try:
        stores = read_facts(arguments.path)
        # A dry run writes too, and takes it back, so it finds what would be refused.
        await run_in_transaction(lambda db: replace_place_facts(db, stores), apply=arguments.apply)
    except (NoshError, OSError, SQLAlchemyError) as exc:
        sys.exit(f"Nothing was loaded. {error_text(exc)}")
    _print_report(stores)
    print("Loaded." if arguments.apply else "Dry run: nothing was written. Add --apply to load.")


if __name__ == "__main__":
    asyncio.run(main())
