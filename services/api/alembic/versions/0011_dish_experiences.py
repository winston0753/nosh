"""Add after-meal answers and the owner's look at a paused dish (D038, D064, D068).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-24

Changes
-------
- ``dish_experiences``: the first answer after a dish pick with a Go.
- ``dish_experience_events``: later answers, append-only.
- ``dish_offerings.pause_reviewed_at``: when the owner last looked at a dish that
  two people did not enjoy.

Additive: no restaurant history changes (D036).  Migration 0002's default
privileges keep the new tables from the Supabase Data API.

Downgrade
---------
Drops both tables and the column with everything in them.  Nothing else depends
on them.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
_ANSWER = (
    "outcome IN ('ate_pick', 'ate_other', 'didnt_go') "
    "AND (outcome <> 'ate_pick' OR (dish_id IS NOT NULL AND dish_name IS NULL)) "
    "AND (outcome <> 'ate_other' OR (dish_id IS NULL) <> (dish_name IS NULL)) "
    "AND (outcome <> 'didnt_go' OR (dish_id IS NULL AND dish_name IS NULL)) "
    "AND (NOT was_pinned OR dish_id IS NOT NULL)"
)


def _answer_columns() -> list[sa.Column[object]]:
    return [
        sa.Column("outcome", sa.String(20), nullable=False),
        sa.Column("dish_id", sa.Integer, sa.ForeignKey("dishes.id"), nullable=True),
        sa.Column("dish_name", sa.String(120), nullable=True),
        sa.Column("was_pinned", sa.Boolean, nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("clock_timestamp()"),
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "dish_experiences",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("user_id", UUID, nullable=False),
        sa.Column(
            "proposal_id", UUID, sa.ForeignKey("proposals.id", ondelete="CASCADE"), nullable=False
        ),
        *_answer_columns(),
        sa.UniqueConstraint("proposal_id", name="uq_dish_experiences_proposal_id"),
        sa.CheckConstraint(_ANSWER, name="ck_dish_experiences_answer"),
    )
    op.create_index("ix_dish_experiences_user_id", "dish_experiences", ["user_id"])
    op.create_table(
        "dish_experience_events",
        sa.Column("id", UUID, primary_key=True),
        sa.Column(
            "experience_id",
            UUID,
            sa.ForeignKey("dish_experiences.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sequence", sa.Integer, nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        *_answer_columns(),
        sa.Column("enjoyment_answered", sa.Boolean, nullable=False),
        sa.Column("enjoyed", sa.Boolean, nullable=True),
        sa.Column("client_key", UUID, nullable=True),
        sa.UniqueConstraint("experience_id", "sequence", name="uq_dish_experience_events_sequence"),
        sa.UniqueConstraint(
            "experience_id", "client_key", name="uq_dish_experience_events_client_key"
        ),
        sa.CheckConstraint(_ANSWER, name="ck_dish_experience_events_answer"),
        sa.CheckConstraint(
            "kind IN ('enjoyment', 'correction') "
            "AND (kind = 'correction') = (client_key IS NOT NULL)",
            name="ck_dish_experience_events_kind",
        ),
        sa.CheckConstraint(
            "(enjoyed IS NULL OR enjoyment_answered) "
            "AND enjoyment_answered = (outcome <> 'didnt_go')",
            name="ck_dish_experience_events_enjoyment",
        ),
    )
    op.add_column(
        "dish_offerings",
        sa.Column("pause_reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("dish_offerings", "pause_reviewed_at")
    op.drop_table("dish_experience_events")
    op.drop_table("dish_experiences")
