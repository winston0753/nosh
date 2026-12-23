from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class Coordinate(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class SessionCreateRequest(BaseModel):
    """Open (or fetch) the session for one meal window.

    ``location`` is the device's foreground location, transient: never logged
    or stored.  Once a session exists, later requests for the same window return
    it unchanged whatever location they give.
    """

    meal_window_key: str = Field(
        description="YYYY-MM-DD#meal_type, e.g. 2026-10-12#lunch",
        pattern=r"^\d{4}-\d{2}-\d{2}#(lunch|dinner)$",
    )
    location: Coordinate


class ProposalResponse_Schema(BaseModel):
    id: uuid.UUID
    place_id: uuid.UUID
    place_name: str
    cuisine_name: str
    distance_meters: float
    address: str | None
    reason_codes: list[str]
    sequence_number: int
    total_score: float
    score_components: dict[str, float]

    model_config = {"from_attributes": True}


class SessionResponse(BaseModel):
    id: uuid.UUID
    meal_window_key: str
    # device; older sessions may say home, work, or legacy_context
    anchor_source: str
    state: str
    policy_version: str
    current_proposal: ProposalResponse_Schema | None
    created_at: datetime


class ResponseRequest(BaseModel):
    response: Literal["go", "another", "not_today", "been_here"]
    client_event_id: str = Field(min_length=1, max_length=255)


class ResponseResult(BaseModel):
    response: str
    session_state: str
    next_proposal: ProposalResponse_Schema | None = None
    no_candidates: bool = False
