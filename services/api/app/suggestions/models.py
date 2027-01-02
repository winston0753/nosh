from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.catalog.models import Dish
from app.core.database import Base
from app.offerings.models import DishOffering


class SuggestionSession(Base):
    __tablename__ = "suggestion_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    meal_window_key: Mapped[str] = mapped_column(String(50), nullable=False)  # YYYY-MM-DD#meal_type
    # Version of the user's meal_schedules row for this meal when the session began.
    schedule_version: Mapped[int] = mapped_column(Integer, nullable=False)
    # Where the session was anchored: area (a named pilot area, for dishes) or
    # device (foreground location, for restaurants).  Older rows
    # may say home or work (saved spots, removed by D061) or legacy_context.
    # The coordinate itself is never stored on the session (D017).
    anchor_source: Mapped[str] = mapped_column(String(20), nullable=False)
    state: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    policy_version: Mapped[str] = mapped_column(String(50), nullable=False)
    # The pilot area of a session that suggests dishes (D064); NULL for restaurants.
    area: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # A higher price limit the user agreed to for this meal only.
    price_limit_override_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What got in the way when the last look for a dish found none, as the API
    # returns it: {blocked_by, price_raise}.
    nothing_fits: Mapped[dict[str, object] | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )
    # Ranked candidates not yet proposed, computed once at creation (D022).
    # Another and Been here already take the next entry, so the anchor point
    # is never needed again.  Emptied when the session closes.  Holds no distance;
    # the scores come from the centre of a grid cell, not the exact point (D079).
    candidate_queue: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    proposals: Mapped[list[Proposal]] = relationship("Proposal", back_populates="session")

    __table_args__ = (
        UniqueConstraint(
            "user_id", "meal_window_key", name="uq_suggestion_sessions_user_meal_window"
        ),
    )


class Proposal(Base):
    __tablename__ = "proposals"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    suggestion_session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("suggestion_sessions.id", ondelete="CASCADE"),
        nullable=False,
    )
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id"), nullable=False
    )
    # Restaurants only: a dish can have several cuisines (D064).
    cuisine_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("cuisines.id"), nullable=True
    )
    # Dishes only.  The dish stays when a purge deletes the offering (D057).
    dish_id: Mapped[int | None] = mapped_column(Integer, ForeignKey(Dish.id), nullable=True)
    offering_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(DishOffering.id, ondelete="SET NULL"), nullable=True
    )
    pick_kind: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # Set when the system replaced an unanswered pick.  Never a user response (D037).
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    superseded_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    sequence_number: Mapped[int] = mapped_column(Integer, nullable=False)
    total_score: Mapped[float] = mapped_column(nullable=False)
    score_components: Mapped[dict[str, float]] = mapped_column(JSONB, nullable=False)
    reason_codes: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)
    candidate_snapshot: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    session: Mapped[SuggestionSession] = relationship(
        "SuggestionSession", back_populates="proposals"
    )
    response: Mapped[ProposalResponse | None] = relationship(
        "ProposalResponse", back_populates="proposal", uselist=False
    )

    __table_args__ = (
        UniqueConstraint("suggestion_session_id", "sequence_number"),
        CheckConstraint(
            "(dish_id IS NULL) = (pick_kind IS NULL) AND (dish_id IS NULL) <> (cuisine_id IS NULL)",
            name="ck_proposals_restaurant_or_dish",
        ),
        CheckConstraint(
            "pick_kind IN ('familiar', 'adjacent', 'broader', 'well_known')",
            name="ck_proposals_pick_kind",
        ),
        CheckConstraint(
            "(superseded_at IS NULL) = (superseded_reason IS NULL) AND superseded_reason IN "
            "('unpublished', 'closed', 'limits_changed', 'price_changed', 'place_removed', "
            "'area_changed', 'closer_pick')",
            name="ck_proposals_superseded",
        ),
        # For the purge, which clears this for each offering it deletes.
        Index("ix_proposals_offering_id", "offering_id"),
    )


class ProposalResponse(Base):
    __tablename__ = "proposal_responses"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    proposal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("proposals.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    # go/another/not_today/been_here
    response: Mapped[str] = mapped_column(String(50), nullable=False)
    client_event_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    responded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    proposal: Mapped[Proposal] = relationship("Proposal", back_populates="response")

    # Migration 0003: one response per proposal.
    __table_args__ = (UniqueConstraint("proposal_id", name="uq_proposal_responses_proposal_id"),)
