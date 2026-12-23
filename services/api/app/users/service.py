from __future__ import annotations

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.admin import (
    IdentityAdmin,
    IdentityAdminUnavailableError,
    IdentityDeletionError,
    account_deletion_unavailable,
)
from app.core.errors import NoshError
from app.users.models import Profile


async def get_or_create_profile(db: AsyncSession, user_id: uuid.UUID) -> Profile:
    result = await db.execute(select(Profile).where(Profile.user_id == user_id))
    profile = result.scalar_one_or_none()
    if profile is None:
        profile = Profile(user_id=user_id)
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return profile


async def delete_account(
    db: AsyncSession, user_id: uuid.UUID, identity_admin: IdentityAdmin
) -> None:
    """Delete the user's product data, then the sign-in identity (D061).

    The order is deliberate.  Product data goes first and is committed, because
    a user whose identity is gone could never sign in again to remove what was
    left.  If the identity then cannot be deleted, the user can still sign in
    and repeat the request.  Both steps succeed when there is nothing left to
    delete, so repeats and concurrent duplicates are safe.

    A read-only check of the admin access comes before both, so a wrong key or
    an unreachable Supabase Auth deletes nothing.
    """
    try:
        await identity_admin.check_access(user_id)
    except IdentityAdminUnavailableError as exc:
        raise account_deletion_unavailable() from exc
    await delete_product_data(db, user_id)
    try:
        await identity_admin.delete_identity(user_id)
    except IdentityDeletionError as exc:
        raise NoshError(
            code="identity_deletion_failed",
            message="Your Nosh data was deleted, but your sign-in was not. Please try again.",
            status_code=502,
        ) from exc


async def delete_product_data(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Hard-delete all user-owned data in dependency order.

    Deletion order matters:
      1. visits — references proposals (FK ON DELETE SET NULL since migration
         0003, so this is now safe regardless of order, but explicit first is
         clearer and avoids relying on the SET NULL timing).
      2. notification_deliveries — references suggestion_sessions (ON DELETE
         SET NULL), but references user_id directly; delete explicitly.
      3. suggestion_sessions — cascades:
           suggestion_sessions → proposals → proposal_responses
      3b. meal_schedules — no cascades.
      4. user_place_states — no cascades.
      5. device_tokens — no cascades.
      6. profiles — must be last (FK target for Supabase Auth; or simply last
         to avoid orphan cleanup issues).

    The sign-in identity stays; delete_account removes it too.
    """
    from app.notifications.models import DeviceToken, NotificationDelivery
    from app.places.models import UserPlaceState
    from app.schedules.models import MealSchedule
    from app.suggestions.models import SuggestionSession
    from app.visits.models import Visit

    # 1. Visits first (references proposals, which will cascade-delete later).
    await db.execute(delete(Visit).where(Visit.user_id == user_id))

    # 2. Notification deliveries (not covered by any cascade).
    await db.execute(delete(NotificationDelivery).where(NotificationDelivery.user_id == user_id))

    # 3. Sessions (cascades → proposals → responses), then the schedule.
    await db.execute(delete(SuggestionSession).where(SuggestionSession.user_id == user_id))
    await db.execute(delete(MealSchedule).where(MealSchedule.user_id == user_id))

    # 4. Place states.
    await db.execute(delete(UserPlaceState).where(UserPlaceState.user_id == user_id))

    # 5. Device tokens.
    await db.execute(delete(DeviceToken).where(DeviceToken.user_id == user_id))

    # 6. Profile last.
    await db.execute(delete(Profile).where(Profile.user_id == user_id))

    await db.commit()
