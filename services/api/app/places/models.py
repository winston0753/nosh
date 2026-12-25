from __future__ import annotations

import uuid
from datetime import date, datetime

from geoalchemy2 import Geography
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.catalog.models import Dish
from app.core.database import Base


class Place(Base):
    __tablename__ = "places"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    canonical_name: Mapped[str] = mapped_column(String(255), nullable=False)
    location: Mapped[object] = mapped_column(
        Geography(geometry_type="POINT", srid=4326), nullable=False
    )
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    metadata_: Mapped[dict[str, object] | None] = mapped_column("metadata", JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    cuisines: Mapped[list[PlaceCuisine]] = relationship("PlaceCuisine", back_populates="place")
    sources: Mapped[list[PlaceSource]] = relationship("PlaceSource", back_populates="place")

    __table_args__ = (Index("ix_places_location", "location", postgresql_using="gist"),)


class PlaceSource(Base):
    __tablename__ = "place_sources"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id", ondelete="CASCADE"), nullable=False
    )
    provider: Mapped[str] = mapped_column(String(100), nullable=False)
    provider_place_id: Mapped[str] = mapped_column(String(255), nullable=False)
    source_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    place: Mapped[Place] = relationship("Place", back_populates="sources")

    __table_args__ = (UniqueConstraint("provider", "provider_place_id"),)


class Cuisine(Base):
    __tablename__ = "cuisines"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("cuisines.id"), nullable=True
    )


class PlaceCuisine(Base):
    __tablename__ = "place_cuisines"

    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id", ondelete="CASCADE"), primary_key=True
    )
    cuisine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("cuisines.id", ondelete="CASCADE"), primary_key=True
    )
    is_primary: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    place: Mapped[Place] = relationship("Place", back_populates="cuisines")
    cuisine: Mapped[Cuisine] = relationship("Cuisine")


class UserPlaceState(Base):
    __tablename__ = "user_place_states"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id", ondelete="CASCADE"), primary_key=True
    )
    state: Mapped[str] = mapped_column(String(50), nullable=False)  # unknown/visited/not_interested
    source: Mapped[str] = mapped_column(
        String(50), nullable=False
    )  # onboarding/been_here/confirmation/manual/import
    # Set to True when the user reports a visit from before Nosh (onboarding,
    # or Been here already on a suggestion).  Never reset to False: a later
    # Nosh confirmation must not erase provenance.
    was_visited_before_nosh: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


# ---------------------------------------------------------------------------
# Pilot facts (D064).  Nosh's own, gathered by hand and loaded by
# ``jobs.load_place_facts.loader``.  They go with the place.
# ---------------------------------------------------------------------------


class PilotPlace(Base):
    """A restaurant of a named pilot area, and the owner's yes or no to it."""

    __tablename__ = "pilot_places"

    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id", ondelete="CASCADE"), primary_key=True
    )
    area: Mapped[str] = mapped_column(String(100), nullable=False)
    # "Would you send a friend here?"  A no keeps its dishes out.  NULL means not
    # answered, which does not: only publishing an offering opens the gate.
    recommended: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Whether ``places.location`` is the restaurant's own address, so that a phone may
    # measure the way to it (D072).
    exact_point: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )
    is_chain: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "(recommended IS NULL) = (decided_at IS NULL)", name="ck_pilot_places_decided"
        ),
        Index("ix_pilot_places_area", "area"),
    )


class PlaceHours(Base):
    """One span of opening hours from the restaurant's own site.

    A place without a row has unknown hours and is never suggested.  A span past
    midnight belongs to the day it opened: ``close_minute`` is then over 1440.  The
    minutes are read in the user's schedule time zone, which the pilot assumes is
    the restaurant's too.
    """

    __tablename__ = "place_hours"

    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id", ondelete="CASCADE"), primary_key=True
    )
    weekday: Mapped[int] = mapped_column(SmallInteger, primary_key=True)  # 0=Mon..6=Sun
    open_minute: Mapped[int] = mapped_column(Integer, primary_key=True)
    close_minute: Mapped[int] = mapped_column(Integer, nullable=False)
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    checked_on: Mapped[date] = mapped_column(Date, nullable=False)

    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_place_hours_weekday"),
        CheckConstraint(
            "open_minute BETWEEN 0 AND 1439 AND close_minute > open_minute "
            "AND close_minute <= open_minute + 1440",
            name="ck_place_hours_span",
        ),
    )


class PlaceDishExclusion(Base):
    """A dish that is no meal by itself here: a starter, or on another meal's menu.

    Kept apart from the offering, which a new mapping may replace.
    """

    __tablename__ = "place_dish_exclusions"

    place_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("places.id", ondelete="CASCADE"), primary_key=True
    )
    dish_id: Mapped[int] = mapped_column(Integer, ForeignKey(Dish.id), primary_key=True)
    meal_type: Mapped[str] = mapped_column(String(20), primary_key=True)

    __table_args__ = (
        CheckConstraint(
            "meal_type IN ('lunch', 'dinner')", name="ck_place_dish_exclusions_meal_type"
        ),
    )
