from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel


class PlaceStateRequest(BaseModel):
    state: Literal["visited", "not_interested", "unknown"]


class PlaceStateResponse(BaseModel):
    place_id: uuid.UUID
    state: str
    source: str
    was_visited_before_nosh: bool

    model_config = {"from_attributes": True}
