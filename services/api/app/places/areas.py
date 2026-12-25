"""The named areas a meal can be in, as the app has them (D069, D072).  Pure.

``areas.json`` is made from the app's list by ``jobs.build_area_list.builder``.  An
area's id is permanent.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Final

AREAS_FILE: Final = Path(__file__).with_name("areas.json")

# The app's numbers (D070): a phone counts as in an area up to EDGE_KM from its nearest
# point, and is shown another area's restaurants up to ACROSS_KM from itself.
EDGE_KM: Final = 5.0
ACROSS_KM: Final = 2.0

Point = tuple[float, float]  # latitude, longitude


@dataclass(frozen=True)
class Area:
    id: str
    name: str
    group: str
    city: str
    center: Point
    points: tuple[Point, ...]


def _read() -> tuple[Area, ...]:
    return tuple(
        Area(
            **{
                **area,
                "center": tuple(area["center"]),
                "points": tuple(tuple(point) for point in area["points"]),
            }
        )
        for area in json.loads(AREAS_FILE.read_text("utf-8"))
    )


AREAS: Final = _read()
_BY_ID: Final = {area.id: area for area in AREAS}


def is_known_area(area_id: str) -> bool:
    return area_id in _BY_ID


def km_between(a: Point, b: Point) -> float:
    """Flat distance, as in the app; exact enough across a bay."""
    north = (a[0] - b[0]) * 111.2
    east = (a[1] - b[1]) * 111.2 * math.cos(math.radians(b[0]))
    return math.hypot(north, east)


@lru_cache(maxsize=256)
def neighbors_of(area_id: str) -> tuple[str, ...]:
    """The areas whose restaurants someone in this one may be close to.

    The app shows a restaurant up to EDGE_KM + ACROSS_KM from the nearest point of the
    phone's area.  Here a whole area is taken in or left out by its center, so two areas
    are neighbors when the center of either is that close to a point of the other.  From
    center to center would leave large areas that touch, such as Hayward and Union City,
    without each other.  Too many is harmless: the phone knows the real distances.
    """
    area = _BY_ID.get(area_id)
    if area is None:
        return ()
    return tuple(o.id for o in AREAS if o is not area and min(_km(area, o), _km(o, area)) <= _REACH)


_REACH: Final = EDGE_KM + ACROSS_KM


def _km(area: Area, other: Area) -> float:
    return min(km_between(point, other.center) for point in area.points)
