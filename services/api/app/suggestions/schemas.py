from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, ValidationInfo, field_validator

from app.core.text import NO_NUL
from app.recommendations.dish_policy import Blocker, Kind
from app.schedules.schemas import PriceLimitCents


class Coordinate(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class SessionCreateRequest(BaseModel):
    """Open (or fetch) the session for one meal window.

    Send either ``area`` or ``location``.  ``area`` is the name of a pilot area and
    gives dishes.  ``location`` gives restaurants, as before dishes existed: it
    is the device's foreground location, transient: never logged or stored. Only the
    centre of a coarse grid cell around it is used.

    Once a session exists, later requests for the same window return it, whichever
    they send.  One that suggests dishes is checked first: an unanswered pick that
    can no longer be eaten is replaced, and a session that found nothing looks again.
    Another ``area`` moves it there, until Go or Not today ends it.
    If the meal was since removed from the schedule or turned off, it is returned as it is.
    """

    meal_window_key: str = Field(
        description="YYYY-MM-DD#meal_type, e.g. 2026-10-12#lunch",
        pattern=r"^\d{4}-\d{2}-\d{2}#(lunch|dinner)$",
    )
    location: Coordinate | None = None
    area: str | None = Field(default=None, min_length=1, max_length=100, pattern=NO_NUL)
    offering_id: uuid.UUID | None = Field(
        default=None,
        description="One of the options, to be the pick. Ignored when it is not among them now, "
        "or when a pick is open already.",
    )
    repick: bool = Field(
        default=False,
        description="On the day of the meal, let `offering_id` replace an open pick that was made "
        "before that day. Only while nothing in the session was answered",
    )


class OptionsRequest(BaseModel):
    """Ask what the next dish pick could be, so that the phone can choose by distance.

    The phone sends an area's name, never its position.
    """

    meal_window_key: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}#(lunch|dinner)$")
    area: str = Field(min_length=1, max_length=100, pattern=NO_NUL)
    nearby: bool = Field(
        default=False, description="Add places with an exact point in the areas around"
    )
    after_another: bool = Field(
        default=False,
        description="With a pick open, list what could follow an Another on it instead of nothing",
    )
    repick: bool = Field(
        default=False,
        description="List what opening the session with `repick` could choose, as if there were no "
        "open pick. Without effect when the open pick may not be replaced",
    )
    price_limit_cents: PriceLimitCents | None = Field(
        default=None,
        description="List what a price raise to this amount would give. Must be higher than the "
        "limit in force",
    )

    @field_validator("repick")
    @classmethod
    def _one_question(cls, value: bool, info: ValidationInfo) -> bool:
        if value and info.data.get("after_another"):
            raise ValueError("Send either after_another or repick")
        return value


class Option(BaseModel):
    offering_id: uuid.UUID
    place_id: uuid.UUID
    place_name: str
    area: str
    dish_id: int
    dish_name: str
    pick_kind: Kind
    score: float
    place_point: tuple[float, float] | None = Field(
        description="[latitude, longitude] of the restaurant, or null when it is not exact"
    )


class OptionsResponse(BaseModel):
    session_id: uuid.UUID | None
    picks_left: int
    options: list[Option]


class AreaSummary(BaseModel):
    id: str
    name: str
    group: str
    dish_count: int
    place_count: int
    ready: bool


class AreasResponse(BaseModel):
    areas: list[AreaSummary]


class LikeDish(BaseModel):
    id: int
    name: str


class DishCard(BaseModel):
    id: int
    name: str
    home_country: str
    region: str
    description: str
    # The menu's own wording, the line with the lowest price first.  Empty once the
    # offering is withdrawn.
    menu_names: list[str]
    price_cents: int | None
    open_until: str | None = Field(
        description="HH:MM in the meal schedule's time zone; the pilot assumes the restaurant's is "
        "the same"
    )
    pick_kind: Kind
    is_new: bool
    # A loved dish this one eats like, only if it does.
    like_dish: LikeDish | None
    shared_ingredients: list[str]


class PriceRaise(BaseModel):
    price_limit_cents: int
    dish_count: int


class NothingFits(BaseModel):
    """What got in the way, the most common first."""

    blocked_by: list[Blocker]
    price_raise: PriceRaise | None


class ProposalResponse_Schema(BaseModel):
    id: uuid.UUID
    place_id: uuid.UUID
    place_name: str
    kind_of_proposal: Literal["restaurant", "dish"]
    dish: DishCard | None
    # Restaurants only: empty for a dish.
    cuisine_name: str
    distance_meters: float | None = Field(
        description="Always null: the exact distance is neither stored nor known. Kept so that "
        "older apps can read the answer"
    )
    address: str | None
    reason_codes: list[str]
    sequence_number: int
    total_score: float
    score_components: dict[str, float]

    model_config = {"from_attributes": True}


class SessionResponse(BaseModel):
    id: uuid.UUID
    meal_window_key: str
    # area or device; older sessions may say home, work, or legacy_context
    anchor_source: str
    state: str
    policy_version: str
    current_proposal: ProposalResponse_Schema | None
    # The next three are null for a session that suggests restaurants.
    area: str | None
    picks_left: int | None = Field(
        description="Picks the user can still answer in this meal, the open one included"
    )
    nothing_fits: NothingFits | None
    created_at: datetime


class PriceRaiseRequest(BaseModel):
    price_limit_cents: PriceLimitCents
    offering_id: uuid.UUID | None = Field(
        default=None,
        description="One of the options at this price, to be the pick. Ignored when it is not "
        "among them now, or when a pick is open already.",
    )


class ResponseRequest(BaseModel):
    response: Literal["go", "another", "not_today", "been_here"]
    client_event_id: str = Field(min_length=1, max_length=255, pattern=NO_NUL)
    offering_id: uuid.UUID | None = Field(
        default=None,
        description="With another on a dish: one of the options, to be the next pick. Ignored "
        "when it is not among them now.",
    )


class ResponseResult(BaseModel):
    response: str
    session_state: str
    next_proposal: ProposalResponse_Schema | None = None
    no_candidates: bool = False
