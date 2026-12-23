"""Score the menu mapping against lines labelled by hand (D041, D054).

Supported invocation (from ``services/api``; no database is used)::

    uv run --frozen python -m jobs.evaluate_menu_mapping.evaluate \\
      --catalog /path/to/catalog.json --labelled /path/to/labelled.json

``app/offerings/evaluation.py`` describes the labelled file, and
``tests/data/menu-mapping-example.json`` is an invented example.  A labelled set
of real menu lines is third-party content: never commit one.

The real set and its pass mark are not decided (open question 17).  Without
``--min-precision`` or ``--min-recall`` this only reports.  Exit code: 0 no given
mark is missed, 1 one is, 2 the files cannot be used.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from app.catalog.loading import read_json
from app.catalog.records import parse_dishes
from app.core.errors import NoshError
from app.offerings.evaluation import (
    Score,
    failures,
    parse_labelled_set,
    score_mapping,
)
from app.offerings.mapping import Catalog, CatalogDish


def _share(text: str) -> float:
    share = float(text)
    if not 0 < share <= 1:
        raise ValueError
    return share


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Score the menu mapping.")
    parser.add_argument("--catalog", type=Path, required=True, help="the catalog file")
    parser.add_argument("--labelled", type=Path, required=True, help="the labelled lines")
    parser.add_argument("--min-precision", type=_share, metavar="0-1")
    parser.add_argument("--min-recall", type=_share, metavar="0-1")
    return parser.parse_args()


def evaluate(catalog_path: Path, labelled_path: Path) -> tuple[Score, dict[int, str]]:
    parsed = parse_dishes(read_json(catalog_path.read_bytes()).get("dishes"))
    if parsed.problems:
        raise NoshError(
            code="catalog_invalid",
            message=f"The catalog file fails its checks, starting with {parsed.problems[0]}",
            status_code=422,
        )
    names = {dish.id: dish.name for dish in parsed.records if dish.id and dish.orderable}
    labelled = parse_labelled_set(read_json(labelled_path.read_bytes()), names.keys())
    catalog = Catalog(
        CatalogDish(
            dish.id,
            dish.name,
            tuple(dish.aliases),
            tuple(dish.cuisine_tags),
            tuple(ingredient.name for ingredient in dish.ingredients),
            tuple(dish.proteins),
        )
        for dish in parsed.records
        if dish.id and dish.orderable
    )
    return score_mapping(catalog, labelled), names


def _print_score(score: Score, names: dict[int, str]) -> None:
    print(f"Lines: {score.lines}")
    print(f"Precision, right among the lines given a dish: {score.precision}")
    for method, ratio in score.precision_by_method.items():
        print(f"  {method}: {ratio}")
    print(f"Recall, right among the lines that have a dish: {score.recall}")
    print(f"Sent to the owner, among the lines that should be: {score.asked}")
    print(f"Differences: {len(score.wrong)}")
    for line, found in score.wrong:
        expected = names[line.expected] if isinstance(line.expected, int) else line.expected
        got = names[found.dish_id] if found.dish_id is not None else found.outcome
        print(f"  {line.name}: expected {expected}, got {got}")


def main() -> None:
    """Score the labelled set named on the command line."""
    arguments = _arguments()
    try:
        score, names = evaluate(arguments.catalog, arguments.labelled)
    except (NoshError, OSError) as exc:
        code = exc.code if isinstance(exc, NoshError) else "mapping_files_unreadable"
        print(f"{code}: {exc}", file=sys.stderr)
        sys.exit(2)
    _print_score(score, names)
    if arguments.min_precision is None and arguments.min_recall is None:
        print("No mark was given, so this is a report and not a pass (open question 17).")
        return
    missed = failures(score, min_precision=arguments.min_precision, min_recall=arguments.min_recall)
    print("FAIL: " + "; ".join(missed) if missed else "Every given mark is met.")
    sys.exit(1 if missed else 0)


if __name__ == "__main__":
    main()
