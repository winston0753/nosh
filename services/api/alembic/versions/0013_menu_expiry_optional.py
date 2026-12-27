"""Menu items have no time limit unless a source's terms set one (D076).

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-26

Changes
-------
- ``menu_items.expires_at`` may be NULL, which means no time limit.
- Every stored expiry is cleared.  All of them were the loader's 30-day
  placeholder; no source has stated a term.

The column is dropped and added again instead of updated, because an update
rewrites every row and could nearly double the table on a small database.  The
new column is empty and keeps the grants of its table (migration 0002).

A server older than this change treats an empty expiry as expired, so on this
schema it suggests no dishes.  That lasts seconds during a deploy; a rollback of
the code alone is not usable.  Roll forward instead.

Downgrade
---------
A line with no expiry gets 30 days from its retrieval, the old placeholder.  Lines
older than that then leave the published index at once.  This rewrites those rows, so the
table can need about its own size again.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The check constraint goes with its column.
    op.drop_column("menu_items", "expires_at")
    op.add_column("menu_items", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_menu_items_expires_at", "menu_items", "expires_at > retrieved_at"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE menu_items SET expires_at = retrieved_at + interval '30 days' "
        "WHERE expires_at IS NULL"
    )
    op.alter_column("menu_items", "expires_at", nullable=False)
