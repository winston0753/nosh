from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.catalog.models import Dish
from app.core.database import Base
from app.suggestions.models import Proposal

Outcome = Literal["ate_pick", "ate_other", "didnt_go"]


class StoredAnswer:
    """What the user said they ate."""

    outcome: Mapped[str] = mapped_column(String(20), nullable=False)
    dish_id: Mapped[int | None] = mapped_column(Integer, ForeignKey(Dish.id), nullable=True)
    # The user's own words, for a dish that is not in the catalog.
    dish_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # Whether the dish was pinned when the meal was first confirmed.
    was_pinned: Mapped[bool] = mapped_column(Boolean, nullable=False)


def _answer_check(name: str) -> CheckConstraint:
    return CheckConstraint(
        "outcome IN ('ate_pick', 'ate_other', 'didnt_go') "
        "AND (outcome <> 'ate_pick' OR (dish_id IS NOT NULL AND dish_name IS NULL)) "
        "AND (outcome <> 'ate_other' OR (dish_id IS NULL) <> (dish_name IS NULL)) "
        "AND (outcome <> 'didnt_go' OR (dish_id IS NULL AND dish_name IS NULL)) "
        "AND (NOT was_pinned OR dish_id IS NOT NULL)",
        name=name,
    )


class DishExperience(StoredAnswer, Base):
    """The first answer after a meal.  Never changed: later answers are events (D038).

    The day, restaurant and picked dish are the proposal's.  What is true now comes
    from ``app.meals.answers.current_answers`` only.
    """

    __tablename__ = "dish_experiences"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    proposal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(Proposal.id, ondelete="CASCADE"), nullable=False
    )
    # The time of writing, not of the transaction's start: a request may have waited
    # for the user lock, and novelty depends on the order.
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("proposal_id", name="uq_dish_experiences_proposal_id"),
        _answer_check("ck_dish_experiences_answer"),
        Index("ix_dish_experiences_user_id", "user_id"),
    )


class DishExperienceEvent(StoredAnswer, Base):
    """A later answer about a meal, with everything that is true after it.  Append-only."""

    __tablename__ = "dish_experience_events"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    experience_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(DishExperience.id, ondelete="CASCADE"), nullable=False
    )
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    enjoyment_answered: Mapped[bool] = mapped_column(Boolean, nullable=False)
    # NULL in an answered question means that the user skipped it.
    enjoyed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # The app's key for a correction, so that a retry adds nothing.
    client_key: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("experience_id", "sequence", name="uq_dish_experience_events_sequence"),
        UniqueConstraint(
            "experience_id", "client_key", name="uq_dish_experience_events_client_key"
        ),
        _answer_check("ck_dish_experience_events_answer"),
        CheckConstraint(
            "kind IN ('enjoyment', 'correction') "
            "AND (kind = 'correction') = (client_key IS NOT NULL)",
            name="ck_dish_experience_events_kind",
        ),
        CheckConstraint(
            "(enjoyed IS NULL OR enjoyment_answered) "
            "AND enjoyment_answered = (outcome <> 'didnt_go')",
            name="ck_dish_experience_events_enjoyment",
        ),
    )
