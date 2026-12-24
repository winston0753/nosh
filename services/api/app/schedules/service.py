from __future__ import annotations

import uuid

from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationFailedError
from app.schedules.models import MealSchedule
from app.schedules.schemas import (
    MealPlan,
    MealScheduleResponse,
    MealScheduleUpdate,
)
from app.schedules.validation import windows_overlap

# Columns a schedule update may change; a change to any of them bumps version.
_PLAN_FIELDS = (
    "enabled",
    "local_window_start",
    "local_window_end",
    "time_zone",
    "active_days",
    "price_ceiling",
    "price_limit_cents",
    "notifications_enabled",
)


async def get_meal_schedule(db: AsyncSession, user_id: uuid.UUID) -> MealScheduleResponse:
    result = await db.execute(
        select(MealSchedule)
        .where(MealSchedule.user_id == user_id)
        .order_by(MealSchedule.meal_type.desc())  # lunch before dinner
        .execution_options(populate_existing=True)
    )
    return MealScheduleResponse(
        meals=[MealPlan.model_validate(row) for row in result.scalars().all()]
    )


async def replace_meal_schedule(
    db: AsyncSession, user_id: uuid.UUID, body: MealScheduleUpdate
) -> MealScheduleResponse:
    """Replace the user's schedule.  Idempotent: an identical PUT changes nothing.

    Each meal is upserted atomically; its version increases only when a stored
    value actually changes.  Meal types absent from the body are deleted.
    """
    enabled = [m for m in body.meals if m.enabled]
    for i, a in enumerate(enabled):
        for b in enabled[i + 1 :]:
            shared_days = set(a.active_days) & set(b.active_days)
            if shared_days and windows_overlap(
                a.local_window_start, a.local_window_end, b.local_window_start, b.local_window_end
            ):
                raise ValidationFailedError(
                    f"{a.meal_type} and {b.meal_type} windows overlap on a shared day",
                    field="meals",
                )

    table = MealSchedule.__table__
    for meal in body.meals:
        values = {
            "enabled": meal.enabled,
            "local_window_start": meal.local_window_start,
            "local_window_end": meal.local_window_end,
            "time_zone": body.time_zone,
            "active_days": meal.active_days,
            "price_ceiling": meal.price_ceiling,
            "price_limit_cents": meal.price_limit_cents,
            "notifications_enabled": meal.notifications_enabled,
        }
        stmt = pg_insert(MealSchedule).values(user_id=user_id, meal_type=meal.meal_type, **values)
        stmt = stmt.on_conflict_do_update(
            index_elements=[table.c.user_id, table.c.meal_type],
            set_={
                **{field: stmt.excluded[field] for field in _PLAN_FIELDS},
                "version": table.c.version + 1,
                "updated_at": func.now(),
            },
            where=tuple_(*(table.c[f] for f in _PLAN_FIELDS)).is_distinct_from(
                tuple_(*(stmt.excluded[f] for f in _PLAN_FIELDS))
            ),
        )
        await db.execute(stmt)

    kept = [m.meal_type for m in body.meals]
    await db.execute(
        delete(MealSchedule).where(
            MealSchedule.user_id == user_id, MealSchedule.meal_type.not_in(kept)
        )
    )
    await db.commit()
    return await get_meal_schedule(db, user_id)


async def lock_meal_plan(
    db: AsyncSession, user_id: uuid.UUID, meal_type: str
) -> MealSchedule | None:
    """Return the user's plan for ``meal_type`` with a row lock, or None.

    Session creation holds this lock so concurrent requests for the same meal
    window serialise and exactly one session is inserted.
    """
    result = await db.execute(
        select(MealSchedule)
        .where(MealSchedule.user_id == user_id, MealSchedule.meal_type == meal_type)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()
