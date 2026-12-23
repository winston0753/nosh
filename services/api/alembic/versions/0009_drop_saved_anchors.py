"""Remove the saved Home/Work points (D061).

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-23

Changes
-------
- Drops ``saved_anchors``, and with it every exact Home and Work point stored.
  The points are not coarsened: the size of the planned coarse cell (D035) is
  not decided.

``suggestion_sessions.anchor_source`` keeps the word ``home`` or ``work`` on
sessions made before this; it holds no coordinate.  No restaurant history
changes (D036).

Downgrade
---------
Recreates the table empty.  The points are gone on purpose and cannot be
restored from the database.
"""

from __future__ import annotations

from collections.abc import Sequence

import geoalchemy2
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("saved_anchors")


def downgrade() -> None:
    op.create_table(
        "saved_anchors",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("kind", sa.String(20), primary_key=True),
        sa.Column(
            "location", geoalchemy2.Geography(geometry_type="POINT", srid=4326), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("kind IN ('home', 'work')", name="ck_saved_anchors_kind"),
    )
