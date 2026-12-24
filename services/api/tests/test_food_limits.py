"""The seven food limits (D063).  Hiding too much is acceptable; showing is not."""

from __future__ import annotations

import pytest

from app.recommendations.food_limits import FOOD_LIMITS, CatalogFacts, FoodLimit, shows_limited_food


def _facts(
    *ingredients: str,
    name: str = "Test dish",
    proteins: tuple[str, ...] = ("none",),
    contains: tuple[str, ...] = (),
    spice: int = 0,
) -> CatalogFacts:
    return CatalogFacts((name, *ingredients), frozenset(proteins), frozenset(contains), spice)


PLAIN = _facts("rice", "carrot")


def _hidden_by(facts: CatalogFacts, *menu: str) -> set[FoodLimit]:
    return {limit for limit in FOOD_LIMITS if shows_limited_food([limit], facts, menu)}


def test_a_plain_dish_passes_every_limit_and_no_limit_hides_nothing() -> None:
    assert _hidden_by(PLAIN, "Vegetable rice") == set()
    assert not shows_limited_food([], _facts(proteins=("pork",), spice=3), ["Spicy pork"])


@pytest.mark.parametrize(
    ("facts", "expected"),
    [
        (_facts(proteins=("pork",)), {"meat_and_fish", "pork"}),
        (_facts(proteins=("veal",)), {"meat_and_fish", "beef"}),
        (_facts(proteins=("chicken",)), {"meat_and_fish"}),
        (_facts(proteins=("something new",)), {"meat_and_fish"}),
        (_facts(proteins=("cheese",)), {"dairy"}),
        (_facts(contains=("fish",)), {"meat_and_fish", "fish"}),
        (_facts(contains=("shellfish",)), {"meat_and_fish", "shellfish"}),
        (_facts(contains=("dairy",)), {"dairy"}),
        (_facts(spice=1), set()),
        (_facts(spice=2), {"spicy"}),
        (_facts("fish sauce"), {"meat_and_fish", "fish"}),
        (_facts("dried anchovy"), {"meat_and_fish", "fish"}),
        (_facts("oyster sauce"), {"meat_and_fish", "shellfish"}),
        (_facts("lard"), {"meat_and_fish", "pork"}),
        (_facts("gelatin"), {"meat_and_fish", "pork", "beef"}),
        (_facts("chicken broth"), {"meat_and_fish"}),
        (_facts("stock"), {"meat_and_fish"}),
        (_facts("ghee"), {"dairy"}),
        # The catalog has a spice level, so its own wording does not count.
        (_facts("jalapeno"), set()),
    ],
)
def test_catalog_facts_hide_a_dish(facts: CatalogFacts, expected: set[FoodLimit]) -> None:
    assert _hidden_by(facts) == expected


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("Fried Rice with BACON", {"meat_and_fish", "pork"}),
        ("Tofu, minced pork", {"meat_and_fish", "pork"}),
        ("Rib-eye rice", {"meat_and_fish", "pork", "beef"}),
        ("Ribeyes", {"meat_and_fish", "beef"}),
        ("Pan-seared sea bass", {"meat_and_fish", "fish"}),
        ("Swordfish", {"meat_and_fish", "fish"}),
        ("Two prawns", {"meat_and_fish", "shellfish"}),
        ("Seafood rice", {"meat_and_fish", "fish", "shellfish"}),
        ("Jamón y queso", {"meat_and_fish", "pork", "dairy"}),
        ("Crème fraîche", {"dairy"}),
        ("Cheesy rice", {"dairy"}),
        ("Spicy rice", {"spicy"}),
        ("Rice, extra  hot", {"spicy"}),
        ("牛肉飯", {"meat_and_fish", "pork", "beef"}),
        ("蝦仁炒飯", {"meat_and_fish", "shellfish"}),
        ("香辣豆腐", {"spicy"}),
    ],
)
def test_menu_wording_hides_a_dish(line: str, expected: set[FoodLimit]) -> None:
    assert _hidden_by(PLAIN, "Rice", line) == expected


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("Oyster mushrooms", set()),
        ("Beefsteak tomato", set()),
        ("Crab apple", set()),
        ("Coconut milk, coconut cream", set()),
        ("Peanut butter", set()),
        ("Butternut squash and eggplant", set()),
        ("Kidney beans in vegetable broth", set()),
        ("Goat cheese", {"dairy"}),
        # The false friend does not hide what stands beside it.
        ("Coconut milk, cream", {"dairy"}),
        ("Oyster, mushroom", {"meat_and_fish", "shellfish"}),
        ("Oyster mushrooms and oysters", {"meat_and_fish", "shellfish"}),
        # Hidden although it need not be.
        ("Vegetarian chicken", {"meat_and_fish"}),
    ],
)
def test_false_friends(line: str, expected: set[FoodLimit]) -> None:
    assert _hidden_by(PLAIN, line) == expected


