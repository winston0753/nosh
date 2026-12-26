from __future__ import annotations

import unicodedata
import uuid
from datetime import datetime
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, Field, StrictBool, model_validator

from app.catalog.schemas import DishSummary
from app.meals.models import Outcome
from app.users.schemas import DishId


def _clean_name(value: str) -> str:
    categories = {unicodedata.category(char) for char in value if not char.isspace()}
    if any(unicodedata.category(char) in ("Cc", "Cs") for char in value):
        raise ValueError("Must not contain control characters or half an emoji")
    # The catalog writes a plain apostrophe; phones type a curly one.
    name = " ".join(unicodedata.normalize("NFC", value).replace("\u2019", "'").split())
    if not categories - {"Cf"} or len(name) > 120:
        raise ValueError("Must be 1 to 120 visible characters")
    return name


class Answer(BaseModel):
    """What the user ate.

    ``ate_other`` takes either ``dish_id`` or ``dish_name``, the user's own words.
    The other outcomes take neither.
    """

    outcome: Outcome
    dish_id: DishId | None = None
    dish_name: Annotated[str, AfterValidator(_clean_name)] | None = None

    @model_validator(mode="after")
    def _check_dish(self) -> Self:
        given = (self.dish_id is not None) + (self.dish_name is not None)
        if self.outcome == "ate_other" and given != 1:
            raise ValueError("ate_other needs either dish_id or dish_name")
        if self.outcome != "ate_other" and given:
            raise ValueError(f"{self.outcome} takes no dish")
        return self


class MealCreate(Answer):
    proposal_id: uuid.UUID


class Enjoyment(BaseModel):
    enjoyed: StrictBool | None = Field(description="null: the user skipped the question")


class Correction(Answer):
    """The whole answer again, as it should have been.  ``didnt_go`` takes the meal back."""

    key: uuid.UUID = Field(description="Made by the app. Repeating it changes nothing")
    enjoyed: StrictBool | None = Field(description="null: skipped, or nothing was eaten")

    @model_validator(mode="after")
    def _check_enjoyed(self) -> Self:
        if self.outcome == "didnt_go" and self.enjoyed is not None:
            raise ValueError("didnt_go takes no enjoyed")
        return self


class MealResponse(BaseModel):
    id: uuid.UUID
    proposal_id: uuid.UUID
    session_id: uuid.UUID
    meal_window_key: str
    place_id: uuid.UUID
    place_name: str
    outcome: Outcome
    dish: DishSummary | None = Field(description="null for a dish that is not in the catalog")
    dish_name: str | None = Field(description="The words to show; null for didnt_go")
    enjoyment_answered: bool
    enjoyed: bool | None
    is_new: bool
    is_first_pick: bool
    corrected: bool
    confirmed_at: datetime


class PendingMeal(BaseModel):
    session_id: uuid.UUID
    proposal_id: uuid.UUID
    meal_window_key: str
    place_id: uuid.UUID
    place_name: str
    address: str | None
    dish: DishSummary
