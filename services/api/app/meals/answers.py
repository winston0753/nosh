"""What users' after-meal answers say now, and the dishes they pause (D038, D064)."""

from __future__ import annotations

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from typing import Any, Final

from sqlalchemy import ColumnElement, Select, and_, case, func, or_, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import Dish
from app.meals.models import DishExperience, DishExperienceEvent
from app.menus.service import lock_menus
from app.offerings.models import DishOffering
from app.places.models import Place
from app.suggestions.models import Proposal, SuggestionSession

PEOPLE_TO_PAUSE: Final = 2


def current_answers() -> Select[*tuple[Any, ...]]:
    """Select every meal as it is now: its latest event, or else the first answer.

    Nothing else may work this out.  ``dish_id`` is the dish after any merge.
    """
    latest = (
        select(DishExperienceEvent)
        .where(DishExperienceEvent.experience_id == DishExperience.id)
        .order_by(DishExperienceEvent.sequence.desc())
        .limit(1)
        .lateral()
    )

    def now(name: str) -> ColumnElement[Any]:
        # Not coalesce: a NULL in the latest event is part of the answer.
        first = getattr(DishExperience, name)
        return case((latest.c.id.is_not(None), latest.c[name]), else_=first).label(name)

    return (
        select(
            DishExperience.id.label("meal_id"),
            DishExperience.user_id,
            DishExperience.proposal_id,
            DishExperience.created_at.label("confirmed_at"),
            now("created_at").label("answered_at"),
            now("outcome"),
            func.coalesce(Dish.merged_into_id, Dish.id).label("dish_id"),
            now("dish_name"),
            now("was_pinned"),
            func.coalesce(latest.c.enjoyment_answered, False).label("enjoyment_answered"),
            latest.c.enjoyed,
            # A correction answers everything, so no other kind can follow one.
            func.coalesce(latest.c.kind == "correction", False).label("corrected"),
            Proposal.place_id,
            SuggestionSession.id.label("session_id"),
            SuggestionSession.meal_window_key,
        )
        .select_from(DishExperience)
        .outerjoin(latest, true())
        .join(Proposal, Proposal.id == DishExperience.proposal_id)
        .join(SuggestionSession, SuggestionSession.id == Proposal.suggestion_session_id)
        .outerjoin(Dish, Dish.id == now("dish_id"))
    )


def paused_offerings() -> Select[*tuple[Any, ...]]:
    """Select the offerings that two people did not enjoy since the owner last looked.

    Each row has ``offering_id`` and ``people``, how many they are.
    """
    answers = current_answers().subquery()
    people = func.count(answers.c.user_id.distinct())
    return (
        select(DishOffering.id.label("offering_id"), people.label("people"))
        .join(
            answers,
            and_(
                answers.c.place_id == DishOffering.place_id,
                answers.c.dish_id == DishOffering.dish_id,
            ),
        )
        .where(
            answers.c.enjoyed.is_(False),
            or_(
                DishOffering.pause_reviewed_at.is_(None),
                answers.c.answered_at > DishOffering.pause_reviewed_at,
            ),
        )
        .group_by(DishOffering.id)
        .having(people >= PEOPLE_TO_PAUSE)
    )


@dataclass(frozen=True)
class PausedOffering:
    """For the owner.  Says how many people, never who."""

    id: uuid.UUID
    restaurant: str
    dish: str
    people: int


async def list_paused(db: AsyncSession) -> list[PausedOffering]:
    """The published ones: a dish the owner has since rejected needs no other look."""
    paused = paused_offerings().subquery()
    rows = await db.execute(
        select(DishOffering.id, Place.canonical_name, Dish.name, paused.c.people)
        .join(paused, paused.c.offering_id == DishOffering.id)
        .join(Place, Place.id == DishOffering.place_id)
        .join(Dish, Dish.id == DishOffering.dish_id)
        .where(DishOffering.published_at.is_not(None))
        .order_by(Place.canonical_name, Dish.name, DishOffering.id)
    )
    return [PausedOffering(*row) for row in rows]


async def resume_offerings(
    db: AsyncSession, offering_ids: Collection[uuid.UUID]
) -> list[uuid.UUID]:
    """Record that the owner looked, and return the offerings that were paused.

    One that is not paused stays as it is, so that a single complaint still counts.
    """
    await lock_menus(db)
    resumed = await db.scalars(
        update(DishOffering)
        .where(
            DishOffering.id.in_(offering_ids),
            DishOffering.id.in_(select(paused_offerings().subquery().c.offering_id)),
        )
        .values(pause_reviewed_at=func.clock_timestamp())
        .returning(DishOffering.id)
        .execution_options(synchronize_session=False)
    )
    return list(resumed)
