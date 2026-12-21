"""Score one generated catalog batch against the answer key (D053).

Supported invocation (from ``services/api``; no database is used)::

    uv run --frozen python -m jobs.evaluate_catalog.evaluate \\
      --catalog /path/to/catalog.json --batch /path/to/batch.json

The batch is ``{"dishes": [record, ...]}`` in the catalog's record format; the
number ``n`` may be left out.  The key dishes are read from the full catalog,
which is kept outside this repository.  Exit code: 0 the batch passes, 1 it
fails and must be redone, 2 the files cannot be used.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Final

from app.catalog.evaluation import BatchResult, build_answer_key, parse_corrections, score_batch
from app.catalog.loading import read_json
from app.catalog.records import parse_dishes
from app.core.errors import NoshError

_CORRECTIONS: Final = Path(__file__).resolve().parents[4] / "catalog" / "answer-key-v1.1.json"


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Score a batch against the answer key.")
    parser.add_argument("--catalog", type=Path, required=True, help="the full catalog file")
    parser.add_argument("--batch", type=Path, required=True, help="the batch to score")
    parser.add_argument("--corrections", type=Path, default=_CORRECTIONS)
    return parser.parse_args()


def evaluate(catalog: Path, batch: Path, corrections: Path) -> BatchResult:
    raw_catalog = read_json(catalog.read_bytes()).get("dishes")
    parsed = parse_dishes(raw_catalog)
    if parsed.problems or not isinstance(raw_catalog, list):
        raise NoshError(
            code="catalog_invalid",
            message=f"The catalog file fails its checks, starting with {parsed.problems[0]}",
            status_code=422,
        )
    key = build_answer_key(raw_catalog, parse_corrections(read_json(corrections.read_bytes())))
    raw_batch = read_json(batch.read_bytes()).get("dishes")
    if not isinstance(raw_batch, list) or not raw_batch:
        raise NoshError(
            code="batch_invalid",
            message="The batch file has no filled 'dishes' list, so there is nothing to score",
            status_code=422,
        )
    return score_batch(raw_batch, key, [dish.name for dish in parsed.records])


def _print_result(result: BatchResult) -> None:
    print(f"Key dishes ({len(result.key_dishes)}): {', '.join(result.key_dishes)}")
    print(f"Automatic checks: {len(result.problems)} problem(s)")
    for problem in result.problems:
        print(f"  {problem}")
    print("Must be right (each 90% exact):")
    for name, score in result.must_be_right.items():
        print(f"  {name}: {score}")
    print(f"Judgement (95% together): {result.judgement_pooled}")
    for name, score in result.judgement.items():
        print(f"  {name}: {score}")
    if result.mismatches:
        print("Differences:")
        for item in result.mismatches:
            print(f"  {item.dish}, {item.field}: key {item.key}, batch {item.batch}")
    print(f"Missed allergens for the owner to review: {len(result.missed_allergens)}")
    for missed in result.missed_allergens:
        print(f"  {missed.dish}: {missed.allergen}")
    print("PASS" if result.passed else "FAIL: " + "; ".join(result.failures))


def main() -> None:
    """Score the batch named on the command line."""
    arguments = _arguments()
    try:
        result = evaluate(arguments.catalog, arguments.batch, arguments.corrections)
    except (NoshError, OSError) as exc:
        code = exc.code if isinstance(exc, NoshError) else "catalog_unreadable"
        print(f"{code}: {exc}", file=sys.stderr)
        sys.exit(2)
    _print_result(result)
    sys.exit(0 if result.passed else 1)


if __name__ == "__main__":
    main()
