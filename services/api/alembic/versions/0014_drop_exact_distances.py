"""Remove the exact distances stored with restaurant suggestions (D079).

Revision ID: 0014
Revises: 0013
Create Date: 2027-01-02

Changes
-------
- Removes ``distance_meters`` from every ``proposals.candidate_snapshot`` and from the
  snapshot of every entry in ``suggestion_sessions.candidate_queue``.

Data only; the schema stays as it is.  The stored scores also depend on the distance
and are left: the app has only ever sent its fixed placeholder point, so they say
nothing about a person.

A server older than this change runs on the result.  It shows 0.0 km for a restaurant
without a stored distance.  Until the new server takes over, the old one can still
write distances for a restaurant session opened in those seconds.  The new one drops
them from a queue it uses; a proposal already written keeps its own.

Downgrade
---------
Does nothing.  The distances are gone on purpose and cannot be restored.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "UPDATE proposals SET candidate_snapshot = candidate_snapshot - 'distance_meters' "
        "WHERE jsonb_typeof(candidate_snapshot) = 'object' "
        "AND jsonb_exists(candidate_snapshot, 'distance_meters')"
    )
    op.execute(
        "UPDATE suggestion_sessions SET candidate_queue = ("
        "SELECT jsonb_agg(CASE WHEN jsonb_typeof(entry -> 'snapshot') = 'object' "
        "THEN entry #- '{snapshot,distance_meters}' ELSE entry END ORDER BY position) "
        "FROM jsonb_array_elements(candidate_queue) WITH ORDINALITY AS queued (entry, position)) "
        "WHERE jsonb_typeof(candidate_queue) = 'array' "
        "AND jsonb_path_exists(candidate_queue, '$[*].snapshot.distance_meters')"
    )


def downgrade() -> None:
    pass
