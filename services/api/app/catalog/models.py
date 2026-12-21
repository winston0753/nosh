"""The shared dish catalog (D040, D046, D053).

Nosh owns this data.  It is not provider content and not personal data, so a
user's product-data deletion never touches it (D034).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Final

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

# Facts stored as columns on ``dishes``.
COLUMN_FACTS: Final = (
    "name",
    "home_country",
    "secondary_country",
    "cuisine_tags",
    "base_dish_id",
    "adaptations",
    "orderable",
    "format",
    "role",
    "proteins",
    "starch",
    "methods",
    "spice",
    "heaviness",
    "temperature",
    "flavours",
    "textures",
    "typically_contains",
    "us_familiarity",
    "meal_fit",
    "description",
    "note",
)
# Every fact that carries a mark, including the two stored in their own tables.
FACT_FIELDS: Final = (*COLUMN_FACTS, "aliases", "ingredients")
# What changed from the base dish means nothing without the base dish, so
# reviewing either of these protects both.
BASE_LINK_FACTS: Final = ("base_dish_id", "adaptations")
# Facts that are lists without an order.
UNORDERED_FACTS: Final = frozenset(
    {
        "cuisine_tags",
        "adaptations",
        "proteins",
        "methods",
        "flavours",
        "textures",
        "typically_contains",
        "aliases",
    }
)

MARK_GENERATED: Final = "generated"
MARK_REVIEWED: Final = "reviewed"
MARK_SOURCE_BACKED: Final = "source_backed"


def _sql_list(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{value}'" for value in values)


class CatalogRelease(Base):
    """One loaded catalog version, numbered ``edition.release`` (D053)."""

    __tablename__ = "catalog_releases"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    edition: Mapped[int] = mapped_column(Integer, nullable=False)
    release: Mapped[int] = mapped_column(Integer, nullable=False)
    rules_version: Mapped[str] = mapped_column(String(20), nullable=False)
    source_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    dish_count: Mapped[int] = mapped_column(Integer, nullable=False)
    loaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("edition", "release", name="uq_catalog_releases_edition_release"),
        CheckConstraint("edition >= 1 AND release >= 0", name="ck_catalog_releases_number"),
    )


class Dish(Base):
    """A dish.  ``id`` is its permanent catalog number and is never generated here.

    Rows are never deleted.  A dish merged into another keeps its row, and
    ``merged_into_id`` is the redirect.  The base-dish link is for ranking
    similarity only; it never affects novelty or rewards (D046).
    """

    __tablename__ = "dishes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    home_country: Mapped[str] = mapped_column(String(100), nullable=False)
    secondary_country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    cuisine_tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    base_dish_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("dishes.id"), nullable=True
    )
    adaptations: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    orderable: Mapped[bool] = mapped_column(Boolean, nullable=False)
    format: Mapped[str] = mapped_column(String(50), nullable=False)
    role: Mapped[str] = mapped_column(String(50), nullable=False)
    proteins: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    starch: Mapped[str] = mapped_column(String(50), nullable=False)
    methods: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    spice: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    heaviness: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    temperature: Mapped[str] = mapped_column(String(50), nullable=False)
    flavours: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    textures: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    typically_contains: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    us_familiarity: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    meal_fit: Mapped[str] = mapped_column(String(50), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    merged_into_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("dishes.id"), nullable=True
    )
    # The release that added the dish, and the newest one loaded while the dish
    # was unmerged.  A merge freezes the second, even if later files list the dish.
    first_release_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("catalog_releases.id"), nullable=False
    )
    last_release_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("catalog_releases.id"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint("id > 0", name="ck_dishes_id"),
        CheckConstraint("spice BETWEEN 0 AND 3", name="ck_dishes_spice"),
        CheckConstraint("heaviness BETWEEN 1 AND 3", name="ck_dishes_heaviness"),
        CheckConstraint("us_familiarity BETWEEN 1 AND 4", name="ck_dishes_us_familiarity"),
        CheckConstraint("base_dish_id <> id", name="ck_dishes_not_own_base"),
        CheckConstraint("merged_into_id <> id", name="ck_dishes_not_merged_into_self"),
        Index(
            "uq_dishes_name_unmerged",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("merged_into_id IS NULL"),
        ),
        Index("ix_dishes_base_dish_id", "base_dish_id"),
        Index("ix_dishes_merged_into_id", "merged_into_id"),
    )


class DishAlias(Base):
    """Another name for a dish.  It has no ID: a name is not a different thing to eat."""

    __tablename__ = "dish_aliases"

    dish_id: Mapped[int] = mapped_column(Integer, ForeignKey("dishes.id"), primary_key=True)
    alias: Mapped[str] = mapped_column(String(255), primary_key=True)

    __table_args__ = (
        Index("uq_dish_aliases_dish_alias", "dish_id", text("lower(alias)"), unique=True),
        # For looking a name up.  Not unique: two dishes may share an alias.
        Index("ix_dish_aliases_alias", text("lower(alias)")),
    )


class DishIngredient(Base):
    __tablename__ = "dish_ingredients"

    dish_id: Mapped[int] = mapped_column(Integer, ForeignKey("dishes.id"), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), primary_key=True)
    role: Mapped[str] = mapped_column(String(50), nullable=False)
    # 3 = defining, 2 = characteristic, 1 = supporting.
    centrality: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)

    __table_args__ = (
        CheckConstraint("centrality BETWEEN 1 AND 3", name="ck_dish_ingredients_centrality"),
        CheckConstraint("position >= 1", name="ck_dish_ingredients_position"),
        UniqueConstraint("dish_id", "position", name="uq_dish_ingredients_dish_position"),
    )


class DishFactMark(Base):
    """How far one fact can be trusted (D040).  Every dish has a row for every fact.

    A merge copies names onto its target and keeps the target's ``aliases`` mark,
    whatever it is: a merge is an owner decision, and a reviewed list must stay
    protected.  So a reviewed list can hold copied names nobody reviewed one by one.
    """

    __tablename__ = "dish_fact_marks"

    dish_id: Mapped[int] = mapped_column(Integer, ForeignKey("dishes.id"), primary_key=True)
    field: Mapped[str] = mapped_column(String(50), primary_key=True)
    mark: Mapped[str] = mapped_column(String(20), nullable=False)
    source_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    # When this mark was given, or when a release last changed the generated value.
    # Names copied by a merge do not change it.
    marked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint(f"field IN ({_sql_list(FACT_FIELDS)})", name="ck_dish_fact_marks_field"),
        CheckConstraint(
            f"mark IN ({_sql_list((MARK_GENERATED, MARK_REVIEWED, MARK_SOURCE_BACKED))})",
            name="ck_dish_fact_marks_mark",
        ),
        CheckConstraint(
            "mark <> 'source_backed' "
            "OR (source_reference IS NOT NULL AND btrim(source_reference) <> '')",
            name="ck_dish_fact_marks_source_reference",
        ),
    )
