"""Dish offerings: "this branch serves this dish" (D032, D034, D040).

An offering is Nosh's own claim, built from provider content.  Each menu line
behind it is an ``OfferingEvidence`` row, which goes when the line goes.  An
offering can be suggested only through
``app.offerings.service.published_offerings``, which also needs a line that the
reviewer saw, that is still stored and that has not expired.  So purged, replaced
or expired content withdraws an offering at once, without anything having to
update it (D057).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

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
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.catalog.models import Dish
from app.core.database import Base
from app.menus.models import MenuItem
from app.places.models import Place


class Status(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class DishOffering(Base):
    """One dish at one branch, with the owner's review of it."""

    __tablename__ = "dish_offerings"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(Place.id, ondelete="CASCADE"), nullable=False
    )
    dish_id: Mapped[int] = mapped_column(Integer, ForeignKey(Dish.id), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default=Status.PENDING, server_default="pending", nullable=False
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # ``mapping.line_key`` of each menu line the reviewer saw.
    reviewed_lines: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # When the owner last looked at it after people did not enjoy it.  Only answers
    # since then can pause it (D064).
    pause_reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("place_id", "dish_id", name="uq_dish_offerings_place_dish"),
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')", name="ck_dish_offerings_status"
        ),
        CheckConstraint(
            "(status = 'pending') = (reviewed_at IS NULL) "
            "AND (reviewed_at IS NULL) = (reviewed_lines IS NULL)",
            name="ck_dish_offerings_reviewed",
        ),
        CheckConstraint(
            "published_at IS NULL OR status = 'approved'", name="ck_dish_offerings_published"
        ),
        Index("ix_dish_offerings_dish_id", "dish_id"),
    )


class OfferingEvidence(Base):
    """A menu line that shows an offering, and how it was mapped (D054).

    The source, retrieval time and expiry are the menu line's own.
    """

    __tablename__ = "offering_evidence"

    # A line shows one dish at most.
    menu_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(MenuItem.id, ondelete="CASCADE"), primary_key=True
    )
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(DishOffering.id, ondelete="CASCADE"), nullable=False
    )
    method: Mapped[str] = mapped_column(String(30), nullable=False)
    # ``mapping.line_key`` of the line.  Only a line the reviewer saw is published.
    line_key: Mapped[str] = mapped_column(Text, nullable=False)
    # The restaurant's choice of protein, which is not another dish (D040).
    protein: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        CheckConstraint(
            "method IN ('name', 'alias', 'description', 'inferred_from_cuisine', 'owner')",
            name="ck_offering_evidence_method",
        ),
        Index("ix_offering_evidence_offering_id", "offering_id"),
    )


class MenuQuestion(Base):
    """What a kind of dish ("fried rice") means at one restaurant (D054, step 3).

    Asked once per restaurant.  The answer is a dish, or none of them.
    """

    __tablename__ = "menu_questions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(Place.id, ondelete="CASCADE"), nullable=False
    )
    # In the form ``mapping.words`` gives, so "Fried Rice" is "fried rice".
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    candidate_dish_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), nullable=False)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # NULL in an answered question means that no dish fits.
    dish_id: Mapped[int | None] = mapped_column(Integer, ForeignKey(Dish.id), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("place_id", "kind", name="uq_menu_questions_place_kind"),
        CheckConstraint(
            "dish_id IS NULL OR answered_at IS NOT NULL", name="ck_menu_questions_answer"
        ),
    )
