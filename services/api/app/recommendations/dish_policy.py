"""Which dish to suggest next: the pilot's starting rules (D063, D064, D072), ``dish_v2``.

Pure: no database and no clock.  The caller loads the facts; this module decides
what is eligible, picks one offering, or says what got in the way.  The weights
are ours to change, under a new version.
"""

from __future__ import annotations

import math
import uuid
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final, Literal

from app.recommendations.dish_similarity import Vector, shared_ingredients, similarity

DISH_POLICY_VERSION: Final = "dish_v2"

Kind = Literal["familiar", "adjacent", "broader", "well_known"]
Blocker = Literal[
    "food_limits", "price", "hours", "holiday", "already_seen", "none_published", "unsuitable"
]

MAX_PICKS: Final = 3
# The first pick of every five meals (question 6 stays open).
FIRST_PICKS: Final[tuple[Kind, ...]] = ("familiar", "adjacent", "familiar", "adjacent", "broader")
MEALS_WITHOUT_BROADER: Final = 2
_ROTATION: Final[tuple[Kind, ...]] = ("familiar", "adjacent", "broader")
FAMILIAR_FROM: Final = 0.45
ADJACENT_FROM: Final = 0.22
_FLOORS: Final[dict[Kind, float]] = {
    "familiar": FAMILIAR_FROM,
    "adjacent": ADJACENT_FROM,
    "broader": 0.0,
    "well_known": 0.0,
}

SHOWN_RECENTLY: Final = 0.5
ANOTHER_AT_RESTAURANT: Final = 0.8
ATE_AT_RESTAURANT: Final = 0.7
# Independent restaurants first; a chain still fills in.
CHAIN: Final = 0.7
SHOWN_FOR: Final = timedelta(days=7)
EATEN_REST: Final = timedelta(days=7)
DISLIKED_REST: Final = timedelta(days=90)
DECLINED_REST: Final = timedelta(days=60)
DECLINED_DAYS: Final = 3

# A price outside this range looks wrong and is held back for a check.
LOWEST_PRICE_CENTS: Final = 400
HIGHEST_PRICE_CENTS: Final = 8000
_PRICE_STEPS: Final = (1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000)

MINUTES_OPEN: Final = 30
_DAY: Final = 24 * 60


@dataclass(frozen=True)
class DishFacts:
    dish_id: int
    region: str
    cuisine_tags: tuple[str, ...]
    role: str
    meal_fit: str
    us_familiarity: int
    vector: Vector


@dataclass(frozen=True)
class Offer:
    """One published offering, with what is true of it at the meal."""

    offering_id: uuid.UUID
    place_id: uuid.UUID
    dish: DishFacts
    price_cents: int | None
    is_open: bool
    # The restaurant serves it only as a starter, or on another meal's menu.
    excluded: bool
    shows_limited_food: bool
    is_chain: bool


@dataclass(frozen=True)
class Meal:
    """A confirmed meal."""

    # None for a dish in the user's own words.  Only its restaurant counts.
    dish: DishFacts | None
    place_id: uuid.UUID
    day: date
    enjoyed: bool | None  # None: skipped or not answered, so neither liked nor disliked


@dataclass(frozen=True)
class PastPick:
    """A dish offered before, in this meal or another."""

    dish_id: int
    place_id: uuid.UUID
    day: date
    meal_type: str
    kind: Kind
    answered: bool
    another: bool


@dataclass(frozen=True)
class Situation:
    day: date
    meal_type: str
    price_limit_cents: int | None
    pins: Sequence[DishFacts]
    meals: Sequence[Meal]  # oldest first
    picks: Sequence[PastPick]  # in the order they were made

    @property
    def this_meal(self) -> list[PastPick]:
        return [p for p in self.picks if (p.day, p.meal_type) == (self.day, self.meal_type)]


@dataclass(frozen=True)
class Pick:
    offer: Offer
    kind: Kind
    loosened: int  # 0: every rule held.  See ``rank``.
    score: float
    components: dict[str, float]
    is_new: bool
    like_dish_id: int | None
    shared_ingredients: tuple[str, ...]
    # How many offers each filter alone kept out.
    held_back: dict[Blocker, int]


