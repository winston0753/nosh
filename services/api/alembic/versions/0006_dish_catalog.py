"""Add the shared dish catalog (D034, D040, D046, D053).

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-21

Changes
-------
- New ``catalog_releases``: one row per loaded catalog version
  (``edition.release``) with the checksum of the file it came from.
- New ``dishes``: ``id`` is the permanent catalog number, not generated here.
  ``merged_into_id`` is the redirect a merge leaves behind.
- New ``dish_aliases``, ``dish_ingredients``, and ``dish_fact_marks`` (one
  generated / reviewed / source_backed mark per dish and fact).

Only new tables: no existing table or row changes (D036).  The migration loads
no dishes; ``jobs/load_catalog`` does that.  No foreign key cascades, so a dish
cannot be deleted by accident.

Downgrade
---------
Drops the five tables and everything in them.  Facts marked reviewed or
source_backed cannot be rebuilt from a catalog file, so back them up first.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_FACT_FIELDS = (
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
    "aliases",
    "ingredients",
)


def _now(name: str) -> sa.Column:
    return sa.Column(
        name, sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
    )


def _dish_key() -> sa.Column:
    return sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), primary_key=True)


def upgrade() -> None:
    op.create_table(
        "catalog_releases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("edition", sa.Integer, nullable=False),
        sa.Column("release", sa.Integer, nullable=False),
        sa.Column("rules_version", sa.String(20), nullable=False),
        sa.Column("source_sha256", sa.String(64), nullable=False),
        sa.Column("dish_count", sa.Integer, nullable=False),
        _now("loaded_at"),
        sa.UniqueConstraint("edition", "release", name="uq_catalog_releases_edition_release"),
        sa.CheckConstraint("edition >= 1 AND release >= 0", name="ck_catalog_releases_number"),
    )

    op.create_table(
        "dishes",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("home_country", sa.String(100), nullable=False),
        sa.Column("secondary_country", sa.String(100), nullable=True),
        sa.Column("cuisine_tags", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("base_dish_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=True),
        sa.Column("adaptations", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("orderable", sa.Boolean, nullable=False),
        sa.Column("format", sa.String(50), nullable=False),
        sa.Column("role", sa.String(50), nullable=False),
        sa.Column("proteins", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("starch", sa.String(50), nullable=False),
        sa.Column("methods", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("spice", sa.SmallInteger, nullable=False),
        sa.Column("heaviness", sa.SmallInteger, nullable=False),
        sa.Column("temperature", sa.String(50), nullable=False),
        sa.Column("flavours", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("textures", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("typically_contains", postgresql.ARRAY(sa.Text), nullable=False),
        sa.Column("us_familiarity", sa.SmallInteger, nullable=False),
        sa.Column("meal_fit", sa.String(50), nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("note", sa.Text, nullable=True),
        sa.Column("merged_into_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=True),
        sa.Column(
            "first_release_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_releases.id"),
            nullable=False,
        ),
        sa.Column(
            "last_release_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_releases.id"),
            nullable=False,
        ),
        _now("created_at"),
        _now("updated_at"),
        sa.CheckConstraint("id > 0", name="ck_dishes_id"),
        sa.CheckConstraint("spice BETWEEN 0 AND 3", name="ck_dishes_spice"),
        sa.CheckConstraint("heaviness BETWEEN 1 AND 3", name="ck_dishes_heaviness"),
        sa.CheckConstraint("us_familiarity BETWEEN 1 AND 4", name="ck_dishes_us_familiarity"),
        sa.CheckConstraint("base_dish_id <> id", name="ck_dishes_not_own_base"),
        sa.CheckConstraint("merged_into_id <> id", name="ck_dishes_not_merged_into_self"),
    )
    op.create_index(
        "uq_dishes_name_unmerged",
        "dishes",
        [sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("merged_into_id IS NULL"),
    )
    op.create_index("ix_dishes_base_dish_id", "dishes", ["base_dish_id"])
    op.create_index("ix_dishes_merged_into_id", "dishes", ["merged_into_id"])

    op.create_table(
        "dish_aliases",
        _dish_key(),
        sa.Column("alias", sa.String(255), primary_key=True),
    )
    op.create_index(
        "uq_dish_aliases_dish_alias",
        "dish_aliases",
        ["dish_id", sa.text("lower(alias)")],
        unique=True,
    )
    op.create_index("ix_dish_aliases_alias", "dish_aliases", [sa.text("lower(alias)")])

    op.create_table(
        "dish_ingredients",
        _dish_key(),
        sa.Column("name", sa.String(100), primary_key=True),
        sa.Column("role", sa.String(50), nullable=False),
        sa.Column("centrality", sa.SmallInteger, nullable=False),
        sa.Column("position", sa.SmallInteger, nullable=False),
        sa.CheckConstraint("centrality BETWEEN 1 AND 3", name="ck_dish_ingredients_centrality"),
        sa.CheckConstraint("position >= 1", name="ck_dish_ingredients_position"),
        sa.UniqueConstraint("dish_id", "position", name="uq_dish_ingredients_dish_position"),
    )

    fields = ", ".join(f"'{field}'" for field in _FACT_FIELDS)
    op.create_table(
        "dish_fact_marks",
        _dish_key(),
        sa.Column("field", sa.String(50), primary_key=True),
        sa.Column("mark", sa.String(20), nullable=False),
        sa.Column("source_reference", sa.Text, nullable=True),
        _now("marked_at"),
        sa.CheckConstraint(f"field IN ({fields})", name="ck_dish_fact_marks_field"),
        sa.CheckConstraint(
            "mark IN ('generated', 'reviewed', 'source_backed')", name="ck_dish_fact_marks_mark"
        ),
        sa.CheckConstraint(
            "mark <> 'source_backed' "
            "OR (source_reference IS NOT NULL AND btrim(source_reference) <> '')",
            name="ck_dish_fact_marks_source_reference",
        ),
    )


def downgrade() -> None:
    op.drop_table("dish_fact_marks")
    op.drop_table("dish_ingredients")
    op.drop_table("dish_aliases")
    op.drop_table("dishes")
    op.drop_table("catalog_releases")
