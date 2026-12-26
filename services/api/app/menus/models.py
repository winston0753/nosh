"""Menu items as an outside source lists them (D034).

This is provider content: every row carries its source and retrieval time, and an
expiry if the source's terms set one (D076).  ``app.menus.service.purge_source``
removes one source's content on its own.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.catalog.models import Dish
from app.core.database import Base
from app.places.models import PlaceSource


class MenuItem(Base):
    """One line of a source's menu for one branch.

    ``dish_id`` and ``match_tier`` are a generated catalog match that nobody has
    reviewed.  They are evidence for a later review, never a published offering.
    A matched dish may have been merged since: follow ``resolve_dish_id``.
    """

    __tablename__ = "menu_items"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    place_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(PlaceSource.id, ondelete="CASCADE"), nullable=False
    )
    source: Mapped[str] = mapped_column(String(100), nullable=False)
    provider_item_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    section: Mapped[str | None] = mapped_column(Text, nullable=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # NULL means the source gave no single price, which it writes as 0.
    price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # NULL means no time limit: the line is used until a newer pull or a purge (D076).
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    dish_id: Mapped[int | None] = mapped_column(Integer, ForeignKey(Dish.id), nullable=True)
    match_tier: Mapped[str | None] = mapped_column(String(50), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="ck_menu_items_name"),
        CheckConstraint("price_cents > 0", name="ck_menu_items_price_cents"),
        CheckConstraint("expires_at > retrieved_at", name="ck_menu_items_expires_at"),
        CheckConstraint(
            "(dish_id IS NULL) = (match_tier IS NULL)", name="ck_menu_items_match_tier"
        ),
        Index("ix_menu_items_place_source_id", "place_source_id"),
        Index("ix_menu_items_dish_id", "dish_id"),
    )