# Words that menus use, by the limits that each must be hidden from.
_MENU_WORDS: dict[tuple[FoodLimit, ...], str] = {
    ("shellfish",): """
        crabmeat, crabcakes, mariscos, pulpo, gambas, langosta, mejillones, calamares, cioppino,
        geoduck, shrimp-stuffed, siu mai, har gow, camarones al ajillo, ebi fry, haemul pajeon,
        tom yum, ceviche, vongole, moules, clamcakes, sushi, 蜆, 蚬, 螺, 鮑, 鲍, 海參, 海参, 扇貝
    """,
    ("fish",): """
        mariscos, fishcake, fishballs, seabass, cioppino, albacore, saba, boquerones, atún, sushi,
        papaya salad, bangus, eomuk, chả cá, unagi, tataki, baccalà, 吞拿, 鱈, 鳕, 三文魚
    """,
    ("pork",): """
        lap cheong, lup cheong, tocino, longaniza, pernil, cochinita, siu mai, salame, patty,
        porkchop, baconburger, samgyupsal, thịt nướng, sisig, wonton, xiao long bao, moo shu,
        sausages, dan dan, 培根, 火腿, 香腸, 香肠, 臘腸, 腊肠, 叉燒Pork
    """,
    ("beef",): """
        burger, smashburgers, cheeseburger, patties, carpaccio, kebab, kabobs, keema, lomo, bœuf,
        beefsteak, bún bò, bulgogi, suadero, köfte, kibbeh, au jus, galbitang, 香腸, 牛腩
    """,
    ("dairy",): """
        Swiss, chèvre, oaxaca, stilton, comté, milkshake, buttercream, fromage, quesabirria, raita,
        elote, dahi, pesto, cacio e pepe, crab rangoon, cheesecake, bleu, 忌廉, 牛油, 黄油
    """,
    ("spicy",): """
        chili, chiles, chilli, chilies, thai chili, hot sauce, gochujang, chipotle, cayenne,
        harissa, picante, camarones a la diabla, kung pao, jalapeños, bird's eye, bird’s eye,
        nashville, 🌶️, 🌶, 宮保, 宫保, 麻辣
    """,
    (): "wings, pavo, geese, pollo, chicken katsu, murgh, yakitori, gosht, skewers, 雞翅, 鸡翅",
}


@pytest.mark.parametrize(
    ("limits", "word"),
    [(limits, word.strip()) for limits, words in _MENU_WORDS.items() for word in words.split(",")],
)
def test_menu_words_of_many_cuisines(limits: tuple[FoodLimit, ...], word: str) -> None:
    hidden_by = _hidden_by(PLAIN, f"House {word} plate")
    assert hidden_by.issuperset(limits)
    # Meat, fish and shellfish are also what a vegetarian does not eat.
    assert ("meat_and_fish" in hidden_by) or limits in (("dairy",), ("spicy",))


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("Burger", {"meat_and_fish", "beef"}),
        ("Turkey burger", {"meat_and_fish"}),
        ("Crispy fish burgers", {"meat_and_fish", "fish"}),
        ("Veggie burger", set()),
        ("Black bean patty", set()),
        ("Burger, veggie", {"meat_and_fish", "beef"}),
        ("Veggie burger or beef burger", {"meat_and_fish", "beef"}),
        ("Veggie burger with bacon", {"meat_and_fish", "pork"}),
        ("Gai lan and Swiss chard", set()),
        ("Goat cheese and butter beans", {"dairy"}),
    ],
)
def test_a_burger_is_beef_unless_named_otherwise(line: str, expected: set[FoodLimit]) -> None:
    assert _hidden_by(PLAIN, line) == expected


@pytest.mark.parametrize(
    "claim", ["Suitable for vegetarians", "Vegetarian", "Vegan", "Dairy-free", "No pork", "Mild"]
)
def test_a_claim_on_the_menu_lifts_nothing(claim: str) -> None:
    menu = ("Spicy bacon with cheese", claim)
    assert _hidden_by(PLAIN, *menu) >= {"meat_and_fish", "pork", "dairy", "spicy"}
    fish = _facts(proteins=("fish",), contains=("dairy",), spice=3)
    assert _hidden_by(fish, claim) >= {"meat_and_fish", "fish", "dairy", "spicy"}
