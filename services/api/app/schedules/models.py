from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import ARRAY, CheckConstraint, DateTime, Integer, SmallInteger, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

DEFAULT_PRICE_LIMIT_CENTS = 2500


class MealSchedule(Base):
    """One row per (user, meal type): when Nosh should help with that meal (D020, D026)."""

    __tablename__ = "meal_schedules"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    meal_type: Mapped[str] = mapped_column(String(20), primary_key=True)  # lunch/dinner
    enabled: Mapped[bool] = mapped_column(nullable=False)
    local_window_start: Mapped[str] = mapped_column(String(5), nullable=False)  # HH:MM
    local_window_end: Mapped[str] = mapped_column(String(5), nullable=False)  # HH:MM
    time_zone: Mapped[str] = mapped_column(String(100), nullable=False)  # IANA tz
    active_days: Mapped[list[int]] = mapped_column(ARRAY(Integer), nullable=False)  # 0=Mon..6=Sun
    # The most a dish may cost on the menu, before tax and tip.  NULL means any
    # price (D064).  Only dish suggestions use it.
    price_limit_cents: Mapped[int | None] = mapped_column(
        Integer, server_default=str(DEFAULT_PRICE_LIMIT_CENTS), nullable=True
    )
    # The older scale, 1 ($) to 4 ($$$$).  Still accepted and stored; nothing uses it.
    price_ceiling: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    notifications_enabled: Mapped[bool] = mapped_column(default=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint("meal_type IN ('lunch', 'dinner')", name="ck_meal_schedules_meal_type"),
        CheckConstraint(
            "price_ceiling IS NULL OR price_ceiling BETWEEN 1 AND 4",
            name="ck_meal_schedules_price_ceiling",
        ),
        CheckConstraint(
            "price_limit_cents BETWEEN 100 AND 100000", name="ck_meal_schedules_price_limit"
        ),
    )
