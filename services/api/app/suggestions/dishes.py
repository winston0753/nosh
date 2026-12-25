"""Dish suggestions: loading the facts, picking, and checking a pick again (D064).

The ranking itself is pure, in ``app.recommendations.dish_policy``.  Nothing here
commits or locks: ``app.suggestions.service`` owns the session's lifecycle.
"""

from __future__ import annotations

import re
import uuid
from collections import defaultdict
from collections.abc import Collection, Iterable, Sequence
from dataclasses import asdict
from datetime import UTC, datetime, time, timedelta
from typing import Any, Final
from zoneinfo import ZoneInfo

from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import CatalogRelease, Dish, DishIngredient
from app.catalog.regions import REGIONS
from app.catalog.vocab import NONE
from app.config import get_settings
from app.core.errors import ValidationFailedError
from app.meals.answers import current_answers, paused_offerings
from app.offerings.service import published_lines, published_offerings
from app.places.models import PilotPlace, PlaceDishExclusion, PlaceHours
from app.recommendations.dish_policy import (
    DISH_POLICY_VERSION,
    MAX_PICKS,
    Blocker,
    DishFacts,
    Meal,
    NothingFits,
    Offer,
    PastPick,
    Situation,
    blockers,
    closing_minute,
    decide,
    stays_open,
)
from app.recommendations.dish_similarity import Frequencies, build_vector
from app.recommendations.food_limits import CatalogFacts, FoodLimit, shows_limited_food
from app.schedules.models import MealSchedule
from app.schedules.validation import parse_local_time, parse_meal_window_key
from app.suggestions.models import Proposal, ProposalResponse, SuggestionSession
from app.suggestions.schemas import DishCard, LikeDish
from app.users.service import get_food_limits, get_loved_dish_ids

# The dish columns whose values are tags for similarity.
_TAG_LISTS: Final = (Dish.proteins, Dish.methods, Dish.flavours, Dish.textures)
_TAG_VALUES: Final = (Dish.format, Dish.role, Dish.starch, Dish.temperature)

# Menu lines that are not one adult's portion.  They never give the card its price or
# name, and a dish that has no other line is not suggested.
_OTHER_PORTION: Final = re.compile(
    r"\b(cater(ing|ed)?|party|trays?|kids?|child(ren)?|(1/2|half|full) pan)\b", re.IGNORECASE
)

# Why the system replaced a pick, for each filter it no longer passes.
_SUPERSEDED: Final[tuple[tuple[Blocker, str], ...]] = (
    ("unsuitable", "unpublished"),
    ("holiday", "closed"),
    ("hours", "closed"),
    ("food_limits", "limits_changed"),
    ("price", "price_changed"),
)


async def _load_plan(db: AsyncSession, session: SuggestionSession) -> MealSchedule | None:
    """The meal's row in the user's schedule as it is now, or None if they removed it."""
    _, meal_type = parse_meal_window_key(session.meal_window_key)
    return await db.get(MealSchedule, (session.user_id, meal_type), populate_existing=True)


async def _load_enabled_plan(db: AsyncSession, session: SuggestionSession) -> MealSchedule | None:
    """The meal's row if the meal is on.  Nothing is picked for one that is not (D067)."""
    plan = await _load_plan(db, session)
    return plan if plan is not None and plan.enabled else None


def _meal_minute(session: SuggestionSession, plan: MealSchedule) -> int:
    """When the user eats, in minutes after the day's midnight.

    The window's start, or now if that is later, but never after the window's end.
    What "the scheduled eating time" is stays open (question 26).
    """
    day, _ = parse_meal_window_key(session.meal_window_key)
    now = datetime.now(UTC).astimezone(ZoneInfo(plan.time_zone)).replace(tzinfo=None)
    since_midnight = (now - datetime.combine(day, time(0))) // timedelta(minutes=1)
    start, end = parse_local_time(plan.local_window_start), parse_local_time(plan.local_window_end)
    return min(max(start, since_midnight), end)


async def load_price_limit(db: AsyncSession, session: SuggestionSession) -> int | None:
    """The most a dish may cost for this session.  None means any price."""
    plan = await _load_enabled_plan(db, session)
    if plan is None:
        raise ValidationFailedError(
            "This meal is not enabled in your meal schedule", field="meal_window_key"
        )
    return _price_limit(session, plan)