@dataclass(frozen=True)
class PriceRaise:
    price_limit_cents: int
    dish_count: int


@dataclass(frozen=True)
class NothingFits:
    blocked_by: tuple[Blocker, ...]
    price_raise: PriceRaise | None


# ---------------------------------------------------------------------------
# Eligibility
# ---------------------------------------------------------------------------


def is_major_holiday(day: date) -> bool:
    """The US holidays without picks.  The day itself, not a weekday in lieu of it."""
    if (day.month, day.day) in {(1, 1), (7, 4), (12, 25)}:
        return True
    monday, thursday = day.weekday() == 0, day.weekday() == 3
    return (
        (monday and day.month == 5 and day.day > 24)  # Memorial Day
        or (monday and day.month == 9 and day.day <= 7)  # Labor Day
        or (thursday and day.month == 11 and 22 <= day.day <= 28)  # Thanksgiving
    )


def closing_minute(spans: Iterable[tuple[int, int, int]], weekday: int, minute: int) -> int | None:
    """When the restaurant open now closes, in minutes from this day's midnight.

    ``spans`` are (weekday, open, close) in minutes; a close after 1440 is past
    midnight and belongs to the day it opened.  None means closed.
    """
    around = sorted(
        (opens + shift * _DAY, closes + shift * _DAY)
        for day, opens, closes in spans
        for shift in (-1, 0, 1)
        if day == (weekday + shift) % 7
    )
    end: int | None = None
    for opens, closes in around:
        if end is None:
            if opens <= minute < closes:
                end = closes
        elif opens <= end:  # Hours written as two spans that touch.
            end = max(end, closes)
    return end


def stays_open(spans: Iterable[tuple[int, int, int]], weekday: int, minute: int) -> bool:
    """Whether the restaurant is open now and for half an hour more."""
    end = closing_minute(spans, weekday, minute)
    return end is not None and end - minute >= MINUTES_OPEN


def blockers(offer: Offer, situation: Situation) -> frozenset[Blocker]:
    """Everything that keeps the offer from being suggested.  These never loosen."""
    found: set[Blocker] = set()
    price, limit = offer.price_cents, situation.price_limit_cents
    if (
        offer.excluded
        or offer.dish.role != "main"
        or offer.dish.meal_fit not in ("either", situation.meal_type)
        or (price is not None and not LOWEST_PRICE_CENTS <= price <= HIGHEST_PRICE_CENTS)
    ):
        found.add("unsuitable")
    if offer.shows_limited_food:
        found.add("food_limits")
    if limit is not None and (price is None or price > limit):
        found.add("price")
    if is_major_holiday(situation.day):
        found.add("holiday")
    if not offer.is_open:
        found.add("hours")
    if _is_resting(offer, situation):
        found.add("already_seen")
    return frozenset(found)


def _is_resting(offer: Offer, situation: Situation) -> bool:
    today, dish_id = situation.day, offer.dish.dish_id
    if any(p.dish_id == dish_id and p.day == today for p in situation.picks):
        return True  # This meal, or the day's other one.
    for meal in situation.meals:
        if meal.dish is None or meal.dish.dish_id != dish_id:
            continue
        if today - meal.day < EATEN_REST:
            return True
        if meal.enjoyed is False and (
            meal.place_id == offer.place_id or today - meal.day < DISLIKED_REST
        ):
            return True
    declined = sorted({p.day for p in situation.picks if p.dish_id == dish_id and p.another})
    return any(
        timedelta(0) <= today - third < DECLINED_REST
        for third in declined[DECLINED_DAYS - 1 :: DECLINED_DAYS]
    )


# ---------------------------------------------------------------------------
# Ranking
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _Taste:
    """How a dish fits the user's taste: the kinds it can be, with a score for each."""

    kinds: Mapping[Kind, float]
    similarity: float
    closest: DishFacts | None  # the loved dish it is most like


