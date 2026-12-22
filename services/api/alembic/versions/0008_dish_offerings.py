"""Add dish offerings, their evidence and the owner's questions (D034, D054).

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-22

Changes
-------
- ``dish_offerings``: one dish at one branch (an existing ``places`` row), its
  review and when it was published.
- ``offering_evidence``: the menu line behind an offering, and how the line was
  mapped.  A row goes when its menu line goes.
- ``menu_questions``: what a kind of dish means at one restaurant, asked once.

Only new tables: no existing table or row changes (D036).  The migration maps
and publishes nothing; ``jobs/map_menus`` and ``jobs/review_offerings`` do that.

Downgrade
---------
Drops the three tables, with every review and answer in them.  Offerings can be
mapped again from ``menu_items``; the owner's reviews and answers cannot.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)


def _now(name: str) -> sa.Column[object]:
    return sa.Column(
        name, sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
    )


def upgrade() -> None:
    op.create_table(
        "dish_offerings",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("place_id", UUID, sa.ForeignKey("places.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_lines", postgresql.ARRAY(sa.Text), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        _now("created_at"),
        _now("updated_at"),
        sa.UniqueConstraint("place_id", "dish_id", name="uq_dish_offerings_place_dish"),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')", name="ck_dish_offerings_status"
        ),
        sa.CheckConstraint(
            "(status = 'pending') = (reviewed_at IS NULL) "
            "AND (reviewed_at IS NULL) = (reviewed_lines IS NULL)",
            name="ck_dish_offerings_reviewed",
        ),
        sa.CheckConstraint(
            "published_at IS NULL OR status = 'approved'", name="ck_dish_offerings_published"
        ),
    )
    op.create_index("ix_dish_offerings_dish_id", "dish_offerings", ["dish_id"])

    op.create_table(
        "offering_evidence",
        sa.Column(
            "menu_item_id",
            UUID,
            sa.ForeignKey("menu_items.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "offering_id",
            UUID,
            sa.ForeignKey("dish_offerings.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("method", sa.String(30), nullable=False),
        sa.Column("line_key", sa.Text, nullable=False),
        sa.Column("protein", sa.Text, nullable=True),
        sa.CheckConstraint(
            "method IN ('name', 'alias', 'description', 'inferred_from_cuisine', 'owner')",
            name="ck_offering_evidence_method",
        ),
    )
    op.create_index("ix_offering_evidence_offering_id", "offering_evidence", ["offering_id"])

    op.create_table(
        "menu_questions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("place_id", UUID, sa.ForeignKey("places.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("candidate_dish_ids", postgresql.ARRAY(sa.Integer), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=True),
        _now("created_at"),
        sa.UniqueConstraint("place_id", "kind", name="uq_menu_questions_place_kind"),
        sa.CheckConstraint(
            "dish_id IS NULL OR answered_at IS NOT NULL", name="ck_menu_questions_answer"
        ),
    )


def downgrade() -> None:
    op.drop_table("menu_questions")
    op.drop_table("offering_evidence")
    op.drop_table("dish_offerings")