def _price_limit(session: SuggestionSession, plan: MealSchedule) -> int | None:
    if plan.price_limit_cents is None:
        return None
    return max(plan.price_limit_cents, session.price_limit_override_cents or 0)


# ---------------------------------------------------------------------------
# Catalog facts
# ---------------------------------------------------------------------------

# Counting the whole catalog is slow and it changes only with a release or a merge.
# The key is the newest release and the number of dishes.
_frequencies: tuple[tuple[uuid.UUID | None, int], Frequencies] | None = None


async def _load_frequencies(db: AsyncSession) -> Frequencies:
    global _frequencies
    current = Dish.merged_into_id.is_(None)
    release = await db.scalar(
        select(CatalogRelease.id)
        .order_by(CatalogRelease.edition.desc(), CatalogRelease.release.desc())
        .limit(1)
    )
    dishes = await db.scalar(select(func.count()).select_from(Dish).where(current)) or 0
    key = release, dishes
    if _frequencies is not None and _frequencies[0] == key:
        return _frequencies[1]

    name = func.lower(DishIngredient.name)
    ingredients = await db.execute(
        select(name, func.count(DishIngredient.dish_id.distinct()))
        .join(Dish, Dish.id == DishIngredient.dish_id)
        .where(current)
        .group_by(name)
    )
    tags: dict[str, int] = {}
    for column in (*_TAG_LISTS, *_TAG_VALUES):
        value = func.unnest(column) if column in _TAG_LISTS else column
        values = select(Dish.id, value.label("value")).where(current).distinct().subquery()
        for tag, count in await db.execute(
            select(values.c.value, func.count()).group_by(values.c.value)
        ):
            tags[f"{column.key}:{tag}"] = count
    found = Frequencies(dishes, {name: count for name, count in ingredients}, tags)
    _frequencies = key, found
    return found


async def _load_dishes(
    db: AsyncSession, dish_ids: Collection[int]
) -> dict[int, tuple[DishFacts, CatalogFacts]]:
    """Load only the dishes named: the whole catalog does not fit in the server's memory."""
    frequencies = await _load_frequencies(db)
    ingredients: dict[int, list[tuple[str, int]]] = defaultdict(list)
    for dish_id, name, centrality in await db.execute(
        select(DishIngredient.dish_id, DishIngredient.name, DishIngredient.centrality)
        .where(DishIngredient.dish_id.in_(dish_ids))
        .order_by(DishIngredient.dish_id, DishIngredient.position)
    ):
        ingredients[dish_id].append((name, centrality))
    found = {}
    for dish in await db.scalars(select(Dish).where(Dish.id.in_(dish_ids))):
        tags = [
            *(f"{column.key}:{tag}" for column in _TAG_LISTS for tag in getattr(dish, column.key)),
            *(f"{column.key}:{getattr(dish, column.key)}" for column in _TAG_VALUES),
        ]
        found[dish.id] = (
            DishFacts(
                dish_id=dish.id,
                region=REGIONS[dish.home_country],
                cuisine_tags=tuple(dish.cuisine_tags),
                role=dish.role,
                meal_fit=dish.meal_fit,
                us_familiarity=dish.us_familiarity,
                vector=build_vector(
                    ingredients[dish.id],
                    [tag for tag in tags if not tag.endswith(f":{NONE}")],
                    dish.spice,
                    dish.heaviness,
                    frequencies,
                ),
            ),
            CatalogFacts(
                texts=(dish.name, dish.description, *(name for name, _ in ingredients[dish.id])),
                proteins=frozenset(dish.proteins),
                contains=frozenset(dish.typically_contains),
                spice=dish.spice,
            ),
        )
    return found


# ---------------------------------------------------------------------------
# The situation and the offers
# ---------------------------------------------------------------------------


def index_settings() -> dict[str, Any]:
    """What may be suggested, from the settings (D057)."""
    settings = get_settings()
    return {
        "sources": settings.publishable_sources,
        "expiry_grace": timedelta(days=settings.offering_expiry_grace_days),
    }


