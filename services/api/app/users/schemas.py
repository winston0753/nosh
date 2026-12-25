from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt

from app.catalog.schemas import DishSummary
from app.recommendations.food_limits import FoodLimit

# The database's integer.
DishId = Annotated[StrictInt, Field(ge=1, le=2**31 - 1)]


class ProfileResponse(BaseModel):
    user_id: uuid.UUID
    display_name: str | None
    onboarding_state: str
    created_at: datetime

    model_config = {"from_attributes": True}


class OnboardingUpdate(BaseModel):
    """Full replacement (idempotent PUT).  Skipping is empty lists, completed."""

    food_limits: list[FoodLimit]
    loved_dish_ids: Annotated[list[DishId], Field(max_length=50)]
    # False later on, when editing the answers, does not undo a completed onboarding.
    completed: bool


class OnboardingResponse(BaseModel):
    state: Literal["pending", "complete"]
    food_limits: list[FoodLimit]
    loved_dishes: list[DishSummary]
