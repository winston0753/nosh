"""Remember the pilot's end date, to delete everyone's data after it (D079).

Revision ID: 0015
Revises: 0014
Create Date: 2027-01-02

Changes
-------
- Adds ``pilot_retention``, empty.  It gets one row when PILOT_END_DATE is set: the
  date, when the server first saw it, the counts of the last deletion, and the host of
  the Supabase project that is known to be the right one.  It holds no personal data.

Downgrade
---------
Drops the table.  After upgrading again the week's notice starts anew.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "pilot_retention",
        sa.Column("id", sa.SmallInteger(), primary_key=True, autoincrement=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_run_users", sa.Integer(), nullable=True),
        sa.Column("last_run_identities_deleted", sa.Integer(), nullable=True),
        sa.Column("last_run_identities_not_found", sa.Integer(), nullable=True),
        sa.Column("last_run_identities_left", sa.Integer(), nullable=True),
        sa.Column("last_run_failed", sa.Integer(), nullable=True),
        sa.Column("confirmed_supabase_host", sa.Text(), nullable=True),
        sa.CheckConstraint("id = 1", name="ck_pilot_retention_one_row"),
    )


def downgrade() -> None:
    op.drop_table("pilot_retention")
