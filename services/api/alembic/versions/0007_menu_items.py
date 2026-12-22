"""Add menu items from outside sources (D034).

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-22

Changes
-------
- New ``menu_items``: one line of a source's menu for one branch.  The branch
  is the existing ``places`` row, reached through ``place_sources``.  Every row
  carries its source, retrieval time and expiry.
- ``dish_id`` and ``match_tier`` are an unreviewed, generated catalog match.
  They are not a published offering; no ``dish_offering`` table is added.

Only a new table: no existing table or row changes (D036).  The migration loads
nothing; ``jobs/load_menus`` does that.

Downgrade
---------
Drops ``menu_items`` and everything in it.  Branches that ``jobs/load_menus``
registered stay in ``places`` and ``place_sources``, so to remove those too, run
``jobs.load_menus.purge`` before downgrading.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "menu_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "place_source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("place_sources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source", sa.String(100), nullable=False),
        sa.Column("provider_item_id", sa.String(255), nullable=True),
        sa.Column("section", sa.Text, nullable=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("price_cents", sa.Integer, nullable=True),
        sa.Column("source_url", sa.Text, nullable=True),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=True),
        sa.Column("match_tier", sa.String(50), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_menu_items_name"),
        sa.CheckConstraint("price_cents > 0", name="ck_menu_items_price_cents"),
        sa.CheckConstraint("expires_at > retrieved_at", name="ck_menu_items_expires_at"),
        sa.CheckConstraint(
            "(dish_id IS NULL) = (match_tier IS NULL)", name="ck_menu_items_match_tier"
        ),
    )
    op.create_index("ix_menu_items_place_source_id", "menu_items", ["place_source_id"])
    op.create_index("ix_menu_items_dish_id", "menu_items", ["dish_id"])


def downgrade() -> None:
    op.drop_table("menu_items")
