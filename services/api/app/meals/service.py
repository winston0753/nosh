"""After-meal answers: confirming, enjoyment, corrections and the journal (D038)."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import date
from typing import Any

from sqlalchemy import ColumnElement, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.catalog.browsing import find_dish_named
from app.catalog.models import Dish
from app.catalog.schemas import DishSummary
from app.catalog.service import resolve_dish_id, resolve_dish_ids
from app.core.errors import (
    ForbiddenError,
    InvalidStateError,
    NoshError,
    NotFoundError,
    ValidationFailedError,
)
from app.meals.answers import current_answers
from app.meals.models import DishExperience, DishExperienceEvent, StoredAnswer
from app.meals.schemas import Answer, Correction, MealCreate, MealResponse, PendingMeal
from app.offerings.service import published_offerings
from app.places.models import Place
from app.schedules.validation import MEAL_TYPES, parse_meal_window_key
from app.suggestions.dishes import index_settings
from app.suggestions.models import Proposal, ProposalResponse, SuggestionSession
from app.users.models import UserLovedDish
from app.users.service import lock_user


async def confirm_meal(
    db: AsyncSession, user_id: uuid.UUID, body: MealCreate
) -> tuple[MealResponse, bool]:
    """Record what the user ate after a Go, and say whether this was the first answer.

    The first answer stays.  A repeat, also a different one, returns the stored meal.
    """
    await lock_user(db, user_id)
    pick = await _get_accepted_pick(db, user_id, body.proposal_id)
    meal_id = await db.scalar(
        select(DishExperience.id).where(DishExperience.proposal_id == pick.id)
    )
    is_first = meal_id is None
    if meal_id is None:
        answer = await _resolve_answer(db, body, pick)
        was_pinned = await _was_pinned(db, user_id, answer["dish_id"], func.clock_timestamp())
        meal = DishExperience(user_id=user_id, proposal_id=pick.id, was_pinned=was_pinned, **answer)
        db.add(meal)
        await db.flush()
        meal_id = meal.id
    found = await _get_meal(db, user_id, meal_id)
    await db.commit()
    return found, is_first


async def answer_enjoyment(
    db: AsyncSession, user_id: uuid.UUID, meal_id: uuid.UUID, enjoyed: bool | None
) -> MealResponse:
    """Record whether the user enjoyed the meal.  None means skipped.  The first answer stays."""
    await lock_user(db, user_id)
    meal = await _get_own_experience(db, user_id, meal_id)
    current = await _get_current(db, meal.id)
    if current.outcome == "didnt_go":
        raise InvalidStateError("Nothing was eaten at this meal")
    if not current.enjoyment_answered:
        db.add(
            DishExperienceEvent(
                experience_id=meal.id,
                sequence=1,  # Only a correction can come before it, and that answers this too.
                kind="enjoyment",
                outcome=current.outcome,
                dish_id=current.dish_id,
                dish_name=current.dish_name,
                was_pinned=current.was_pinned,
                enjoyment_answered=True,
                enjoyed=enjoyed,
            )
        )
        await db.flush()
    found = await _get_meal(db, user_id, meal.id)
    await db.commit()
    return found


async def correct_meal(
    db: AsyncSession, user_id: uuid.UUID, meal_id: uuid.UUID, body: Correction
) -> MealResponse:
    """Append a new full answer, unless its key was used."""
    await lock_user(db, user_id)
    meal = await _get_own_experience(db, user_id, meal_id)
    events = (
        await db.scalars(
            select(DishExperienceEvent)
            .where(DishExperienceEvent.experience_id == meal.id)
            .order_by(DishExperienceEvent.sequence)
        )
    ).all()
    if all(event.client_key != body.key for event in events):
        pick = await _get_accepted_pick(db, user_id, meal.proposal_id)
        answer = await _resolve_answer(db, body, pick)
        # Stored even if it changes nothing: a late repeat must not undo a newer one.
        db.add(
            DishExperienceEvent(
                experience_id=meal.id,
                sequence=len(events) + 1,
                kind="correction",
                client_key=body.key,
                was_pinned=await _keep_pin_mark(db, meal, events, answer["dish_id"]),
                enjoyment_answered=body.outcome != "didnt_go",
                enjoyed=body.enjoyed,
                **answer,
            )
        )
        await db.flush()
    found = await _get_meal(db, user_id, meal.id)
    await db.commit()
    return found


async def list_meals(
    db: AsyncSession, user_id: uuid.UUID, *, limit: int, cursor: uuid.UUID | None
) -> list[MealResponse]:
    """The journal, newest meal first.  The cursor is the last meal of the previous page.

    A user has one meal at most in each window, so the window alone gives a stable
    order.  All meals are loaded, because whether one was new depends on the others.
    """
    meals = await _load_meals(db, user_id)
    meals.sort(key=lambda meal: _window(meal.meal_window_key), reverse=True)
    start = 0
    if cursor is not None:
        ids = [meal.id for meal in meals]
        if cursor not in ids:
            raise NotFoundError("cursor meal", str(cursor))
        start = ids.index(cursor) + 1
    return meals[start : start + limit]


async def list_pending(db: AsyncSession, user_id: uuid.UUID) -> list[PendingMeal]:
    """The dish picks with a Go and no answer yet, newest first.  The app knows which are due."""
    picked = aliased(Dish)
    rows = await db.execute(
        select(SuggestionSession, Proposal, Place.canonical_name, Place.address, Dish)
        .join(Proposal, Proposal.suggestion_session_id == SuggestionSession.id)
        .join(ProposalResponse, ProposalResponse.proposal_id == Proposal.id)
        .join(Place, Place.id == Proposal.place_id)
        .join(picked, picked.id == Proposal.dish_id)
        .join(Dish, Dish.id == func.coalesce(picked.merged_into_id, picked.id))
        .where(
            SuggestionSession.user_id == user_id,
            ProposalResponse.response == "go",
            ~exists().where(DishExperience.proposal_id == Proposal.id),
        )
    )
    pending = [
        PendingMeal(
            session_id=session.id,
            proposal_id=proposal.id,
            meal_window_key=session.meal_window_key,
            place_id=proposal.place_id,
            place_name=place_name,
            address=address,
            dish=DishSummary.of(dish),
        )
        for session, proposal, place_name, address, dish in rows
    ]
    return sorted(pending, key=lambda meal: _window(meal.meal_window_key), reverse=True)


async def list_other_dishes(
    db: AsyncSession, user_id: uuid.UUID, proposal_id: uuid.UUID
) -> Sequence[Dish]:
    """The other dishes published at the restaurant of a pick, by name."""
    pick = await _get_accepted_pick(db, user_id, proposal_id)
    assert pick.dish_id is not None
    index = published_offerings(**index_settings()).subquery()
    return (
        await db.scalars(
            select(Dish)
            .join(index, index.c.dish_id == Dish.id)
            .where(
                index.c.place_id == pick.place_id,
                Dish.id != await resolve_dish_id(db, pick.dish_id),
            )
            .order_by(func.lower(Dish.name), Dish.id)
        )
    ).all()


def _window(key: str) -> tuple[date, int]:
    day, meal_type = parse_meal_window_key(key)
    return day, MEAL_TYPES.index(meal_type)


async def _get_accepted_pick(
    db: AsyncSession, user_id: uuid.UUID, proposal_id: uuid.UUID
) -> Proposal:
    row = (
        await db.execute(
            select(Proposal, SuggestionSession.user_id, ProposalResponse.response)
            .join(SuggestionSession, SuggestionSession.id == Proposal.suggestion_session_id)
            .outerjoin(ProposalResponse, ProposalResponse.proposal_id == Proposal.id)
            .where(Proposal.id == proposal_id)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("proposal", str(proposal_id))
    proposal, owner, response = row
    if owner != user_id:
        raise ForbiddenError()
    if proposal.dish_id is None:
        raise NoshError(
            code="restaurant_proposal",
            message="This suggestion is a restaurant, not a dish",
            status_code=422,
        )
    if response != "go":
        raise NoshError(
            code="proposal_not_accepted",
            message="This suggestion was not accepted with Go",
            status_code=422,
        )
    return proposal


async def _get_own_experience(
    db: AsyncSession, user_id: uuid.UUID, meal_id: uuid.UUID
) -> DishExperience:
    meal = await db.get(DishExperience, meal_id)
    if meal is None:
        raise NotFoundError("meal", str(meal_id))
    if meal.user_id != user_id:
        raise ForbiddenError()
    return meal


async def _get_current(db: AsyncSession, meal_id: uuid.UUID) -> Any:
    return (await db.execute(current_answers().where(DishExperience.id == meal_id))).one()


async def _resolve_answer(db: AsyncSession, body: Answer, pick: Proposal) -> dict[str, Any]:
    """Turn a request into the outcome and dish to store."""
    assert pick.dish_id is not None
    picked = await resolve_dish_id(db, pick.dish_id)
    dish_id: int | None = None
    if body.outcome == "ate_pick":
        dish_id = picked
    elif body.dish_id is not None:
        dish_id = (await resolve_dish_ids(db, [body.dish_id])).get(body.dish_id)
        if dish_id is None:
            raise ValidationFailedError(f"Not in the catalog: {body.dish_id}", field="dish_id")
    elif body.dish_name is not None:
        dish_id = await find_dish_named(db, body.dish_name)
    return {
        "outcome": "ate_pick" if dish_id == picked else body.outcome,
        "dish_id": dish_id,
        "dish_name": body.dish_name if dish_id is None else None,
    }


async def _was_pinned(db: AsyncSession, user_id: uuid.UUID, dish_id: int | None, at: Any) -> bool:
    """Whether a pin of the dish that exists now already existed then."""
    return dish_id is not None and bool(
        await db.scalar(
            select(
                exists()
                .where(UserLovedDish.user_id == user_id, UserLovedDish.created_at <= at)
                .where(UserLovedDish.dish_id == Dish.id)
                .where(or_(Dish.id == dish_id, Dish.merged_into_id == dish_id))
            )
        )
    )


async def _keep_pin_mark(
    db: AsyncSession,
    meal: DishExperience,
    events: Sequence[DishExperienceEvent],
    dish_id: int | None,
) -> bool:
    """``was_pinned`` for a corrected dish: as marked before, although its pin may be gone."""
    answers: list[StoredAnswer] = [meal, *events]
    marks = {a.dish_id: a.was_pinned for a in answers if a.dish_id is not None}
    for earlier_id, current_id in (await resolve_dish_ids(db, marks.keys())).items():
        if current_id == dish_id:
            return marks[earlier_id]
    return await _was_pinned(db, meal.user_id, dish_id, meal.created_at)


def _is_first_pick() -> ColumnElement[bool]:
    """No other pick of the meal was answered before.  One the system replaced was not."""
    earlier = aliased(Proposal)
    return ~exists(
        select(earlier.id)
        .join(ProposalResponse, ProposalResponse.proposal_id == earlier.id)
        .where(
            earlier.suggestion_session_id == Proposal.suggestion_session_id,
            earlier.sequence_number < Proposal.sequence_number,
        )
        .correlate(Proposal)
    )


async def _get_meal(db: AsyncSession, user_id: uuid.UUID, meal_id: uuid.UUID) -> MealResponse:
    return next(meal for meal in await _load_meals(db, user_id) if meal.id == meal_id)


async def _load_meals(db: AsyncSession, user_id: uuid.UUID) -> list[MealResponse]:
    """All the user's meals in the order they were confirmed.

    A meal is new if its dish was not pinned and no earlier meal, as it is now, was
    the same dish: by number, or by name for a dish in the user's own words.
    """
    eaten = aliased(Dish)
    rows = await db.execute(
        current_answers()
        .join(Place, Place.id == Proposal.place_id)
        .outerjoin(eaten, eaten.id == func.coalesce(Dish.merged_into_id, Dish.id))
        .add_columns(Place.canonical_name, _is_first_pick().label("is_first_pick"), eaten)
        .where(DishExperience.user_id == user_id)
        .order_by(DishExperience.created_at, DishExperience.id)
    )
    meals = []
    tried: set[int | str] = set()
    for row in rows:
        dish: Dish | None = row[-1]
        name = row.dish_name if dish is None else dish.name
        same: set[int | str] = set()
        if name is not None:
            same = {name.casefold()} if dish is None else {name.casefold(), dish.id}
        meals.append(
            MealResponse(
                id=row.meal_id,
                proposal_id=row.proposal_id,
                session_id=row.session_id,
                meal_window_key=row.meal_window_key,
                place_id=row.place_id,
                place_name=row.canonical_name,
                outcome=row.outcome,
                dish=None if dish is None else DishSummary.of(dish),
                dish_name=name,
                enjoyment_answered=row.enjoyment_answered,
                enjoyed=row.enjoyed,
                is_new=bool(same) and not row.was_pinned and same.isdisjoint(tried),
                is_first_pick=row.outcome == "ate_pick" and row.is_first_pick,
                corrected=row.corrected,
                confirmed_at=row.confirmed_at,
            )
        )
        tried |= same
    return meals
