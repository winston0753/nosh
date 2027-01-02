"""Make an exact point coarse, for restaurant suggestions (D079).

This is not the meal area of D035: the size of that cell is still open (question 11).
"""

from __future__ import annotations

import math

# A cell is 1/200 = 0.005 degrees each way: in the Bay Area about 550 m from
# north to south and 440 m from east to west.
CELLS_PER_DEGREE = 200


def coarsen_point(longitude: float, latitude: float) -> tuple[float, float]:
    """The centre of the fixed grid cell that holds the point, as (longitude, latitude).

    Every point in a cell gives exactly the same answer, so nothing worked out from
    it says where in the cell the point was.
    """
    return _centre(longitude, 180), _centre(latitude, 90)


def _centre(degrees: float, limit: int) -> float:
    # The far edge itself (180 or 90) belongs to the last cell, not to one beyond it.
    cell = min(math.floor(degrees * CELLS_PER_DEGREE), limit * CELLS_PER_DEGREE - 1)
    return (cell + 0.5) / CELLS_PER_DEGREE