async def _load_picks(db: AsyncSession, user_id: uuid.UUID) -> list[PastPick]:
    rows = await db.execute(
        select(
            SuggestionSession.meal_window_key,
            # A dish merged since counts as the dish it became.
            func.coalesce(Dish.merged_into_id, Dish.id).label("dish_id"),
            Proposal.place_id,
            Proposal.pick_kind,
            ProposalResponse.response,
        )
        .join(Proposal, Proposal.suggestion_session_id == SuggestionSession.id)
        .join(Dish, Dish.id == Proposal.dish_id)
        .outerjoin(ProposalResponse, ProposalResponse.proposal_id == Proposal.id)
        .where(SuggestionSession.user_id == user_id)
        .order_by(SuggestionSession.meal_window_key, Proposal.sequence_number)
    )
    picks = []
    for row in rows:
        day, meal_type = parse_meal_window_key(row.meal_window_key)
        picks.append(
            PastPick(
                dish_id=row.dish_id,
                place_id=row.place_id,
                day=day,
                meal_type=meal_type,
                kind=row.pick_kind,
                answered=row.response is not None,
                another=row.response == "another",
            )
        )
    return picks


async def _load_eaten(db: AsyncSession, user_id: uuid.UUID) -> list[Any]:
    """The user's meals as they are now, the oldest first."""
    meals = current_answers().where(SuggestionSession.user_id == user_id).subquery()
    return list(
        await db.execute(
            select(meals)
            .where(meals.c.outcome != "didnt_go")
            # The day, then lunch before dinner.
            .order_by(
                func.split_part(meals.c.meal_window_key, "#", 1),
                meals.c.meal_window_key.desc(),
            )
        )
    )


async def _load(
    db: AsyncSession, session: SuggestionSession, plan: MealSchedule
) -> tuple[list[Offer], Situation]:
    """Load the area's published offerings and all the policy needs to judge them."""
    day, meal_type = parse_meal_window_key(session.meal_window_key)
    minute = _meal_minute(session, plan)

    index = published_offerings(**index_settings()).subquery()
    rows = (
        await db.execute(
            select(index.c.offering_id, index.c.place_id, index.c.dish_id)
            .join(PilotPlace, PilotPlace.place_id == index.c.place_id)
            .where(
                PilotPlace.area == session.area,
                PilotPlace.recommended.is_not(False),
                index.c.offering_id.not_in(select(paused_offerings().subquery().c.offering_id)),
            )
        )
    ).all()
    pins = await get_loved_dish_ids(db, session.user_id)
    eaten = await _load_eaten(db, session.user_id)
    dishes = await _load_dishes(
        db,
        {
            *pins,
            *(row.dish_id for row in rows),
            *(meal.dish_id for meal in eaten if meal.dish_id is not None),
        },
    )
    place_ids = {row.place_id for row in rows}
    hours = await _load_hours(db, place_ids)
    excluded = {
        (place_id, dish_id)
        for place_id, dish_id in await db.execute(
            select(PlaceDishExclusion.place_id, func.coalesce(Dish.merged_into_id, Dish.id))
            .join(Dish, Dish.id == PlaceDishExclusion.dish_id)
            .where(
                PlaceDishExclusion.place_id.in_(place_ids),
                PlaceDishExclusion.meal_type == meal_type,
            )
        )
    }
    lines = await _load_lines(db, [row.offering_id for row in rows])
    limits = await get_food_limits(db, session.user_id)
    offers = []
    for row in rows:
        if not lines[row.offering_id]:  # Purged or replaced since the first query.
            continue
        facts, catalog = dishes[row.dish_id]
        portions = _portions(lines[row.offering_id])
        offers.append(
            Offer(
                offering_id=row.offering_id,
                place_id=row.place_id,
                dish=facts,
                price_cents=portions[0].price_cents if portions else None,
                is_open=stays_open(hours[row.place_id], day.weekday(), minute),
                excluded=not portions or (row.place_id, row.dish_id) in excluded,
                shows_limited_food=_hidden(limits, catalog, lines[row.offering_id]),
            )
        )
    situation = Situation(
        day=day,
        meal_type=meal_type,
        price_limit_cents=_price_limit(session, plan),
        pins=[dishes[dish_id][0] for dish_id in pins],
        meals=[
            Meal(
                dish=None if meal.dish_id is None else dishes[meal.dish_id][0],
                place_id=meal.place_id,
                day=parse_meal_window_key(meal.meal_window_key)[0],
                enjoyed=meal.enjoyed,
            )
            for meal in eaten
        ],
        picks=await _load_picks(db, session.user_id),
    )
    return offers, situation


