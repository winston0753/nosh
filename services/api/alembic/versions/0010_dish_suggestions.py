"""Add onboarding answers, pilot place facts and dish proposals (D063, D064, D067).

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-24

Changes
-------
- ``user_food_limits`` and ``user_loved_dishes``: what onboarding asks.
- ``pilot_places``, ``place_hours`` and ``place_dish_exclusions``: which
  restaurants belong to a pilot area, the owner's yes or no, when they are open,
  and dishes that are no meal by themselves there.
- ``meal_schedules.price_limit_cents``: existing rows get $25, the starting
  choice.  ``price_ceiling`` stays.
- ``suggestion_sessions``: ``area``, ``price_limit_override_cents`` and
  ``nothing_fits``.
- ``proposals``: a proposal is for a restaurant (``cuisine_id``) or for a dish
  (``dish_id``, ``offering_id``, ``pick_kind``), and the system can mark one as
  superseded.

Additive: no restaurant history changes (D036).  Migration 0002's default
privileges keep the new tables from the Supabase Data API.

Downgrade
---------
Deletes every session that suggested dishes, with its proposals and responses,
because the old schema cannot hold them.  Then drops the new tables and columns
with everything in them.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)


def _place_key() -> sa.Column[object]:
    return sa.Column(
        "place_id", UUID, sa.ForeignKey("places.id", ondelete="CASCADE"), primary_key=True
    )


def upgrade() -> None:
    op.create_table(
        "user_food_limits",
        sa.Column("user_id", UUID, primary_key=True),
        sa.Column("food_limit", sa.String(20), primary_key=True),
        sa.CheckConstraint(
            "food_limit IN ('meat_and_fish', 'pork', 'beef', 'fish', 'shellfish', 'dairy', "
            "'spicy')",
            name="ck_user_food_limits_food_limit",
        ),
    )
    op.create_table(
        "user_loved_dishes",
        sa.Column("user_id", UUID, primary_key=True),
        sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )

    op.create_table(
        "pilot_places",
        _place_key(),
        sa.Column("area", sa.String(100), nullable=False),
        sa.Column("recommended", sa.Boolean, nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(recommended IS NULL) = (decided_at IS NULL)", name="ck_pilot_places_decided"
        ),
    )
    op.create_index("ix_pilot_places_area", "pilot_places", ["area"])
    op.create_table(
        "place_hours",
        _place_key(),
        sa.Column("weekday", sa.SmallInteger, primary_key=True, autoincrement=False),
        sa.Column("open_minute", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("close_minute", sa.Integer, nullable=False),
        sa.Column("source_url", sa.Text, nullable=False),
        sa.Column("checked_on", sa.Date, nullable=False),
        sa.CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_place_hours_weekday"),
        sa.CheckConstraint(
            "open_minute BETWEEN 0 AND 1439 AND close_minute > open_minute "
            "AND close_minute <= open_minute + 1440",
            name="ck_place_hours_span",
        ),
    )
    op.create_table(
        "place_dish_exclusions",
        _place_key(),
        sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), primary_key=True),
        sa.Column("meal_type", sa.String(20), primary_key=True),
        sa.CheckConstraint(
            "meal_type IN ('lunch', 'dinner')", name="ck_place_dish_exclusions_meal_type"
        ),
    )

    op.add_column(
        "meal_schedules",
        sa.Column("price_limit_cents", sa.Integer, nullable=True, server_default="2500"),
    )
    op.create_check_constraint(
        "ck_meal_schedules_price_limit",
        "meal_schedules",
        "price_limit_cents BETWEEN 100 AND 100000",
    )

    op.add_column("suggestion_sessions", sa.Column("area", sa.String(100), nullable=True))
    op.add_column(
        "suggestion_sessions", sa.Column("price_limit_override_cents", sa.Integer, nullable=True)
    )
    op.add_column("suggestion_sessions", sa.Column("nothing_fits", postgresql.JSONB, nullable=True))

    op.alter_column("proposals", "cuisine_id", nullable=True)
    op.add_column(
        "proposals", sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=True)
    )
    op.add_column(
        "proposals",
        sa.Column(
            "offering_id",
            UUID,
            sa.ForeignKey("dish_offerings.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("proposals", sa.Column("pick_kind", sa.String(20), nullable=True))
    op.add_column(
        "proposals", sa.Column("superseded_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("proposals", sa.Column("superseded_reason", sa.String(30), nullable=True))
    op.create_index("ix_proposals_offering_id", "proposals", ["offering_id"])
    op.create_check_constraint(
        "ck_proposals_restaurant_or_dish",
        "proposals",
        "(dish_id IS NULL) = (pick_kind IS NULL) AND (dish_id IS NULL) <> (cuisine_id IS NULL)",
    )
    op.create_check_constraint(
        "ck_proposals_pick_kind",
        "proposals",
        "pick_kind IN ('familiar', 'adjacent', 'broader', 'well_known')",
    )
    op.create_check_constraint(
        "ck_proposals_superseded",
        "proposals",
        "(superseded_at IS NULL) = (superseded_reason IS NULL) AND superseded_reason IN "
        "('unpublished', 'closed', 'limits_changed', 'price_changed', 'place_removed')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM suggestion_sessions WHERE area IS NOT NULL")
    for name in ("superseded", "pick_kind", "restaurant_or_dish"):
        op.drop_constraint(f"ck_proposals_{name}", "proposals")
    op.drop_index("ix_proposals_offering_id", "proposals")
    for column in ("superseded_reason", "superseded_at", "pick_kind", "offering_id", "dish_id"):
        op.drop_column("proposals", column)
    op.alter_column("proposals", "cuisine_id", nullable=False)
    for column in ("nothing_fits", "price_limit_override_cents", "area"):
        op.drop_column("suggestion_sessions", column)
    op.drop_constraint("ck_meal_schedules_price_limit", "meal_schedules")
    op.drop_column("meal_schedules", "price_limit_cents")
    for table in (
        "place_dish_exclusions",
        "place_hours",
        "pilot_places",
        "user_loved_dishes",
        "user_food_limits",
    ):
        op.drop_table(table)
