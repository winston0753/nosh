from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.catalog.models import Dish
from app.core.database import Base


class Profile(Base):
    __tablename__ = "profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    onboarding_state: Mapped[str] = mapped_column(String(50), default="pending")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class UserFoodLimit(Base):
    """Something the user does not eat.  The policy never overrides it (D063)."""

    __tablename__ = "user_food_limits"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    food_limit: Mapped[str] = mapped_column(String(20), primary_key=True)

    __table_args__ = (
        CheckConstraint(
            "food_limit IN ('meat_and_fish', 'pork', 'beef', 'fish', 'shellfish', 'dairy', "
            "'spicy')",
            name="ck_user_food_limits_food_limit",
        ),
    )


class UserLovedDish(Base):
    """A dish the user pinned.  It counts as already tried (D063)."""

    __tablename__ = "user_loved_dishes"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    dish_id: Mapped[int] = mapped_column(Integer, ForeignKey(Dish.id), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