async def _load_hours(
    db: AsyncSession, place_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, list[tuple[int, int, int]]]:
    hours: dict[uuid.UUID, list[tuple[int, int, int]]] = defaultdict(list)
    for place_id, *span in await db.execute(
        select(
            PlaceHours.place_id,
            PlaceHours.weekday,
            PlaceHours.open_minute,
            PlaceHours.close_minute,
        ).where(PlaceHours.place_id.in_(place_ids))
    ):
        weekday, opens, closes = span
        hours[place_id].append((weekday, opens, closes))
    return hours


async def _load_lines(
    db: AsyncSession, offering_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[Any]]:
    """The menu lines of each offering, the lowest price first."""
    lines: dict[uuid.UUID, list[Any]] = defaultdict(list)
    index = published_lines(**index_settings()).subquery()
    for row in await db.execute(
        select(index)
        .where(index.c.offering_id.in_(offering_ids))
        .order_by(index.c.price_cents.nulls_last(), index.c.name)
    ):
        lines[row.offering_id].append(row)
    return lines


def _portions(lines: Iterable[Any]) -> list[Any]:
    return [line for line in lines if not _OTHER_PORTION.search(line.name)]


def _hidden(limits: Collection[FoodLimit], catalog: CatalogFacts, lines: Iterable[Any]) -> bool:
    return shows_limited_food(
        limits, catalog, [text for line in lines for text in (line.name, line.description) if text]
    )


# ---------------------------------------------------------------------------
# Picking
# ---------------------------------------------------------------------------


async def is_pilot_area(db: AsyncSession, area: str) -> bool:
    return bool(await db.scalar(select(exists().where(PilotPlace.area == area))))


async def pick_next(db: AsyncSession, session: SuggestionSession) -> Proposal | None:
    """Add the session's next pick.  Without one, the session is to be closed.

    Ranked afresh from current data each time.  The pick itself is stored, so a
    replay returns it unchanged.
    """
    plan = await _load_enabled_plan(db, session)
    if plan is None:
        return None
    return await _pick(db, session, *await _load(db, session, plan))


async def refresh(db: AsyncSession, session: SuggestionSession) -> None:
    """Make sure the session's open pick can still be eaten, or look for another.

    An unanswered pick that is no longer eligible is marked as superseded, which is
    not a user response (D037).  A session that found nothing looks again.  While the
    meal is off, the session stays as it is.
    """
    plan = await _load_enabled_plan(db, session)
    if plan is None:
        return
    offers, situation = await _load(db, session, plan)
    answered = sum(pick.answered for pick in situation.this_meal)
    if answered >= MAX_PICKS:
        return
    current = await open_proposal(db, session)
    if current is not None:
        reason = await _stale_reason(db, session, current, offers, situation)
        if reason is None:
            return
        current.superseded_at, current.superseded_reason = datetime.now(UTC), reason
    await _pick(db, session, offers, situation)


async def is_stale(db: AsyncSession, session: SuggestionSession, proposal: Proposal) -> bool:
    """Whether an unanswered pick can no longer be eaten.

    A removed meal has no time or price limit to check it against, so it counts as
    stale.  One that is only turned off still has them.
    """
    plan = await _load_plan(db, session)
    if plan is None:
        return True
    offers, situation = await _load(db, session, plan)
    return await _stale_reason(db, session, proposal, offers, situation) is not None


async def open_proposal(db: AsyncSession, session: SuggestionSession) -> Proposal | None:
    found = await db.scalars(
        select(Proposal)
        .outerjoin(ProposalResponse, ProposalResponse.proposal_id == Proposal.id)
        .where(
            Proposal.suggestion_session_id == session.id,
            Proposal.superseded_at.is_(None),
            ProposalResponse.id.is_(None),
        )
    )
    return found.one_or_none()


