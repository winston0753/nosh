"""The owner's review of dish offerings, and publishing them (D034, D054).

Supported invocation (from ``services/api``, with ``DATABASE_URL`` set)::

    uv run --frozen python -m jobs.review_offerings.review offerings review.csv
    uv run --frozen python -m jobs.review_offerings.review decide review.csv --apply
    uv run --frozen python -m jobs.review_offerings.review questions questions.csv
    uv run --frozen python -m jobs.review_offerings.review answer questions.csv --apply
    uv run --frozen python -m jobs.review_offerings.review publish --store area/slug --apply
    uv run --frozen python -m jobs.review_offerings.review unpublish --all --apply
    uv run --frozen python -m jobs.review_offerings.review paused
    uv run --frozen python -m jobs.review_offerings.review resume OFFERING_ID --apply

``offerings`` and ``questions`` write a sheet with an empty last column.  Fill in
``decision`` with approve or reject, and ``answer`` with a dish number or none;
rows left empty are skipped.  ``decide`` and ``answer`` read the sheet back.  A
row is refused if the dish, its menu lines or an earlier decision or answer
changed after the sheet was written.  To change a decision or an answer, write a
new sheet: ``offerings --status approved`` or ``questions --status answered``.

Approving does not publish.  ``publish`` needs OFFERING_PUBLISHABLE_SOURCES.
``paused`` lists the dishes that two people did not enjoy at one restaurant.
They are not suggested to anyone until ``resume`` says that the owner looked at
them; only answers after that can pause them again.  To withdraw one, reject it.

Everything that changes the database only reports unless given ``--apply``.

The sheets hold menu content from outside sources: never commit one.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import sys
import uuid
from collections.abc import Awaitable, Callable, Iterable, Iterator
from datetime import timedelta
from pathlib import Path
from typing import Final, get_args

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.errors import NoshError
from app.meals.answers import list_paused, resume_offerings
from app.offerings.models import Status
from app.offerings.service import (
    DecisionReport,
    ReviewOffering,
    ReviewQuestion,
    Verdict,
    answer_questions,
    decide_offerings,
    list_offerings,
    list_questions,
    publish_offerings,
    unpublish_offerings,
)
from jobs.load_menus.loader import error_text, run_in_transaction

_NO_DISH: Final = "none"
_ANSWERED: Final[dict[str, bool | None]] = {"open": False, "answered": True, "all": None}
_VERDICTS: Final[tuple[Verdict, ...]] = get_args(Verdict)


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Review and publish dish offerings.")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, text in [
        ("offerings", "write the offerings to review to a new CSV file"),
        ("questions", "write the questions to answer to a new CSV file"),
    ]:
        command = commands.add_parser(name, help=text)
        command.add_argument("sheet", type=Path)
        command.add_argument("--store", metavar="AREA/SLUG")
        if name == "offerings":
            command.add_argument(
                "--status", choices=[*Status, "all"], default=Status.PENDING, help="default pending"
            )
        else:
            command.add_argument(
                "--status", choices=[*_ANSWERED], default="open", help="default open"
            )
    for name, text in [
        ("decide", "record the decisions in a sheet of offerings"),
        ("answer", "record the answers in a sheet of questions"),
    ]:
        command = commands.add_parser(name, help=text)
        command.add_argument("sheet", type=Path)
        command.add_argument("--apply", action="store_true")
    for name in ("publish", "unpublish"):
        command = commands.add_parser(name, help=f"{name} approved offerings")
        scope = command.add_mutually_exclusive_group(required=True)
        scope.add_argument("--store", metavar="AREA/SLUG")
        scope.add_argument("--all", action="store_true")
        command.add_argument("--apply", action="store_true")
    commands.add_parser("paused", help="list the dishes two people did not enjoy")
    command = commands.add_parser("resume", help="let paused offerings be suggested again")
    command.add_argument("offering", type=uuid.UUID, nargs="+")
    command.add_argument("--apply", action="store_true")
    return parser.parse_args()


def _cell(value: object) -> str:
    """Keep a spreadsheet from running text from a menu as a formula."""
    text = str(value)
    return f"'{text}" if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


def _write_sheet(path: Path, header: list[str], rows: list[list[object]]) -> None:
    # "x": a sheet that may hold decisions is never overwritten.
    with path.open("x", newline="", encoding="utf-8-sig") as file:
        writer = csv.writer(file)
        writer.writerow(header)
        writer.writerows([_cell(value) for value in row] for row in rows)


def _lines_cell(lines: Iterable[tuple[str, str | None]]) -> str:
    texts = (f"{name}: {description}" if description else name for name, description in lines)
    return " | ".join(dict.fromkeys(texts))


def _offering_row(offering: ReviewOffering) -> list[object]:
    lines = offering.lines
    return [
        offering.id,
        offering.seen,
        offering.store,
        offering.restaurant,
        offering.dish_id,
        offering.dish,
        offering.home_country,
        "published" if offering.published else offering.status,
        ", ".join(sorted({line.method for line in lines})),
        ", ".join(sorted({line.protein for line in lines if line.protein})),
        _lines_cell((line.name, line.description) for line in lines),
        ", ".join(sorted({line.pull_match for line in lines if line.pull_match})),
        "",
    ]


def _question_row(question: ReviewQuestion) -> list[object]:
    dishes = "; ".join(f"{dish} {name}" for dish, name in question.candidates)
    current = ""
    if question.answered:
        current = _NO_DISH if question.answer is None else "{} {}".format(*question.answer)
    return [
        question.id,
        question.seen,
        question.store,
        question.restaurant,
        question.kind,
        _lines_cell(question.lines),
        dishes,
        current,
        "",
    ]


_OFFERING_HEADER: Final = [
    *("id", "seen", "store", "restaurant", "dish_id", "dish", "home_country", "status"),
    *("mapped_by", "protein", "menu_lines", "pull_match", "decision"),
]
_QUESTION_HEADER: Final = [
    *("id", "seen", "store", "restaurant", "kind", "menu_lines", "dishes"),
    *("current_answer", "answer"),
]


def _bad_sheet(path: Path, message: str) -> NoshError:
    return NoshError(code="review_sheet_invalid", message=f"{path}: {message}", status_code=422)


def _filled_rows(path: Path, *columns: str) -> Iterator[tuple[int, uuid.UUID, dict[str, str]]]:
    """Yield the rows whose last named column is filled in."""
    try:
        with path.open(newline="", encoding="utf-8-sig") as file:
            reader = csv.DictReader(file)
            missing = {"id", *columns} - set(reader.fieldnames or ())
            if missing:
                raise _bad_sheet(path, f"no column {', '.join(sorted(missing))}")
            for number, row in enumerate(reader, start=1):
                values = {column: (row[column] or "").strip() for column in ("id", *columns)}
                if values[columns[-1]]:
                    try:
                        yield number, uuid.UUID(values["id"]), values
                    except ValueError as exc:
                        raise _bad_sheet(path, f"row {number} has no valid id") from exc
    except (UnicodeDecodeError, csv.Error) as exc:
        raise _bad_sheet(path, "not a readable UTF-8 CSV file") from exc


def _read_decisions(path: Path) -> list[tuple[uuid.UUID, str, Verdict]]:
    decisions: list[tuple[uuid.UUID, str, Verdict]] = []
    for number, id_, row in _filled_rows(path, "seen", "decision"):
        verdict = next((v for v in _VERDICTS if v == row["decision"].lower()), None)
        if verdict is None:
            raise _bad_sheet(path, f"row {number}: a decision is approve or reject")
        decisions.append((id_, row["seen"], verdict))
    return decisions


def _read_answers(path: Path) -> list[tuple[uuid.UUID, str, int | None]]:
    answers: list[tuple[uuid.UUID, str, int | None]] = []
    for number, id_, row in _filled_rows(path, "seen", "answer"):
        text = row["answer"].lower()
        if text != _NO_DISH and not (text.isascii() and text.isdigit()):
            raise _bad_sheet(path, f"row {number}: an answer is a dish number or {_NO_DISH}")
        answers.append((id_, row["seen"], None if text == _NO_DISH else int(text)))
    return answers


def _print_decisions(report: DecisionReport) -> None:
    print(f"Recorded: {len(report.changed)}")
    print(f"Already recorded: {len(report.unchanged)}")
    for title, ids in [
        ("Skipped, no longer there", report.unknown),
        ("Skipped, changed after the sheet was written (write a new sheet)", report.stale),
    ]:
        print(f"{title}: {len(ids)}")
        for id_ in ids:
            print(f"  {id_}")


async def _run(arguments: argparse.Namespace) -> None:
    command, apply = arguments.command, getattr(arguments, "apply", False)

    if command == "offerings":
        status = None if arguments.status == "all" else Status(arguments.status)
        offerings = await run_in_transaction(
            lambda db: list_offerings(db, status=status, store=arguments.store), apply=False
        )
        _write_sheet(arguments.sheet, _OFFERING_HEADER, [_offering_row(o) for o in offerings])
        print(f"{len(offerings)} offerings written to {arguments.sheet}")
        return
    if command == "questions":
        questions = await run_in_transaction(
            lambda db: list_questions(
                db, answered=_ANSWERED[arguments.status], store=arguments.store
            ),
            apply=False,
        )
        _write_sheet(arguments.sheet, _QUESTION_HEADER, [_question_row(q) for q in questions])
        print(f"{len(questions)} questions written to {arguments.sheet}")
        return

    if command == "paused":
        paused = await run_in_transaction(list_paused, apply=False)
        for offering in paused:
            print(
                f"{offering.id}  {offering.restaurant}: {offering.dish} "
                f"({offering.people} people did not enjoy it)"
            )
        print(f"Paused: {len(paused)}")
        return

    if command in ("decide", "answer"):
        work: Callable[[AsyncSession], Awaitable[DecisionReport]]
        if command == "decide":
            decisions = _read_decisions(arguments.sheet)

            def work(db: AsyncSession) -> Awaitable[DecisionReport]:
                return decide_offerings(db, decisions)
        else:
            answers = _read_answers(arguments.sheet)

            def work(db: AsyncSession) -> Awaitable[DecisionReport]:
                return answer_questions(db, answers)

        _print_decisions(await run_in_transaction(work, apply=apply))
        if command == "answer":
            print("Next: jobs.map_menus.mapper, which uses the answers.")
    elif command == "publish":
        settings = get_settings()
        report = await run_in_transaction(
            lambda db: publish_offerings(
                db,
                sources=settings.publishable_sources,
                expiry_grace=timedelta(days=settings.offering_expiry_grace_days),
                store=arguments.store,
            ),
            apply=apply,
        )
        print(f"Published: {report.published}")
        print(f"Already published: {report.already_published}")
        print(
            "Approved, but no reviewed line is unexpired and from an allowed source: "
            f"{report.without_usable_line}"
        )
    elif command == "resume":
        resumed = await run_in_transaction(
            lambda db: resume_offerings(db, arguments.offering), apply=apply
        )
        print(f"Resumed: {len(resumed)}")
        for id_ in sorted(set(arguments.offering) - set(resumed)):
            print(f"  not paused, left as it is: {id_}")
    else:
        withdrawn = await run_in_transaction(
            lambda db: unpublish_offerings(db, store=arguments.store), apply=apply
        )
        print(f"Withdrawn: {withdrawn}")
    print("Written." if apply else "Dry run: nothing was written. Add --apply to write.")


async def main() -> None:
    """Run the command given on the command line."""
    try:
        await _run(_arguments())
    except (NoshError, OSError, SQLAlchemyError) as exc:
        sys.exit(f"Nothing was changed. {error_text(exc)}")


if __name__ == "__main__":
    asyncio.run(main())
