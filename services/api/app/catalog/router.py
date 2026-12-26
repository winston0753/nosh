from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser
from app.catalog import browsing
from app.catalog.schemas import DishList, DishSummary
from app.core.database import get_db
from app.core.text import NO_NUL

router = APIRouter(tags=["dishes"])

SearchText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=2, max_length=80, pattern=NO_NUL),
    Query(),
]


@router.get("/onboarding/dishes", response_model=DishList)
async def list_onboarding_dishes(
    current_user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    db: AsyncSession = Depends(get_db),
) -> DishList:
    dishes = await browsing.list_well_known_dishes(db, limit)
    return DishList(dishes=[DishSummary.of(dish) for dish in dishes])


@router.get("/dishes/search", response_model=DishList)
async def search_dishes(
    current_user: CurrentUser,
    q: SearchText,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    db: AsyncSession = Depends(get_db),
) -> DishList:
    dishes = await browsing.search_dishes(db, q, limit)
    return DishList(dishes=[DishSummary.of(dish) for dish in dishes])
