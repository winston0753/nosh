"""Add the exact point and chain marks, and two more superseded reasons (D072).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-25

Changes
-------
- ``pilot_places.exact_point``: ``places.location`` is the restaurant's own address,
  so a phone may measure the way to it.
- ``pilot_places.is_chain``: the policy puts independent restaurants first.
- ``proposals.superseded_reason`` may be ``area_changed``: the user moved to
  another area, or ``closer_pick``: on the day itself the phone chose another dish
  than the one picked before that day.

Additive.  Existing rows get false.  New columns keep the grants of their table
(migration 0002).

Downgrade
---------
Drops both columns.  Both reasons become ``place_removed``, the nearest reason the
old schema knows.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_REASONS = ("unpublished", "closed", "limits_changed", "price_changed", "place_removed")


def _replace_reasons(*reasons: str) -> None:
    op.drop_constraint("ck_proposals_superseded", "proposals")
    listed = ", ".join(f"'{reason}'" for reason in reasons)
    op.create_check_constraint(
        "ck_proposals_superseded",
        "proposals",
        "(superseded_at IS NULL) = (superseded_reason IS NULL) "
        f"AND superseded_reason IN ({listed})",
    )


def upgrade() -> None:
    for column in ("exact_point", "is_chain"):
        op.add_column(
            "pilot_places",
            sa.Column(column, sa.Boolean, nullable=False, server_default=sa.false()),
        )
    _replace_reasons(*_REASONS, "area_changed", "closer_pick")


def downgrade() -> None:
    op.execute(
        "UPDATE proposals SET superseded_reason = 'place_removed' "
        "WHERE superseded_reason IN ('area_changed', 'closer_pick')"
    )
    _replace_reasons(*_REASONS)
    for column in ("is_chain", "exact_point"):
        op.drop_column("pilot_places", column)