async def _stale_reason(
    db: AsyncSession,
    session: SuggestionSession,
    proposal: Proposal,
    offers: Sequence[Offer],
    situation: Situation,
) -> str | None:
    offer = next((o for o in offers if o.offering_id == proposal.offering_id), None)
    if offer is None:
        in_area = await db.scalar(
            select(PilotPlace.place_id).where(
                PilotPlace.place_id == proposal.place_id,
                PilotPlace.area == session.area,
                PilotPlace.recommended.is_not(False),
            )
        )
        return "place_removed" if in_area is None else "unpublished"
    found = blockers(offer, situation)
    return next((reason for blocker, reason in _SUPERSEDED if blocker in found), None)


async def _pick(
    db: AsyncSession, session: SuggestionSession, offers: Sequence[Offer], situation: Situation
) -> Proposal | None:
    this_meal = situation.this_meal
    answered = sum(pick.answered for pick in this_meal)
    outcome = decide(offers, situation) if answered < MAX_PICKS else None
    if outcome is None or isinstance(outcome, NothingFits):
        session.state = "exhausted" if answered else "no_candidates"
        session.closed_at = datetime.now(UTC)
        session.nothing_fits = None if outcome is None else asdict(outcome)
        return None

    session.state, session.closed_at, session.nothing_fits = "active", None, None
    proposal = Proposal(
        suggestion_session_id=session.id,
        place_id=outcome.offer.place_id,
        dish_id=outcome.offer.dish.dish_id,
        offering_id=outcome.offer.offering_id,
        pick_kind=outcome.kind,
        sequence_number=len(this_meal) + 1,
        total_score=outcome.score,
        score_components=outcome.components,
        reason_codes=[],
        # Nosh's own facts only: no menu wording, price or location (D034, D035).
        candidate_snapshot={
            "policy_version": DISH_POLICY_VERSION,
            "loosened": outcome.loosened,
            "offer_count": len(offers),
            "held_back": outcome.held_back,
            "is_new": outcome.is_new,
            "like_dish_id": outcome.like_dish_id,
            "shared_ingredients": outcome.shared_ingredients,
        },
    )
    db.add(proposal)
    await db.flush()
    return proposal


async def load_card(db: AsyncSession, session: SuggestionSession, proposal: Proposal) -> DishCard:
    """What the app shows of a dish pick.

    The menu's wording and price are read from the offering each time, so they
    are gone from here as soon as the offering is withdrawn or purged.
    """
    snapshot: dict[str, Any] = proposal.candidate_snapshot
    assert proposal.dish_id is not None
    dish = await _current_dish(db, proposal.dish_id)
    like_id = snapshot["like_dish_id"]
    like = await _current_dish(db, like_id) if like_id is not None else None
    lines = []
    if proposal.offering_id is not None:
        lines = _portions((await _load_lines(db, [proposal.offering_id]))[proposal.offering_id])

    open_until = None
    plan = await _load_plan(db, session)
    if plan is not None:
        day, _ = parse_meal_window_key(session.meal_window_key)
        minute = _meal_minute(session, plan)
        spans = (await _load_hours(db, [proposal.place_id]))[proposal.place_id]
        closes = closing_minute(spans, day.weekday(), minute)
        # A time a day or more away would be read as today's.
        if closes is not None and closes - minute < 24 * 60:
            open_until = f"{closes // 60 % 24:02}:{closes % 60:02}"
    return DishCard(
        id=dish.id,
        name=dish.name,
        home_country=dish.home_country,
        region=REGIONS[dish.home_country],
        description=dish.description,
        menu_names=list(dict.fromkeys(line.name for line in lines)),
        price_cents=lines[0].price_cents if lines else None,
        open_until=open_until,
        pick_kind=proposal.pick_kind,
        is_new=snapshot["is_new"],
        like_dish=None if like is None else LikeDish(id=like.id, name=like.name),
        shared_ingredients=snapshot["shared_ingredients"],
    )


async def _current_dish(db: AsyncSession, dish_id: int) -> Dish:
    dish = await db.get_one(Dish, dish_id)
    return dish if dish.merged_into_id is None else await db.get_one(Dish, dish.merged_into_id)
