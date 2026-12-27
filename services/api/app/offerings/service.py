"""Mapping stored menus to offerings, reviewing them and publishing them (D034).

Nothing is approved or published by the mapping itself.  The caller owns the
transaction and commits once.  With ``apply=False`` nothing is left written.
"""

from __future__ import annotations

import hashlib
import uuid
from collections import Counter, defaultdict
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Final, Literal, NamedTuple, TypeVar

from sqlalchemy import (
    ColumnElement,
    Select,
    and_,
    any_,
    case,
    delete,
    exists,
    func,
    insert,
    or_,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import Dish, DishAlias, DishIngredient
from app.catalog.service import lock_catalog
from app.core.errors import NoshError
from app.menus.models import MenuItem
from app.menus.service import PULLED_AS, lock_menus
from app.offerings.mapping import (
    Catalog,
    CatalogDish,
    Mapping,
    Method,
    Outcome,
    line_key,
)
from app.offerings.models import DishOffering, MenuQuestion, OfferingEvidence, Status
from app.places.models import Cuisine, Place, PlaceCuisine, PlaceSource

T = TypeVar("T")

# PostgreSQL takes 32,767 values in one statement.
_CHUNK: Final = 10_000


def _chunks(values: Collection[T]) -> Iterable[list[T]]:
    listed = list(values)
    return (listed[at : at + _CHUNK] for at in range(0, len(listed), _CHUNK))


# ---------------------------------------------------------------------------
# Mapping
# ---------------------------------------------------------------------------


@dataclass
class MapReport:
    lines: int = 0
    # Lines past their expiry.  They are mapped, but never published.
    expired_lines: int = 0
    places: int = 0
    places_with_cuisine: int = 0
    mapped: Counter[str] = field(default_factory=Counter)
    lines_asked: int = 0
    lines_answered_none: int = 0
    # The answer is a dish named after another protein than the line's.
    lines_answer_unfit: int = 0
    # Kept for reference (D054).  Nothing is added to the catalog.
    not_in_catalog: Counter[str] = field(default_factory=Counter)
    offerings: int = 0
    offerings_added: int = 0
    offerings_removed: int = 0
    # Reviewed offerings that no longer have a line the reviewer saw.
    back_to_pending: int = 0
    # Now waiting for a new review, or joined with the offering already there.
    moved_to_merged_dish: int = 0
    evidence_written: int = 0
    evidence_removed: int = 0
    open_questions: int = 0
    questions_added: int = 0
    questions_removed: int = 0


class _Evidence(NamedTuple):
    place_id: uuid.UUID
    dish_id: int
    method: str
    line_key: str
    protein: str | None


async def load_catalog(db: AsyncSession) -> Catalog:
    """Read every dish a menu line can be mapped to."""
    aliases: dict[int, list[str]] = defaultdict(list)
    for dish_id, alias in await db.execute(select(DishAlias.dish_id, DishAlias.alias)):
        aliases[dish_id].append(alias)
    ingredients: dict[int, list[str]] = defaultdict(list)
    for dish_id, name in await db.execute(select(DishIngredient.dish_id, DishIngredient.name)):
        ingredients[dish_id].append(name)
    dishes = await db.execute(
        select(Dish.id, Dish.name, Dish.cuisine_tags, Dish.proteins).where(
            Dish.merged_into_id.is_(None), Dish.orderable
        )
    )
    return Catalog(
        CatalogDish(
            dish_id,
            name,
            tuple(aliases[dish_id]),
            tuple(tags),
            tuple(ingredients[dish_id]),
            tuple(proteins),
        )
        for dish_id, name, tags, proteins in dishes
    )


async def _load_cuisines(db: AsyncSession) -> dict[uuid.UUID, list[str]]:
    cuisines: dict[uuid.UUID, list[str]] = defaultdict(list)
    for place_id, name in await db.execute(
        select(PlaceCuisine.place_id, Cuisine.display_name).join(
            Cuisine, Cuisine.id == PlaceCuisine.cuisine_id
        )
    ):
        cuisines[place_id].append(name)
    return cuisines


async def map_menus(db: AsyncSession, *, apply: bool) -> MapReport:
    """Bring offerings, evidence and questions in line with the stored menus.

    Running it again changes nothing.  Reviews stay as long as one of the lines
    the reviewer saw is still there and still means the same dish.  An offering
    whose dish was merged into another waits for a new review.
    """
    await lock_menus(db)
    # A merge that commits halfway through would make a reviewed offering look
    # unsupported.  Whoever needs both locks takes them in this order.
    await lock_catalog(db)
    async with db.begin_nested() as changes:
        report = await _map(db)
        if not apply:
            await changes.rollback()
    return report


async def _map(db: AsyncSession) -> MapReport:
    report = MapReport()
    redirects: dict[int, int] = {
        old: into
        for old, into in await db.execute(
            select(Dish.id, Dish.merged_into_id).where(Dish.merged_into_id.is_not(None))
        )
        if into is not None
    }
    joined = await _follow_merges(db, redirects, report)
    catalog = await load_catalog(db)
    cuisines = await _load_cuisines(db)
    questions = {
        (question.place_id, question.kind): question
        for question in await db.scalars(select(MenuQuestion))
    }

    evidence: dict[uuid.UUID, _Evidence] = {}
    lines: dict[tuple[uuid.UUID, int], set[str]] = defaultdict(set)
    asked: dict[tuple[uuid.UUID, str], tuple[int, ...]] = {}
    places: set[uuid.UUID] = set()
    now = await db.scalar(select(func.now()))
    assert now is not None
    items = await db.execute(
        select(
            MenuItem.id,
            PlaceSource.place_id,
            MenuItem.name,
            MenuItem.description,
            MenuItem.expires_at,
        ).join(PlaceSource, PlaceSource.id == MenuItem.place_source_id)
    )
    for item_id, place_id, name, description, expires_at in items:
        report.lines += 1
        report.expired_lines += expires_at is not None and expires_at <= now
        places.add(place_id)
        found = catalog.map_line(name, description, cuisines.get(place_id, ()))
        if found.outcome is Outcome.ASK_OWNER:
            assert found.kind is not None
            question = questions.get((place_id, found.kind))
            if question is None or question.answered_at is None:
                asked[place_id, found.kind] = found.candidates
                report.lines_asked += 1
                continue
            if question.dish_id is None:
                report.lines_answered_none += 1
                continue
            # One answer covers "Balti" and "Shrimp Balti", but if it is "Chicken
            # balti" the second is still not that dish.
            if catalog.contradicts(question.dish_id, found.protein):
                report.lines_answer_unfit += 1
                continue
            found = Mapping(Outcome.MAPPED, question.dish_id, Method.OWNER, found.protein)
        if found.dish_id is None or found.method is None:
            report.not_in_catalog[name.casefold()] += 1
            continue
        report.mapped[found.method] += 1
        key = line_key(name, description)
        evidence[item_id] = _Evidence(place_id, found.dish_id, found.method, key, found.protein)
        lines[place_id, found.dish_id].add(key)
    report.places = len(places)
    report.places_with_cuisine = len(places & cuisines.keys())

    offering_ids = await _sync_offerings(db, lines, joined, report)
    await _sync_evidence(db, evidence, offering_ids, report)
    await _sync_questions(db, asked, questions, report)
    return report


async def _follow_merges(
    db: AsyncSession, redirects: dict[int, int], report: MapReport
) -> set[tuple[uuid.UUID, int]]:
    """Move offerings and answers from a merged dish to the dish it became.

    The review was of the old dish, so a moved offering waits for a new one and is
    not published (D057).  If the branch already offers the dish it became, that
    offering and its own review stay, and the moved lines join it.  That review does
    not cover them: they publish nothing until the offering is reviewed again.

    Returns the place and dish of each offering that lines joined.
    """
    joined: set[tuple[uuid.UUID, int]] = set()
    if not redirects:
        return joined
    old = (
        await db.scalars(
            select(DishOffering)
            .join(Dish, Dish.id == DishOffering.dish_id)
            .where(Dish.merged_into_id.is_not(None))
            .order_by(DishOffering.dish_id)
        )
    ).all()
    taken = {
        (place_id, dish_id)
        for place_id, dish_id in await db.execute(
            select(DishOffering.place_id, DishOffering.dish_id)
        )
    }
    for offering in old:
        target = offering.place_id, redirects[offering.dish_id]
        if target in taken:
            joined.add(target)
            await db.execute(delete(DishOffering).where(DishOffering.id == offering.id))
        else:
            taken.add(target)
            await db.execute(
                update(DishOffering)
                .where(DishOffering.id == offering.id)
                .values(
                    dish_id=target[1],
                    status=Status.PENDING,
                    reviewed_at=None,
                    reviewed_lines=None,
                    published_at=None,
                )
            )
        report.moved_to_merged_dish += 1
    for question in await db.scalars(
        select(MenuQuestion)
        .join(Dish, Dish.id == MenuQuestion.dish_id)
        .where(Dish.merged_into_id.is_not(None))
    ):
        assert question.dish_id is not None
        question.dish_id = redirects[question.dish_id]
    await db.flush()
    return joined


async def _sync_offerings(
    db: AsyncSession,
    lines: dict[tuple[uuid.UUID, int], set[str]],
    joined: set[tuple[uuid.UUID, int]],
    report: MapReport,
) -> dict[tuple[uuid.UUID, int], uuid.UUID]:
    ids: dict[tuple[uuid.UUID, int], uuid.UUID] = {}
    unsupported: list[uuid.UUID] = []
    unseen: list[uuid.UUID] = []
    for row in await db.execute(
        select(
            DishOffering.id,
            DishOffering.place_id,
            DishOffering.dish_id,
            DishOffering.status,
            DishOffering.reviewed_lines,
        )
    ):
        key = row.place_id, row.dish_id
        if key in lines:
            ids[key] = row.id
            # A "no" to lines that are gone must not answer for lines a merge added.
            lapses = row.status == Status.APPROVED or (
                row.status == Status.REJECTED and key in joined
            )
            if lapses and lines[key].isdisjoint(row.reviewed_lines):
                unseen.append(row.id)
        elif row.status != Status.REJECTED:  # A "no" outlives its lines.
            unsupported.append(row.id)
    for chunk in _chunks(unsupported):
        await db.execute(delete(DishOffering).where(DishOffering.id.in_(chunk)))
    for chunk in _chunks(unseen):
        await db.execute(
            update(DishOffering)
            .where(DishOffering.id.in_(chunk))
            .values(status=Status.PENDING, reviewed_at=None, reviewed_lines=None, published_at=None)
        )
    new = {key: uuid.uuid4() for key in lines if key not in ids}
    if new:
        await db.execute(
            insert(DishOffering),
            [
                {"id": offering_id, "place_id": place_id, "dish_id": dish_id}
                for (place_id, dish_id), offering_id in new.items()
            ],
        )
    report.offerings = len(lines)
    report.offerings_added = len(new)
    report.offerings_removed = len(unsupported)
    report.back_to_pending = len(unseen)
    return ids | new


async def _sync_evidence(
    db: AsyncSession,
    evidence: dict[uuid.UUID, _Evidence],
    offering_ids: dict[tuple[uuid.UUID, int], uuid.UUID],
    report: MapReport,
) -> None:
    columns = ("offering_id", "method", "line_key", "protein")
    wanted = {
        item_id: (offering_ids[row.place_id, row.dish_id], row.method, row.line_key, row.protein)
        for item_id, row in evidence.items()
    }
    stored = {
        item_id: tuple(row)
        for item_id, *row in await db.execute(
            select(OfferingEvidence.menu_item_id, *(getattr(OfferingEvidence, c) for c in columns))
        )
    }
    gone = [item_id for item_id, row in stored.items() if wanted.get(item_id) != row]
    for chunk in _chunks(gone):
        await db.execute(delete(OfferingEvidence).where(OfferingEvidence.menu_item_id.in_(chunk)))
    new = [
        {"menu_item_id": item_id, **dict(zip(columns, row, strict=True))}
        for item_id, row in wanted.items()
        if stored.get(item_id) != row
    ]
    if new:
        await db.execute(insert(OfferingEvidence), new)
    report.evidence_removed, report.evidence_written = len(gone), len(new)


async def _sync_questions(
    db: AsyncSession,
    asked: dict[tuple[uuid.UUID, str], tuple[int, ...]],
    questions: dict[tuple[uuid.UUID, str], MenuQuestion],
    report: MapReport,
) -> None:
    unneeded = []
    for key, question in questions.items():
        if question.answered_at is not None:
            continue
        if key not in asked:
            unneeded.append(question.id)
        elif question.candidate_dish_ids != list(asked[key]):
            question.candidate_dish_ids = list(asked[key])
    await db.flush()
    for chunk in _chunks(unneeded):
        await db.execute(delete(MenuQuestion).where(MenuQuestion.id.in_(chunk)))
    new = [
        {"place_id": place_id, "kind": kind, "candidate_dish_ids": list(candidates)}
        for (place_id, kind), candidates in asked.items()
        if (place_id, kind) not in questions
    ]
    if new:
        await db.execute(insert(MenuQuestion), new)
    report.open_questions = len(asked)
    report.questions_added, report.questions_removed = len(new), len(unneeded)


# ---------------------------------------------------------------------------
# Review
# ---------------------------------------------------------------------------

Verdict = Literal["approve", "reject"]
_STATUS: Final[dict[str, Status]] = {"approve": Status.APPROVED, "reject": Status.REJECTED}


@dataclass(frozen=True)
class MenuLine:
    name: str
    description: str | None
    method: str
    protein: str | None
    source: str
    # What the pull's own matching script said.  Shown to the reviewer only.
    pull_match: str | None


@dataclass(frozen=True)
class ReviewOffering:
    id: uuid.UUID
    store: str
    restaurant: str
    dish_id: int
    dish: str
    home_country: str
    status: str
    published: bool
    lines: tuple[MenuLine, ...]
    # Identifies the dish, menu lines and review shown.  A decision on anything
    # else is refused.
    seen: str


@dataclass(frozen=True)
class ReviewQuestion:
    id: uuid.UUID
    store: str
    restaurant: str
    kind: str
    candidates: tuple[tuple[int, str], ...]
    # The name and description of each menu line the answer is about.
    lines: tuple[tuple[str, str | None], ...]
    answered: bool
    # None in an answered question means that no dish fits.
    answer: tuple[int, str] | None
    # Identifies the answer shown.  Another answer since then is not overwritten.
    seen: str


@dataclass
class DecisionReport:
    changed: list[uuid.UUID] = field(default_factory=list)
    unchanged: list[uuid.UUID] = field(default_factory=list)
    # Removed since, or never there.
    unknown: list[uuid.UUID] = field(default_factory=list)
    # Its dish, menu lines, review or answer changed after it was listed.
    stale: list[uuid.UUID] = field(default_factory=list)


def _store_name() -> ColumnElement[str]:
    return func.coalesce(Place.metadata_[PULLED_AS].astext, "")


async def _check_store(db: AsyncSession, store: str) -> None:
    if not await db.scalar(select(exists().where(_store_name() == store))):
        raise NoshError(
            code="offering_store_not_stored",
            message=f"no restaurant is stored as {store!r}",
            status_code=404,
        )


def _seen(*parts: object) -> str:
    """Identify what a sheet showed.

    The prefix keeps a spreadsheet from reading a value such as 12345678901234e5
    as a number and writing it back changed.
    """
    return "s-" + hashlib.sha256("\0".join(map(str, parts)).encode()).hexdigest()[:16]


def _offering_seen(offering: DishOffering, lines: Iterable[str]) -> str:
    # The dish, because a merge changes it in place.  The time of the review,
    # because a newer decision may have the same status as the one shown.
    return _seen(
        offering.dish_id, offering.status, _time(offering.reviewed_at), *sorted(set(lines))
    )


def _question_seen(question: MenuQuestion) -> str:
    return _seen(question.dish_id, _time(question.answered_at))


def _time(at: datetime | None) -> float | None:
    return None if at is None else at.timestamp()


async def list_offerings(
    db: AsyncSession, *, status: Status | None = Status.PENDING, store: str | None = None
) -> list[ReviewOffering]:
    """List offerings with the menu lines behind them.  Those without a line are left out."""
    query = (
        select(DishOffering, Place.canonical_name, _store_name(), Dish.name, Dish.home_country)
        .join(Place, Place.id == DishOffering.place_id)
        .join(Dish, Dish.id == DishOffering.dish_id)
        .order_by(_store_name(), Place.canonical_name, Dish.name, DishOffering.id)
    )
    if status is not None:
        query = query.where(DishOffering.status == status)
    if store is not None:
        await _check_store(db, store)
        query = query.where(_store_name() == store)
    lines: dict[uuid.UUID, list[MenuLine]] = defaultdict(list)
    pulled = Dish.__table__.alias("pulled")
    for row in await db.execute(
        select(
            OfferingEvidence.offering_id,
            pulled.c.name.label("pulled_dish"),
            MenuItem.match_tier,
            MenuItem.name,
            MenuItem.description,
            OfferingEvidence.method,
            OfferingEvidence.protein,
            MenuItem.source,
        )
        .join(MenuItem, MenuItem.id == OfferingEvidence.menu_item_id)
        .outerjoin(pulled, pulled.c.id == MenuItem.dish_id)
        .order_by(MenuItem.name, MenuItem.id)
    ):
        pull_match = f"{row.pulled_dish} ({row.match_tier})" if row.pulled_dish else None
        lines[row.offering_id].append(
            MenuLine(row.name, row.description, row.method, row.protein, row.source, pull_match)
        )
    return [
        ReviewOffering(
            id=offering.id,
            store=store_name,
            restaurant=restaurant,
            dish_id=offering.dish_id,
            dish=dish,
            home_country=country,
            status=offering.status,
            published=offering.published_at is not None,
            lines=tuple(lines[offering.id]),
            seen=_offering_seen(
                offering, (line_key(line.name, line.description) for line in lines[offering.id])
            ),
        )
        for offering, restaurant, store_name, dish, country in await db.execute(query)
        if lines[offering.id]
    ]


def _once(ids: Sequence[uuid.UUID]) -> None:
    repeated = [str(id_) for id_, count in Counter(ids).items() if count > 1]
    if repeated:
        raise NoshError(
            code="review_decision_repeated",
            message=f"More than one decision for {', '.join(repeated[:5])}",
            status_code=422,
        )


async def decide_offerings(
    db: AsyncSession, decisions: Sequence[tuple[uuid.UUID, str, Verdict]]
) -> DecisionReport:
    """Record the owner's decisions, each as (offering, ``seen``, verdict).

    Approving does not publish.  Rejecting withdraws a published offering.
    Repeating the decision in force changes nothing.  One that would change it is
    refused unless ``seen`` is of the current dish, menu lines and review.
    """
    _once([offering_id for offering_id, _, _ in decisions])
    await lock_menus(db)
    report = DecisionReport()
    verdicts = {offering_id: (seen, verdict) for offering_id, seen, verdict in decisions}
    offerings: dict[uuid.UUID, DishOffering] = {}
    lines: dict[uuid.UUID, set[str]] = defaultdict(set)
    for chunk in _chunks(verdicts):
        for offering in await db.scalars(
            select(DishOffering)
            .where(DishOffering.id.in_(chunk))
            .execution_options(populate_existing=True)
        ):
            offerings[offering.id] = offering
        for offering_id, key in await db.execute(
            select(OfferingEvidence.offering_id, OfferingEvidence.line_key).where(
                OfferingEvidence.offering_id.in_(chunk)
            )
        ):
            lines[offering_id].add(key)
    now = await db.scalar(select(func.now()))
    for offering_id, (seen, verdict) in verdicts.items():
        found = offerings.get(offering_id)
        if found is None:
            report.unknown.append(offering_id)
        elif not lines[offering_id]:
            report.stale.append(offering_id)
        elif (
            found.status == _STATUS[verdict]
            and set(found.reviewed_lines or ()) == (lines[offering_id])
        ):
            report.unchanged.append(offering_id)
        elif _offering_seen(found, lines[offering_id]) != seen:
            report.stale.append(offering_id)
        else:
            found.status = _STATUS[verdict]
            found.reviewed_at = now
            found.reviewed_lines = sorted(lines[offering_id])
            if verdict == "reject":
                found.published_at = None
            report.changed.append(offering_id)
    await db.flush()
    return report


async def _question_lines(
    db: AsyncSession, places: Collection[uuid.UUID]
) -> dict[tuple[uuid.UUID, str], tuple[tuple[str, str | None], ...]]:
    """Return the lines behind each question.  They are not stored, so map them again."""
    if not places:
        return {}
    catalog, cuisines = await load_catalog(db), await _load_cuisines(db)
    lines: dict[tuple[uuid.UUID, str], dict[tuple[str, str | None], None]] = defaultdict(dict)
    for chunk in _chunks(places):
        for place_id, name, description in await db.execute(
            select(PlaceSource.place_id, MenuItem.name, MenuItem.description)
            .join(PlaceSource, PlaceSource.id == MenuItem.place_source_id)
            .where(PlaceSource.place_id.in_(chunk))
            .order_by(MenuItem.name, MenuItem.id)
        ):
            found = catalog.map_line(name, description, cuisines.get(place_id, ()))
            if found.kind is not None:
                lines[place_id, found.kind][name, description] = None
    return {key: tuple(found) for key, found in lines.items()}


async def list_questions(
    db: AsyncSession, *, answered: bool | None = False, store: str | None = None
) -> list[ReviewQuestion]:
    """List the open questions, with the dishes each could mean.

    ``answered=True`` lists the answered ones, to correct them; None lists all.
    """
    query = (
        select(MenuQuestion, Place.canonical_name, _store_name())
        .join(Place, Place.id == MenuQuestion.place_id)
        .order_by(_store_name(), Place.canonical_name, MenuQuestion.kind)
    )
    if answered is not None:
        query = query.where(MenuQuestion.answered_at.is_not(None) == answered)
    if store is not None:
        await _check_store(db, store)
        query = query.where(_store_name() == store)
    names = {dish_id: name for dish_id, name in await db.execute(select(Dish.id, Dish.name))}
    rows = (await db.execute(query)).all()
    lines = await _question_lines(db, {question.place_id for question, _, _ in rows})
    return [
        ReviewQuestion(
            id=question.id,
            store=store_name,
            restaurant=restaurant,
            kind=question.kind,
            candidates=tuple((dish, names[dish]) for dish in question.candidate_dish_ids),
            lines=lines.get((question.place_id, question.kind), ()),
            answered=question.answered_at is not None,
            answer=None
            if question.dish_id is None
            else (question.dish_id, names[question.dish_id]),
            seen=_question_seen(question),
        )
        for question, restaurant, store_name in rows
    ]


async def answer_questions(
    db: AsyncSession, answers: Sequence[tuple[uuid.UUID, str, int | None]]
) -> DecisionReport:
    """Record what each kind of dish means, each as (question, ``seen``, dish).

    A dish of None means that none fits.  An answer given since ``seen`` was listed
    is not overwritten.  The answers take effect when the menus are next mapped.
    The offerings that follow from them still wait for review.
    """
    _once([question_id for question_id, _, _ in answers])
    await lock_menus(db)
    dishes = {
        dish_id: (merged_into or dish_id, orderable)
        for dish_id, merged_into, orderable in await db.execute(
            select(Dish.id, Dish.merged_into_id, Dish.orderable)
        )
    }
    bad = sorted({d for _, _, d in answers if d is not None and not dishes.get(d, (0, False))[1]})
    if bad:
        raise NoshError(
            code="review_dish_unusable",
            message=f"Not in the catalog, or not orderable: {', '.join(map(str, bad[:20]))}",
            status_code=422,
        )
    report = DecisionReport()
    wanted = {id_: (seen, None if dish is None else dishes[dish][0]) for id_, seen, dish in answers}
    found: dict[uuid.UUID, MenuQuestion] = {}
    for chunk in _chunks(wanted):
        for question in await db.scalars(
            select(MenuQuestion)
            .where(MenuQuestion.id.in_(chunk))
            .execution_options(populate_existing=True)
        ):
            found[question.id] = question
    now = await db.scalar(select(func.now()))
    for question_id, (seen, dish_id) in wanted.items():
        if question_id not in found:
            report.unknown.append(question_id)
            continue
        question = found[question_id]
        if question.answered_at is not None and question.dish_id == dish_id:
            report.unchanged.append(question_id)
            continue
        if _question_seen(question) != seen:
            report.stale.append(question_id)
            continue
        question.dish_id, question.answered_at = dish_id, now
        report.changed.append(question_id)
    await db.flush()
    return report


# ---------------------------------------------------------------------------
# Publishing
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class PublishReport:
    published: int
    already_published: int
    # Approved, but no reviewed line is unexpired and from an allowed source.
    without_usable_line: int


def _usable_line(sources: Collection[str], expiry_grace: timedelta) -> ColumnElement[bool]:
    return and_(
        MenuItem.source.in_(sources),
        # No expiry means no time limit (D076).
        or_(MenuItem.expires_at.is_(None), MenuItem.expires_at + expiry_grace > func.now()),
        OfferingEvidence.line_key == any_(DishOffering.reviewed_lines),
    )


def published_offerings(
    *, sources: Collection[str], expiry_grace: timedelta
) -> Select[*tuple[Any, ...]]:
    """Select the published offering index: the only offerings ranking may read (D034).

    Each row has ``offering_id``, ``place_id``, ``dish_id``, ``published_at``, and
    the ``sources``, ``retrieved_at`` and ``expires_at`` of its usable menu lines.
    ``expires_at`` is None if one of those lines has no time limit (D076).
    ``sources`` and ``expiry_grace`` come from the settings (D057).  Whether the
    place is open now is a separate input that this does not know.
    """
    return (
        select(
            DishOffering.id.label("offering_id"),
            DishOffering.place_id,
            DishOffering.dish_id,
            DishOffering.published_at,
            func.array_agg(MenuItem.source.distinct()).label("sources"),
            func.max(MenuItem.retrieved_at).label("retrieved_at"),
            case(
                (func.bool_or(MenuItem.expires_at.is_(None)), None),
                else_=func.max(MenuItem.expires_at),
            ).label("expires_at"),
        )
        .join(Dish, Dish.id == DishOffering.dish_id)
        .join(OfferingEvidence, OfferingEvidence.offering_id == DishOffering.id)
        .join(MenuItem, MenuItem.id == OfferingEvidence.menu_item_id)
        .where(
            DishOffering.published_at.is_not(None),
            DishOffering.status == Status.APPROVED,
            # Until the menus are mapped again after a merge.
            Dish.merged_into_id.is_(None),
            Dish.orderable,
            _usable_line(sources, expiry_grace),
        )
        .group_by(DishOffering.id)
    )


def published_lines(
    *, sources: Collection[str], expiry_grace: timedelta
) -> Select[*tuple[Any, ...]]:
    """Select the menu lines behind the published index: what a card may show.

    Each row has ``offering_id``, ``name``, ``description`` and ``price_cents``.
    This is provider content: read it live and never copy it (D034).
    """
    return (
        select(
            OfferingEvidence.offering_id, MenuItem.name, MenuItem.description, MenuItem.price_cents
        )
        .join(MenuItem, MenuItem.id == OfferingEvidence.menu_item_id)
        .join(DishOffering, DishOffering.id == OfferingEvidence.offering_id)
        .where(DishOffering.published_at.is_not(None), _usable_line(sources, expiry_grace))
    )


async def publish_offerings(
    db: AsyncSession, *, sources: Collection[str], expiry_grace: timedelta, store: str | None
) -> PublishReport:
    """Publish the approved offerings of one store, or of all (``store=None``)."""
    if not sources:
        raise NoshError(
            code="offering_no_publishable_source",
            message="No source may be published. Set OFFERING_PUBLISHABLE_SOURCES (D057).",
            status_code=409,
        )
    await lock_menus(db)
    scope: list[ColumnElement[bool]] = [DishOffering.status == Status.APPROVED]
    if store is not None:
        await _check_store(db, store)
        scope.append(DishOffering.place_id.in_(select(Place.id).where(_store_name() == store)))
    usable = exists(
        select(OfferingEvidence.menu_item_id)
        .join(MenuItem, MenuItem.id == OfferingEvidence.menu_item_id)
        .where(OfferingEvidence.offering_id == DishOffering.id, _usable_line(sources, expiry_grace))
    )

    async def count(*conditions: ColumnElement[bool]) -> int:
        query = select(func.count()).select_from(DishOffering).where(*scope, *conditions)
        return await db.scalar(query) or 0

    report = PublishReport(
        published=await count(usable, DishOffering.published_at.is_(None)),
        already_published=await count(usable, DishOffering.published_at.is_not(None)),
        without_usable_line=await count(~usable),
    )
    await db.execute(
        update(DishOffering)
        .where(*scope, usable, DishOffering.published_at.is_(None))
        .values(published_at=func.now())
        .execution_options(synchronize_session=False)
    )
    return report


async def unpublish_offerings(db: AsyncSession, *, store: str | None) -> int:
    """Withdraw the published offerings of one store, or of all.  Reviews stay."""
    await lock_menus(db)
    scope = [DishOffering.published_at.is_not(None)]
    if store is not None:
        await _check_store(db, store)
        scope.append(DishOffering.place_id.in_(select(Place.id).where(_store_name() == store)))
    withdrawn = await db.scalars(
        update(DishOffering)
        .where(*scope)
        .values(published_at=None)
        .returning(DishOffering.id)
        .execution_options(synchronize_session=False)
    )
    return len(withdrawn.all())
