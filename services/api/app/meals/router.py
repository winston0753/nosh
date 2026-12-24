from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser
from app.catalog.schemas import DishList, DishSummary
from app.core.database import get_db
from app.meals import schemas, service

router = APIRouter(tags=["meals"])


@router.post(
    "/meals",
    response_model=schemas.MealResponse,
    status_code=201,
    responses={
        200: {
            "model": schemas.MealResponse,
            "description": "Already answered. The stored meal, unchanged",
        }
    },
)
async def confirm_meal(
    body: schemas.MealCreate,
    current_user: CurrentUser,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> schemas.MealResponse:
    """Say what was eaten after a Go.  The first answer stays; corrections have their own route."""
    meal, is_first = await service.confirm_meal(db, current_user, body)
    if not is_first:
        response.status_code = 200
    return meal


@router.post("/meals/{meal_id}/enjoyment", response_model=schemas.MealResponse)
async def answer_enjoyment(
    meal_id: uuid.UUID,
    body: schemas.Enjoyment,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> schemas.MealResponse:
    return await service.answer_enjoyment(db, current_user, meal_id, body.enjoyed)


@router.post("/meals/{meal_id}/corrections", response_model=schemas.MealResponse)
async def correct_meal(
    meal_id: uuid.UUID,
    body: schemas.Correction,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> schemas.MealResponse:
    return await service.correct_meal(db, current_user, meal_id, body)


@router.get("/meals", response_model=list[schemas.MealResponse])
async def list_meals(
    current_user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
) -> list[schemas.MealResponse]:
    return await service.list_meals(db, current_user, limit=limit, cursor=cursor)


@router.get("/meals/pending", response_model=list[schemas.PendingMeal])
async def list_pending_meals(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[schemas.PendingMeal]:
    return await service.list_pending(db, current_user)


@router.get("/meals/options", response_model=DishList)
async def list_other_dishes(
    proposal_id: uuid.UUID,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> DishList:
    dishes = await service.list_other_dishes(db, current_user, proposal_id)
    return DishList(dishes=[DishSummary.of(dish) for dish in dishes])
