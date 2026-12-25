"""The pilot's ranking rules (D064), one by one, on invented dishes."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import replace
from datetime import date, timedelta
from typing import Any

import pytest

from app.catalog.regions import REGIONS
from app.catalog.vocab import COUNTRIES
from app.recommendations.dish_policy import (
    DishFacts,
    Kind,
    Meal,
    NothingFits,
    Offer,
    PastPick,
    Pick,
    PriceRaise,
    Situation,
    blockers,
    closing_minute,
    decide,
    is_major_holiday,
    rank,
    stays_open,
)
from app.recommendations.dish_similarity import (
    Frequencies,
    Vector,
    build_vector,
    shared_ingredients,
    similarity,
)

TODAY = date(2030, 1, 9)


def _days_ago(days: int) -> date:
    return TODAY - timedelta(days=days)


def _place(number: int) -> uuid.UUID:
    return uuid.UUID(int=number)


def _dish(
    dish_id: int, alike: float = 0.0, region: str = "Home", familiarity: int = 2, **changes: Any
) -> DishFacts:
    """A dish whose similarity to ``LOVED`` is close to ``alike``."""
    # Equal spice and heaviness give 0.06.  The rest is part / (2 - part) of 0.94.
    part = max(0.0, (alike - 0.06) / 0.94)
    share = 2 * part / (1 + part)
    vector = Vector(
        {"rice": share, f"own-{dish_id}": 1 - share},
        {"tag": share, f"tag-{dish_id}": 1 - share},
        0,
        1,
    )
    facts = DishFacts(dish_id, region, (), "main", "either", familiarity, vector)
    return replace(facts, **changes)


LOVED = replace(_dish(1), vector=Vector({"rice": 1.0}, {"tag": 1.0}, 0, 1))


def _offer(dish: DishFacts, place: int | None = None, **changes: Any) -> Offer:
    offer = Offer(
        offering_id=uuid.uuid4(),
        place_id=_place(place or dish.dish_id),
        dish=dish,
        price_cents=1500,
        is_open=True,
        excluded=False,
        shows_limited_food=False,
        is_chain=False,
    )
    return replace(offer, **changes)


def _past(
    dish_id: int,
    day: date = TODAY,
    kind: Kind = "familiar",
    place: int | None = None,
    meal_type: str = "lunch",
    another: bool = True,
) -> PastPick:
    return PastPick(dish_id, _place(place or dish_id), day, meal_type, kind, another, another)


def _earlier(count: int) -> list[PastPick]:
    """Meals long ago with dishes that are not on offer."""
    return [_past(900 + n, _days_ago(100 + n), another=False) for n in range(count)]


def _situation(**changes: Any) -> Situation:
    start = Situation(TODAY, "lunch", 2500, pins=[LOVED], meals=[], picks=[])
    return replace(start, **changes)


def _pick(offers: Sequence[Offer], situation: Situation) -> Pick:
    found = decide(offers, situation)
    assert isinstance(found, Pick), found
    return found


def _nothing(offers: Sequence[Offer], situation: Situation) -> NothingFits:
    found = decide(offers, situation)
    assert isinstance(found, NothingFits), found
    return found


FAMILIAR = _dish(2, 0.6)
ADJACENT = _dish(3, 0.3)
BROADER = _dish(4, 0.0, region="Away")
ONE_OF_EACH = [_offer(FAMILIAR), _offer(ADJACENT), _offer(BROADER)]


# --- Similarity and regions -------------------------------------------------


def test_similarity_weighs_rare_and_central_ingredients() -> None:
    counts = Frequencies(100, {"garlic": 50, "saffron": 1}, {"format:soup": 10})
    a = build_vector([("Saffron", 3), ("garlic", 1)], ["format:soup"], 0, 1, counts)
    b = build_vector([("saffron", 3)], ["format:soup"], 3, 3, counts)
    c = build_vector([("garlic", 3)], [], 0, 1, counts)
    assert similarity(a, a) == 1
    assert similarity(a, b) == similarity(b, a) > similarity(a, c)
    assert shared_ingredients(a, b) == ("saffron",)
    # Nothing in common but an equal spice and heaviness.
    assert similarity(b, build_vector([], [], 3, 3, counts)) == pytest.approx(0.06)


def test_every_country_has_a_region() -> None:
    assert REGIONS.keys() == COUNTRIES


def test_sample_dishes_have_the_similarity_they_ask_for() -> None:
    for dish, wanted in [(FAMILIAR, 0.6), (ADJACENT, 0.3), (BROADER, 0.06)]:
        assert similarity(dish.vector, LOVED.vector) == pytest.approx(wanted, abs=0.001)


# --- Hours and holidays -----------------------------------------------------


@pytest.mark.parametrize(
    ("spans", "minute", "closes", "stays"),
    [
        ([], 720, None, False),
        ([(2, 660, 900)], 720, 900, True),
        ([(3, 660, 900)], 720, None, False),  # another day
        ([(2, 660, 750)], 720, 750, True),  # exactly half an hour
        ([(2, 660, 749)], 720, 749, False),
        ([(2, 721, 900)], 720, None, False),
        ([(2, 1020, 1560)], 1380, 1560, True),  # past midnight
        ([(1, 1020, 1560)], 60, 120, True),  # opened the evening before
        ([(1, 1020, 1530)], 61, 90, False),
        ([(2, 1020, 1440), (3, 0, 120)], 1430, 1560, True),  # the same, written as two spans
        ([(2, 660, 740), (2, 780, 900)], 720, 740, False),
    ],
)
def test_opening_hours(
    spans: list[tuple[int, int, int]], minute: int, closes: int | None, stays: bool
) -> None:
    wednesday = 2
    assert closing_minute(spans, wednesday, minute) == closes
    assert stays_open(spans, wednesday, minute) is stays


def test_a_span_from_sunday_night_covers_monday() -> None:
    assert closing_minute([(6, 1020, 1560)], 0, 30) == 120


def test_major_holidays_of_a_year() -> None:
    days = (date(2027, 1, 1) + timedelta(days=n) for n in range(365))
    assert [day for day in days if is_major_holiday(day)] == [
        date(2027, 1, 1),
        date(2027, 5, 31),
        date(2027, 7, 4),
        date(2027, 9, 6),
        date(2027, 11, 25),
        date(2027, 12, 25),
    ]


# --- Eligibility ------------------------------------------------------------


@pytest.mark.parametrize(
    ("offer", "expected"),
    [
        (_offer(FAMILIAR), set()),
        (_offer(FAMILIAR, is_open=False), {"hours"}),
        (_offer(FAMILIAR, shows_limited_food=True), {"food_limits"}),
        (_offer(FAMILIAR, price_cents=2500), set()),
        (_offer(FAMILIAR, price_cents=2501), {"price"}),
        (_offer(FAMILIAR, price_cents=None), {"price"}),
        (_offer(FAMILIAR, price_cents=399), {"unsuitable"}),
        (_offer(FAMILIAR, excluded=True), {"unsuitable"}),
        (_offer(replace(FAMILIAR, role="side")), {"unsuitable"}),
        (_offer(replace(FAMILIAR, meal_fit="lunch")), set()),
        (_offer(replace(FAMILIAR, meal_fit="dinner")), {"unsuitable"}),
        (_offer(replace(FAMILIAR, meal_fit="breakfast")), {"unsuitable"}),
    ],
)
def test_what_blocks_an_offer(offer: Offer, expected: set[str]) -> None:
    assert blockers(offer, _situation()) == expected


def test_any_price_shows_unpriced_dishes_but_not_prices_that_look_wrong() -> None:
    any_price = _situation(price_limit_cents=None)
    assert not blockers(_offer(FAMILIAR, price_cents=None), any_price)
    assert not blockers(_offer(FAMILIAR, price_cents=8000), any_price)
    assert blockers(_offer(FAMILIAR, price_cents=8001), any_price) == {"unsuitable"}


def test_a_lunch_dish_is_not_for_dinner() -> None:
    dinner = _situation(meal_type="dinner")
    assert blockers(_offer(replace(FAMILIAR, meal_fit="lunch")), dinner) == {"unsuitable"}
    assert not blockers(_offer(replace(FAMILIAR, meal_fit="dinner")), dinner)


def _seen(situation: Situation, dish: DishFacts = FAMILIAR, place: int = 2) -> bool:
    return blockers(_offer(dish, place), situation) == {"already_seen"}


def test_a_dish_comes_once_a_day() -> None:
    assert _seen(_situation(picks=[_past(2)]))
    assert _seen(_situation(picks=[_past(2, meal_type="dinner", another=False)]))
    assert not _seen(_situation(picks=[_past(2, _days_ago(1))]))


def test_an_eaten_dish_rests_for_seven_days() -> None:
    def ate(days: int) -> Situation:
        return _situation(meals=[Meal(FAMILIAR, _place(9), _days_ago(days), enjoyed=True)])

    assert _seen(ate(6))
    assert not _seen(ate(7))


def test_a_dish_not_enjoyed_never_returns_there_and_rests_elsewhere() -> None:
    def disliked(days: int) -> Situation:
        return _situation(meals=[Meal(FAMILIAR, _place(2), _days_ago(days), enjoyed=False)])

    assert _seen(disliked(89), place=5)
    assert not _seen(disliked(90), place=5)
    assert _seen(disliked(900), place=2)


def test_a_meal_without_an_answer_about_enjoyment_is_neutral() -> None:
    meal = Meal(FAMILIAR, _place(2), _days_ago(7), enjoyed=None)
    assert not _seen(_situation(meals=[meal]), place=2)
    offers = [_offer(LOVED), _offer(ADJACENT)]
    pick = _pick(offers, _situation(pins=[], meals=[replace(meal, dish=LOVED)]))
    assert (pick.kind, pick.like_dish_id) == ("well_known", None)
    # It still counts as tried.
    assert not _pick([_offer(FAMILIAR)], _situation(meals=[meal])).is_new


def test_a_dish_in_the_users_words_counts_only_for_its_restaurant() -> None:
    offers = [_offer(_dish(5, 0.7), 1), _offer(_dish(6, 0.6), 2)]
    typed = Meal(None, _place(1), _days_ago(1), enjoyed=True)
    assert _pick(offers, _situation(meals=[typed])).offer.dish.dish_id == 6
    nobody = _pick(offers[:1], _situation(pins=[], meals=[replace(typed, enjoyed=False)]))
    assert (nobody.kind, nobody.is_new) == ("well_known", True)


def test_another_on_three_days_rests_the_dish_for_sixty() -> None:
    def declined(*days: int) -> Situation:
        return _situation(picks=[_past(2, _days_ago(n)) for n in days])

    assert not _seen(declined(80, 70))
    assert not _seen(declined(80, 70, 70))  # the day's other meal is the same day
    assert _seen(declined(80, 70, 59))
    assert not _seen(declined(80, 70, 60))
    # After the rest, it takes three more.
    assert not _seen(declined(99, 98, 97, 1))
    assert _seen(declined(99, 98, 97, 3, 2, 1))
    assert not _seen(
        _situation(picks=[_past(2, _days_ago(n), another=False) for n in (30, 20, 10)])
    )


# --- Kinds ------------------------------------------------------------------


def test_first_picks_follow_the_starting_mix() -> None:
    kinds = [_pick(ONE_OF_EACH, _situation(picks=_earlier(n))).kind for n in range(6)]
    assert kinds == ["familiar", "adjacent", "familiar", "adjacent", "broader", "familiar"]


def test_another_moves_to_a_different_kind() -> None:
    def after(kind: Kind, earlier: int) -> Kind:
        picks = [*_earlier(earlier), _past(9, kind=kind)]
        return _pick(ONE_OF_EACH, _situation(picks=picks)).kind

    assert [after(kind, 2) for kind in ("familiar", "adjacent", "broader")] == [
        "adjacent",
        "broader",
        "familiar",
    ]
    # Never broader in the first two meals.
    assert after("adjacent", 1) == "familiar"
    # The same kind again if there is no other.
    only = [_offer(FAMILIAR)]
    assert _pick(only, _situation(picks=[_past(9, kind="familiar")])).kind == "familiar"


def test_a_superseded_pick_does_not_change_the_kind() -> None:
    picks = [_past(9, kind="familiar", another=False)]
    assert _pick(ONE_OF_EACH, _situation(picks=picks)).kind == "familiar"


def test_an_empty_kind_gives_way_to_the_next() -> None:
    assert _pick(ONE_OF_EACH[1:], _situation()).kind == "adjacent"
    assert _pick(ONE_OF_EACH[1:], _situation(picks=_earlier(2))).kind == "adjacent"


def test_a_new_user_gets_well_known_dishes_until_a_meal_they_enjoyed() -> None:
    rare, known = _dish(5, familiarity=3), _dish(6, familiarity=1, region="Away")
    offers = [_offer(rare), _offer(known)]
    nobody = _situation(pins=[])
    pick = _pick(offers, nobody)
    assert (pick.kind, pick.offer.dish, pick.like_dish_id) == ("well_known", known, None)
    assert _pick([_offer(rare)], nobody).kind == "well_known"

    disliked = Meal(LOVED, _place(9), _days_ago(30), enjoyed=False)
    assert _pick(offers, replace(nobody, meals=[disliked])).kind == "well_known"
    enjoyed = replace(disliked, enjoyed=True)
    assert _pick(ONE_OF_EACH, replace(nobody, meals=[enjoyed])).kind == "familiar"


def test_the_loved_dish_itself_is_familiar_and_not_new() -> None:
    pick = _pick([_offer(LOVED), _offer(FAMILIAR)], _situation())
    assert (pick.offer.dish, pick.kind) == (LOVED, "familiar")
    assert (pick.is_new, pick.like_dish_id, pick.shared_ingredients) == (False, None, ())


def test_what_a_pick_says_about_a_loved_dish_is_true() -> None:
    familiar = _pick([_offer(FAMILIAR)], _situation())
    assert (familiar.is_new, familiar.like_dish_id) == (True, 1)
    assert familiar.shared_ingredients == ("rice",)
    broader = _pick([_offer(BROADER)], _situation(picks=_earlier(4)))
    assert (broader.kind, broader.like_dish_id, broader.shared_ingredients) == ("broader", None, ())


def test_broader_prefers_what_us_diners_know_then_what_is_alike() -> None:
    known = _dish(12, region="Away", familiarity=1)
    alike = _dish(11, 0.2, region="Away", familiarity=2)
    unalike = _dish(10, region="Away", familiarity=2)
    fifth = _situation(picks=_earlier(4))
    assert _pick([_offer(unalike), _offer(alike), _offer(known)], fifth).offer.dish is known
    assert _pick([_offer(unalike), _offer(alike)], fifth).offer.dish is alike


def test_broader_needs_a_region_without_a_tried_dish() -> None:
    ate_away = Meal(_dish(20, region="Away"), _place(9), _days_ago(40), enjoyed=False)
    pick = _pick(ONE_OF_EACH, _situation(picks=_earlier(4), meals=[ate_away]))
    assert pick.kind == "familiar"
    # Too like a loved dish to call broader, wherever it comes from.
    near_copy = _dish(21, 0.7, region="Away")
    assert _pick([_offer(near_copy)], _situation(picks=_earlier(4))).kind == "familiar"


def test_broader_is_a_new_cuisine_as_well_as_a_new_region() -> None:
    # Such as chicken tikka masala, which is British, and palak paneer.
    pin = _dish(30, region="Home", cuisine_tags=("British", "Indian"))
    same_cuisine = _dish(31, region="Away", familiarity=1, cuisine_tags=("Indian",))
    offers = [_offer(same_cuisine), _offer(BROADER)]
    assert _pick(offers, _situation(picks=_earlier(4), pins=[pin])).offer.dish is BROADER

    pin = _dish(30, region="Home", cuisine_tags=("British",))
    assert _pick(offers, _situation(picks=_earlier(4), pins=[pin])).offer.dish is same_cuisine


# --- Scores -----------------------------------------------------------------


def test_a_dish_shown_in_the_last_seven_days_counts_half() -> None:
    offers = [_offer(LOVED), _offer(_dish(5, 0.47))]

    def after(days: int) -> Pick:
        return _pick(offers, _situation(picks=[_past(1, _days_ago(days), another=False)]))

    # The second meal wants an adjacent dish; there is none.
    assert _pick(offers, _situation()).offer.dish is LOVED
    assert after(7).score == pytest.approx(0.5)
    assert after(7).components["shown_recently"] == 0.5
    assert after(8).components["shown_recently"] == 1
    better = [_offer(LOVED), _offer(_dish(5, 0.55))]
    assert _pick(better, _situation(picks=[_past(1, _days_ago(7))])).offer.dish.dish_id == 5


def test_a_restaurant_eaten_at_ranks_lower_for_two_meals() -> None:
    offers = [_offer(_dish(5, 0.7), 1), _offer(_dish(6, 0.6), 2)]

    def after(*places: int) -> int:
        meals = [
            Meal(_dish(50 + n), _place(place), _days_ago(30 - n), enjoyed=False)
            for n, place in enumerate(places)
        ]
        return _pick(offers, _situation(meals=meals)).offer.dish.dish_id

    assert after(1) == after(1, 8) == 6
    assert after(1, 8, 9) == 5


def test_another_lowers_the_restaurant_for_the_rest_of_the_meal() -> None:
    offers = [_offer(_dish(5, 0.7), 1)]
    first = _pick(offers, _situation(picks=[_past(9, place=1)]))
    assert first.loosened == 2
    assert first.components["another_at_restaurant"] == 0.8
    assert first.score == pytest.approx(0.7 * 0.8, abs=0.001)


def test_ties_go_to_the_unshown_dish_then_the_lowest_numbers() -> None:
    nobody = _situation(pins=[])
    a, b = _dish(5), _dish(6)
    assert _pick([_offer(b), _offer(a, 8), _offer(a, 7)], nobody).offer.place_id == _place(7)
    # Shown and very well known, or new and barely known: equal scores.
    shown = replace(nobody, picks=[_past(5, _days_ago(1), another=False)])
    equal = [_offer(_dish(5, familiarity=1)), _offer(_dish(6, familiarity=3))]
    assert _pick(equal, shown).offer.dish.dish_id == 6


# --- Loosening --------------------------------------------------------------


def test_rules_loosen_in_order_and_only_as_far_as_needed() -> None:
    weak = _dish(7, 0.1)
    shown = _past(2, _days_ago(1), another=False)
    here = _past(9, place=3)
    offers = [_offer(FAMILIAR, 2), _offer(ADJACENT, 3), _offer(weak, 7)]
    situation = _situation(picks=[shown, here])

    # Familiar was shown, adjacent is at the same restaurant, and the third is
    # nothing like the loved dish.
    first = _pick(offers, situation)
    assert (first.offer.dish, first.loosened) == (FAMILIAR, 1)
    second = _pick(offers[1:], situation)
    assert (second.offer.dish, second.loosened) == (ADJACENT, 2)
    third = _pick(offers[2:], situation)
    assert (third.offer.dish, third.loosened, third.kind) == (weak, 3, "adjacent")
    assert (third.like_dish_id, third.shared_ingredients) == (None, ())


def test_limits_price_and_hours_never_loosen() -> None:
    offers = [
        _offer(FAMILIAR, shows_limited_food=True),
        _offer(ADJACENT, price_cents=None),
        _offer(BROADER, is_open=False),
    ]
    assert set(_nothing(offers, _situation()).blocked_by) == {"food_limits", "price", "hours"}


# --- Nothing fits -----------------------------------------------------------


def test_nothing_published() -> None:
    nothing = NothingFits(("none_published",), None)
    assert _nothing([], _situation()) == nothing
    assert _nothing([_offer(FAMILIAR, excluded=True)], _situation()) == nothing


def test_no_picks_on_a_holiday() -> None:
    christmas = _situation(day=date(2030, 12, 25))
    assert _nothing(ONE_OF_EACH, christmas) == NothingFits(("holiday",), None)


def test_blocked_by_names_the_filter_that_alone_stands_in_the_way() -> None:
    offers = [
        _offer(FAMILIAR, is_open=False),
        _offer(ADJACENT, is_open=False),
        _offer(BROADER, shows_limited_food=True),
        _offer(_dish(8), is_open=False, price_cents=3000),
    ]
    assert _nothing(offers, _situation()).blocked_by == ("hours", "food_limits")
    both = _offer(FAMILIAR, is_open=False, shows_limited_food=True)
    assert set(_nothing([both], _situation()).blocked_by) == {"hours", "food_limits"}
    assert _nothing([_offer(FAMILIAR)], _situation(picks=[_past(2)])).blocked_by == (
        "already_seen",
    )


def test_price_raise_is_the_smallest_step_that_helps() -> None:
    offers = [
        _offer(FAMILIAR, price_cents=2600),
        _offer(FAMILIAR, 9, price_cents=2700),  # the same dish elsewhere
        _offer(ADJACENT, price_cents=3000),
        _offer(BROADER, price_cents=3100),
        _offer(_dish(8), price_cents=2550, is_open=False),
    ]
    nothing = _nothing(offers, _situation())
    assert nothing == NothingFits(("price",), PriceRaise(3000, 2))
    # A dish without a price cannot be promised at any limit.
    assert _nothing([_offer(FAMILIAR, price_cents=None)], _situation()).price_raise is None


# --- Everything the next pick could be (D072) -------------------------------


def _ranked(
    offers: Sequence[Offer], situation: Situation, nearby: Sequence[Offer] = ()
) -> list[Pick]:
    found = rank(offers, situation, nearby)
    assert isinstance(found, list), found
    return found


def _dish_ids(picks: Sequence[Pick]) -> list[int]:
    return [pick.offer.dish.dish_id for pick in picks]


def test_options_share_a_kind_and_the_first_is_the_pick() -> None:
    offers = [_offer(ADJACENT), _offer(_dish(5, 0.5)), _offer(FAMILIAR), _offer(_dish(6, 0.7))]
    for picks in ([], [_past(9)], [_past(2, _days_ago(1))], _earlier(4)):
        situation = _situation(picks=picks)
        ranked = _ranked(offers, situation)
        assert ranked[0] == decide(offers, situation)
        assert len({(pick.kind, pick.loosened) for pick in ranked}) == 1
        assert [pick.score for pick in ranked] == sorted((p.score for p in ranked), reverse=True)
    assert _dish_ids(_ranked(offers, _situation())) == [6, 2, 5]


def test_options_stay_in_the_first_loosening_that_has_one() -> None:
    # Dish 2 was shown yesterday: at half its score it is under the least of its kind.
    shown = _situation(picks=[_past(2, _days_ago(1), another=False)])
    assert _dish_ids(_ranked([_offer(FAMILIAR), _offer(_dish(6, 0.5))], shown)) == [6]
    only = _ranked([_offer(FAMILIAR)], shown)
    assert (_dish_ids(only), only[0].loosened) == ([2], 1)


def test_places_nearby_add_to_the_list_but_do_not_change_the_kind() -> None:
    near = [_offer(_dish(5, 0.9), 50), _offer(_dish(6, 0.4), 60), _offer(ADJACENT, 70)]
    # Familiar comes first, but the area itself only has an adjacent dish.
    ranked = _ranked([_offer(ADJACENT)], _situation(), near)
    assert [(p.kind, p.offer.dish.dish_id) for p in ranked] == [
        ("adjacent", 6),
        ("adjacent", 3),
        ("adjacent", 3),
    ]
    # With nothing to eat in the area itself, the ones around it decide.
    for offers in ([], [_offer(FAMILIAR, is_open=False)]):
        assert _dish_ids(_ranked(offers, _situation(), near)) == [5]
    closed = [_offer(FAMILIAR, is_open=False)]
    assert rank(closed, _situation(), closed) == decide(closed, _situation())


def test_a_loved_dish_nearby_is_not_said_to_be_like_itself() -> None:
    loved = replace(LOVED)  # equal, but loaded separately
    ranked = _ranked([_offer(LOVED)], _situation(), [_offer(loved, 9)])
    assert [pick.like_dish_id for pick in ranked] == [None, None]


def test_independent_restaurants_come_before_chains() -> None:
    chain = _offer(_dish(5, 0.7), is_chain=True)
    ranked = _ranked([chain, _offer(_dish(6, 0.6))], _situation())
    assert _dish_ids(ranked) == [6, 5]
    assert ranked[1].components["chain"] == 0.7
    assert ranked[1].score == pytest.approx(0.7 * 0.7, abs=0.001)
    # Much better, or alone, a chain is still picked.  Its least score is not lowered.
    assert _dish_ids(_ranked([chain, _offer(_dish(6, 0.46))], _situation())) == [5, 6]
    alone = _pick([_offer(_dish(5, 0.5), is_chain=True)], _situation())
    assert (alone.kind, alone.loosened) == ("familiar", 0)
