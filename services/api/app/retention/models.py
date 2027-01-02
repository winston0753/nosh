from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, Integer, SmallInteger, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PilotRetention(Base):
    """What the server knows about the pilot's end: one row, or none while no date is set.

    Not personal data.  ``first_seen_at`` is what gives a mistyped date a week to be
    noticed before anything is deleted (D079).
    """

    __tablename__ = "pilot_retention"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False, default=1)
    # PILOT_END_DATE as last seen, and when this value was first seen.
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # When the last run that found someone to delete began, and how many it found.  The
    # other counts are NULL until it ends, and stay NULL if it was interrupted.
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_run_users: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_run_identities_deleted: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_run_identities_not_found: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_run_identities_left: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_run_failed: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The Supabase host that is known to be the right project: it deleted a sign-in under
    # this end date, or the owner said so.  A sign-in it does not know is gone.
    confirmed_supabase_host: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (CheckConstraint("id = 1", name="ck_pilot_retention_one_row"),)
