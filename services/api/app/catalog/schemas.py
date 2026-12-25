from __future__ import annotations

from typing import Self

from pydantic import BaseModel

from app.catalog.models import Dish
from app.catalog.regions import REGIONS


class DishSummary(BaseModel):
    id: int
    name: str
    home_country: str
    region: str
    description: str
    # 1 (most US diners know it) to 4 (few do)
    us_familiarity: int

    @classmethod
    def of(cls, dish: Dish) -> Self:
        return cls(
            id=dish.id,
            name=dish.name,
            home_country=dish.home_country,
            region=REGIONS[dish.home_country],
            description=dish.description,
            us_familiarity=dish.us_familiarity,
        )


class DishList(BaseModel):
    dishes: list[DishSummary]
