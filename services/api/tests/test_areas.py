"""The list of areas and which are next to each other (D072)."""

from __future__ import annotations

import pytest

from app.places.areas import AREAS, is_known_area, km_between, neighbors_of
from jobs.build_area_list.builder import convert

_SOURCE = {
    "id": "a",
    "name": "A",
    "group": "G",
    "city": "C",
    "cities": ["C", "D"],
    "points": [[37.0, -122.0], [37.5, -122.5]],
}


def test_ids_are_unique_and_every_area_is_complete() -> None:
    assert len({area.id for area in AREAS}) == len(AREAS) > 80
    for area in AREAS:
        assert area.id and area.name and area.group and area.city and area.points
        assert 36.8 < area.center[0] < 39.0 and -123.7 < area.center[1] < -121.2
        assert is_known_area(area.id)
    assert not is_known_area("elsewhere")


def test_neighbors() -> None:
    assert set(neighbors_of("san-mateo-downtown")) == {
        "san-mateo",
        "burlingame-millbrae",
        "foster-city",
        "san-carlos-belmont",
        "redwood-city",
    }
    # Their centers are over 7 km apart, but the areas touch.
    assert "union-city" in neighbors_of("hayward")
    assert "sf-mission" not in neighbors_of("san-mateo")
    assert neighbors_of("elsewhere") == ()
    for area in AREAS:
        assert area.id not in neighbors_of(area.id)
        assert all(area.id in neighbors_of(other) for other in neighbors_of(area.id))


def test_distance_is_the_apps() -> None:
    assert km_between((37.0, -122.0), (38.0, -122.0)) == pytest.approx(111.2)
    assert km_between((37.5, -122.0), (37.5, -123.0)) == pytest.approx(88.2, abs=0.1)


def test_the_list_is_made_from_the_apps() -> None:
    assert convert([_SOURCE], {"a"}) == [
        {
            **{key: _SOURCE[key] for key in ("id", "name", "group", "city", "points")},
            "center": [37.25, -122.25],
        }
    ]
    with pytest.raises(ValueError, match="twice"):
        convert([_SOURCE, _SOURCE], set())
    with pytest.raises(ValueError, match="permanent"):
        convert([_SOURCE], {"a", "b"})
