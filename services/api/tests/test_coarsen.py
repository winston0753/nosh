"""The coarse grid of restaurant suggestions (D079)."""

from __future__ import annotations

import pytest

from app.places.coarsen import coarsen_point


def test_every_point_in_a_cell_gives_exactly_the_same_centre() -> None:
    points = [
        (-122.42, 37.755),  # its south-west corner belongs to the cell
        (-122.419, 37.759),
        (-122.4150001, 37.7599999),
        (-122.4175, 37.7575),
    ]
    assert {coarsen_point(*point) for point in points} == {(-122.4175, 37.7575)}


@pytest.mark.parametrize("point", [(-122.4149, 37.759), (-122.419, 37.7601), (-122.419, 37.7549)])
def test_a_point_outside_the_cell_gives_another_centre(point: tuple[float, float]) -> None:
    assert coarsen_point(*point) != (-122.4175, 37.7575)


def test_the_centre_is_at_most_half_a_cell_away_and_stays_put() -> None:
    for i in range(1000):
        longitude, latitude = -122.6 + i * 0.000713, 37.2 + i * 0.000917
        centre = coarsen_point(longitude, latitude)
        assert abs(centre[0] - longitude) <= 0.0025 + 1e-9
        assert abs(centre[1] - latitude) <= 0.0025 + 1e-9
        assert coarsen_point(*centre) == centre


def test_cells_around_zero_and_at_the_edges() -> None:
    assert coarsen_point(0.001, -0.001) == (0.0025, -0.0025)
    assert coarsen_point(180, 90) == (179.9975, 89.9975)
    assert coarsen_point(-180, -90) == (-179.9975, -89.9975)
