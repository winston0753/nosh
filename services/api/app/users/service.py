from __future__ import annotations

import uuid

from sqlalchemy import Table, delete, func, select, union
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.admin import (
    IdentityAdmin,
    IdentityAdminUnavailableError,
    IdentityDeletionError,
    account_deletion_unavailable,
)
from app.catalog.models import Dish
from app.catalog.schemas import DishSummary
from app.catalog.service import resolve_dish_ids
from app.core.database import Base
from app.core.errors import NoshError, ValidationFailedError
from app.recommendations.food_limits import FOOD_LIMITS, FoodLimit
from app.users.models import Profile, UserFoodLimit, UserLovedDish
from app.users.schemas import OnboardingResponse, OnboardingUpdate


async def get_or_create_profile(db: AsyncSession, user_id: uuid.UUID) -> Profile:
    profile = await db.get(Profile, user_id)
    if profile is None:
        # Another request may be adding it, such as one that takes ``lock_user``.
        await db.execute(pg_insert(Profile).values(user_id=user_id).on_conflict_do_nothing())
        await db.commit()
        profile = await db.get_one(Profile, user_id)
    return profile


async def lock_user(db: AsyncSession, user_id: uuid.UUID) -> Profile:
    """Make a user's simultaneous requests take turns until the transaction ends.

    Locks the profile row, adding it if needed.  Take this lock before a row lock on
    the user's meal schedule or a session, never after one.
    """
    while True:
        await db.execute(pg_insert(Profile).values(user_id=user_id).on_conflict_do_nothing())
        profile = await db.scalar(
            select(Profile)
            .where(Profile.user_id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if profile is not None:  # Else it was deleted while this waited for the lock.
            return profile


async def get_food_limits(db: AsyncSession, user_id: uuid.UUID) -> list[FoodLimit]:
    stored = set(
        await db.scalars(select(UserFoodLimit.food_limit).where(UserFoodLimit.user_id == user_id))
    )
    return [limit for limit in FOOD_LIMITS if limit in stored]


async def get_loved_dish_ids(db: AsyncSession, user_id: uuid.UUID) -> list[int]:
    """The user's pins, oldest first, as the dishes they are now after any merge."""
    pinned = (
        await db.scalars(
            select(UserLovedDish.dish_id)
            .where(UserLovedDish.user_id == user_id)
            .order_by(UserLovedDish.created_at, UserLovedDish.dish_id)
        )
    ).all()
    current = await resolve_dish_ids(db, pinned)
    return list(dict.fromkeys(current[dish_id] for dish_id in pinned))


async def get_onboarding(db: AsyncSession, user_id: uuid.UUID) -> OnboardingResponse:
    state = await db.scalar(select(Profile.onboarding_state).where(Profile.user_id == user_id))
    dish_ids = await get_loved_dish_ids(db, user_id)
    dishes = {dish.id: dish for dish in await db.scalars(select(Dish).where(Dish.id.in_(dish_ids)))}
    return OnboardingResponse(
        state="complete" if state == "complete" else "pending",
        food_limits=await get_food_limits(db, user_id),
        loved_dishes=[DishSummary.of(dishes[dish_id]) for dish_id in dish_ids],
    )


async def replace_onboarding(
    db: AsyncSession, user_id: uuid.UUID, body: OnboardingUpdate
) -> OnboardingResponse:
    """Replace the user's food limits and pins.  Repeating it changes nothing.

    ``lock_user`` makes the stored answers always those of one request.
    """
    current = await resolve_dish_ids(db, body.loved_dish_ids)
    unknown = sorted(set(body.loved_dish_ids) - current.keys())
    if unknown:
        raise ValidationFailedError(
            f"Not in the catalog: {', '.join(map(str, unknown))}", field="loved_dish_ids"
        )
    profile = await lock_user(db, user_id)
    if body.completed:
        profile.onboarding_state = "complete"

    limits, dish_ids = set(body.food_limits), set(current.values())
    await db.execute(
        delete(UserFoodLimit).where(
            UserFoodLimit.user_id == user_id, UserFoodLimit.food_limit.not_in(limits)
        )
    )
    await db.execute(
        delete(UserLovedDish).where(
            UserLovedDish.user_id == user_id, UserLovedDish.dish_id.not_in(dish_ids)
        )
    )
    if limits:
        await db.execute(
            pg_insert(UserFoodLimit)
            .values([{"user_id": user_id, "food_limit": limit} for limit in sorted(limits)])
            .on_conflict_do_nothing()
        )
    if dish_ids:
        await db.execute(
            pg_insert(UserLovedDish)
            .values([{"user_id": user_id, "dish_id": dish_id} for dish_id in sorted(dish_ids)])
            .on_conflict_do_nothing()
        )
    await db.commit()
    return await get_onboarding(db, user_id)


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


async def delete_user_after_pilot(
    db: AsyncSession, user_id: uuid.UUID, identity_admin: IdentityAdmin | None
) -> bool:
    """Delete the user's product data and then the sign-in identity, as the pilot is over.

    Returns whether the identity is gone.  Unlike ``delete_account`` it does not fail
    closed (D079): without ``identity_admin``, or when Supabase refuses, the product
    data goes all the same.  An empty profile then stays, because the user's ID is the
    only way a later run can find the identity that is left.
    """
    await _delete_rows(db, user_id)
    await db.execute(pg_insert(Profile).values(user_id=user_id).on_conflict_do_nothing())
    await db.commit()
    if identity_admin is None:
        return False
    try:
        await identity_admin.delete_identity(user_id)
    except IdentityDeletionError:
        return False
    await delete_product_data(db, user_id)
    return True


def _personal_tables() -> list[Table]:
    """Every table whose rows name their user, so that a new one is never forgotten."""
    from app.meals import models as _meals  # noqa: F401
    from app.notifications import models as _notifications  # noqa: F401
    from app.places import models as _places  # noqa: F401
    from app.schedules import models as _schedules  # noqa: F401
    from app.suggestions import models as _suggestions  # noqa: F401
    from app.visits import models as _visits  # noqa: F401

    return [table for table in Base.metadata.sorted_tables if "user_id" in table.c]


async def list_user_ids(db: AsyncSession) -> list[uuid.UUID]:
    """Everyone with a profile or any other row of their own."""
    return sorted(
        await db.scalars(union(*(select(table.c.user_id) for table in _personal_tables())))
    )


async def count_personal_rows(db: AsyncSession) -> dict[str, int]:
    """Rows per table that names its users."""
    return {
        table.name: (await db.execute(select(func.count()).select_from(table))).scalar_one()
        for table in _personal_tables()
    }


async def delete_product_data(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Hard-delete all user-owned data, and commit.

    The sign-in identity stays; delete_account removes it too.
    """
    await _delete_rows(db, user_id)
    await db.commit()


async def _delete_rows(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Delete all user-owned rows in dependency order.  Does not commit.

    Deletion order matters:
      1. visits — references proposals (FK ON DELETE SET NULL since migration
         0003, so this is now safe regardless of order, but explicit first is
         clearer and avoids relying on the SET NULL timing).
      2. notification_deliveries — references suggestion_sessions (ON DELETE
         SET NULL), but references user_id directly; delete explicitly.
      3. suggestion_sessions — cascades:
           suggestion_sessions → proposals → proposal_responses
                                           → dish_experiences → dish_experience_events
      3b. meal_schedules, user_food_limits, user_loved_dishes — no cascades.
      4. user_place_states — no cascades.
      5. device_tokens — no cascades.
      6. profiles — must be last (FK target for Supabase Auth; or simply last
         to avoid orphan cleanup issues).
    """
    from app.notifications.models import DeviceToken, NotificationDelivery
    from app.places.models import UserPlaceState
    from app.schedules.models import MealSchedule
    from app.suggestions.models import SuggestionSession
    from app.visits.models import Visit

    # The order of ``lock_user``, so this cannot deadlock with a dish pick.
    await db.execute(select(Profile.user_id).where(Profile.user_id == user_id).with_for_update())

    # 1. Visits first (references proposals, which will cascade-delete later).
    await db.execute(delete(Visit).where(Visit.user_id == user_id))

    # 2. Notification deliveries (not covered by any cascade).
    await db.execute(delete(NotificationDelivery).where(NotificationDelivery.user_id == user_id))

    # 3. Sessions (cascades → proposals → responses and meals), then what the user set.
    await db.execute(delete(SuggestionSession).where(SuggestionSession.user_id == user_id))
    await db.execute(delete(MealSchedule).where(MealSchedule.user_id == user_id))
    await db.execute(delete(UserFoodLimit).where(UserFoodLimit.user_id == user_id))
    await db.execute(delete(UserLovedDish).where(UserLovedDish.user_id == user_id))

    # 4. Place states.
    await db.execute(delete(UserPlaceState).where(UserPlaceState.user_id == user_id))

    # 5. Device tokens.
    await db.execute(delete(DeviceToken).where(DeviceToken.user_id == user_id))

    # 6. Profile last.
    await db.execute(delete(Profile).where(Profile.user_id == user_id))