class _Tastes:
    def __init__(self, situation: Situation) -> None:
        seeds = [*situation.pins, *(m.dish for m in situation.meals if m.dish and m.enjoyed)]
        self.seeds = {dish.dish_id: dish for dish in seeds}
        tried = [*situation.pins, *(m.dish for m in situation.meals if m.dish)]
        self.tried = {dish.dish_id for dish in tried}
        self._regions = {dish.region for dish in tried}
        self._cuisines = {tag for dish in tried for tag in dish.cuisine_tags}

    def of(self, dish: DishFacts) -> _Taste:
        if not self.seeds:
            return _Taste({"well_known": (5 - dish.us_familiarity) / 5}, 0.0, None)
        closest, alike = dish, 1.0
        if dish.dish_id not in self.seeds:
            alike, _, closest = max(
                (similarity(dish.vector, seed.vector), -seed.dish_id, seed)
                for seed in self.seeds.values()
            )
        kinds: dict[Kind, float] = {}
        if alike >= FAMILIAR_FROM or dish.dish_id in self.tried:
            kinds["familiar"] = alike
        else:
            kinds["adjacent"] = alike
            # A new cuisine as well as a new region: a dish's home country can hide what
            # it is (chicken tikka masala is British).  This also covers D064's rule on
            # recent meals that share a cuisine.
            if dish.region not in self._regions and self._cuisines.isdisjoint(dish.cuisine_tags):
                # Similarity is below 1, so it only orders equally familiar dishes.
                kinds["broader"] = (5 - dish.us_familiarity + alike) / 5
        return _Taste(kinds, alike, closest)


def _kinds_in_order(situation: Situation, has_seeds: bool) -> list[Kind]:
    """The kinds to try, the wanted one first."""
    if not has_seeds:
        return ["well_known"]
    earlier = {(p.day, p.meal_type) for p in situation.picks} - {
        (situation.day, situation.meal_type)
    }
    answered = [p.kind for p in situation.this_meal if p.answered]
    if answered and answered[-1] in _ROTATION:
        # Another asks for a different kind, so the last one comes last.
        first = _ROTATION.index(answered[-1]) + 1
    else:
        first = _ROTATION.index(FIRST_PICKS[len(earlier) % len(FIRST_PICKS)])
    order = [*_ROTATION[first:], *_ROTATION[:first]]
    if len(earlier) < MEALS_WITHOUT_BROADER:
        order.remove("broader")
    return order


def decide(offers: Sequence[Offer], situation: Situation) -> Pick | NothingFits:
    """Pick the next dish, or say why there is none: the first of ``rank``."""
    ranked = rank(offers, situation)
    return ranked if isinstance(ranked, NothingFits) else ranked[0]


def rank(
    offers: Sequence[Offer], situation: Situation, nearby: Sequence[Offer] = ()
) -> list[Pick] | NothingFits:
    """Everything the next pick could be, best first, or why there is nothing.

    All are of one kind: the first whose turn it is that has a dish.  Nosh's own rules
    loosen one at a time, only as far as needed:

    0. a dish shown in the last seven days counts half, also against the least
       score of its kind, and the meal's restaurants differ;
    1. a shown dish may count in full against that least score;
    2. the same restaurant may come twice;
    3. looser taste matches: no least score.

    Food limits, price and opening hours never do (``blockers``).

    ``nearby`` are offers of the areas around.  They add to what ``offers`` lead to and do
    not change the kind or how far the rules loosen, unless ``offers`` has nothing.
    """
    checked = [(offer, blockers(offer, situation)) for offer in offers]
    own = [offer for offer, found in checked if not found]
    others = [offer for offer in nearby if not blockers(offer, situation)]
    if not own and not others:
        return _nothing_fits(checked, situation)

    this_meal = situation.this_meal
    here = {p.place_id for p in this_meal}
    anothers = Counter(p.place_id for p in this_meal if p.another)
    ate_at = {meal.place_id for meal in situation.meals[-2:]}
    shown = {
        p.dish_id for p in situation.picks if timedelta(0) < situation.day - p.day <= SHOWN_FOR
    }
    tastes = _Tastes(situation)
    dishes = {offer.dish.dish_id: offer.dish for offer in (*own, *others)}
    taste = {dish_id: tastes.of(dish) for dish_id, dish in dishes.items()}
    held_back = dict(_held_back(checked))

    def fits(offer: Offer, kind: Kind, loosened: int) -> bool:
        base = taste[offer.dish.dish_id].kinds.get(kind)
        if base is None or (loosened < 2 and offer.place_id in here):
            return False
        halved = SHOWN_RECENTLY if offer.dish.dish_id in shown and not loosened else 1.0
        return loosened == 3 or base * halved >= _FLOORS[kind]

    def scored(offer: Offer, kind: Kind, loosened: int) -> Pick:
        dish, place_id = dishes[offer.dish.dish_id], offer.place_id
        base = taste[dish.dish_id].kinds[kind]
        components = {
            "base": base,
            "similarity": taste[dish.dish_id].similarity,
            "shown_recently": SHOWN_RECENTLY if dish.dish_id in shown else 1.0,
            "another_at_restaurant": ANOTHER_AT_RESTAURANT ** anothers[place_id],
            "ate_at_restaurant": ATE_AT_RESTAURANT if place_id in ate_at else 1.0,
            "chain": CHAIN if offer.is_chain else 1.0,
        }
        factors = [value for name, value in components.items() if name != "similarity"]
        like = _like(dish, kind, taste[dish.dish_id])
        return Pick(
            offer=offer,
            kind=kind,
            loosened=loosened,
            score=round(math.prod(factors), 6),
            components=components,
            is_new=dish.dish_id not in tastes.tried,
            like_dish_id=like.dish_id if like else None,
            shared_ingredients=shared_ingredients(dish.vector, like.vector) if like else (),
            held_back=held_back,
        )

    def order(pick: Pick) -> tuple[float, bool, int, uuid.UUID]:
        dish_id = pick.offer.dish.dish_id
        return -pick.score, dish_id in shown, dish_id, pick.offer.place_id

    for loosened in range(4):
        for kind in _kinds_in_order(situation, bool(tastes.seeds)):
            if any(fits(offer, kind, loosened) for offer in own or others):
                return sorted(
                    (
                        scored(offer, kind, loosened)
                        for offer in (*own, *others)
                        if fits(offer, kind, loosened)
                    ),
                    key=order,
                )
    raise AssertionError("an eligible dish always has a kind")


def _like(dish: DishFacts, kind: Kind, taste: _Taste) -> DishFacts | None:
    """The loved dish this one eats like.  Not itself, and not for a loose match."""
    if kind not in ("familiar", "adjacent") or taste.similarity < ADJACENT_FROM:
        return None
    return None if taste.closest is dish else taste.closest


# ---------------------------------------------------------------------------
# Nothing fits
# ---------------------------------------------------------------------------


Checked = Sequence[tuple[Offer, frozenset[Blocker]]]


def _held_back(checked: Checked) -> Counter[Blocker]:
    """Count the offers that one filter alone keeps out."""
    return Counter(b for _, found in checked if len(found) == 1 for b in found)


def _nothing_fits(checked: Checked, situation: Situation) -> NothingFits:
    if is_major_holiday(situation.day):
        return NothingFits(("holiday",), None)
    checked = [(offer, found) for offer, found in checked if "unsuitable" not in found]
    if not checked:
        return NothingFits(("none_published",), None)
    # If no filter alone is to blame, name all that are.
    counts = _held_back(checked) or Counter(b for _, found in checked for b in found)

    prices: dict[int, int] = {}  # the lowest price of each dish that only its price keeps out
    for offer, found in checked:
        if found == {"price"} and offer.price_cents is not None:
            dish_id = offer.dish.dish_id
            prices[dish_id] = min(offer.price_cents, prices.get(dish_id, offer.price_cents))
    price_raise = None
    if prices:
        limit = next(step for step in _PRICE_STEPS if step >= min(prices.values()))
        price_raise = PriceRaise(limit, sum(price <= limit for price in prices.values()))
    return NothingFits(tuple(blocker for blocker, _ in counts.most_common()), price_raise)
