"""Allowed values for catalog facts.

``catalog/rules-v1.md`` says the allowed values are in ``vocab_v1.json``.  That
file is kept outside the repository; the lists below match it exactly.  The
country list is ours: the original has none, so it holds the places catalog 1.0
uses.

Two things have no closed list: cuisine tags and ingredient names.  The rules
allow new ingredient names, so only their shape is checked.

A later release that needs a new value adds it here first, on purpose.
"""

from __future__ import annotations

from typing import Final

NONE: Final = "none"

FORMATS: Final = frozenset(
    {
        "baked dish",
        "bread or bun",
        "cake",
        "confection",
        "curry",
        "dip or spread",
        "dry noodles",
        "dumpling",
        "egg dish",
        "flatbread",
        "fried item",
        "frozen dessert",
        "meat plate",
        "noodle soup",
        "other",
        "pancake",
        "platter",
        "porridge or mash",
        "pudding",
        "raw or cured",
        "rice dish",
        "salad",
        "sandwich",
        "savory pastry",
        "seafood plate",
        "skewer",
        "soup",
        "stew",
        "stir-fry",
        "sushi",
        "sweet pastry",
        "sweet soup",
        "vegetable dish",
        "wrap or taco",
    }
)
ROLES: Final = frozenset(
    {
        "dessert",
        "main",
        "side",
        "small plate",
        "snack",
    }
)
PROTEINS: Final = frozenset(
    {
        "beef",
        "cheese",
        "chicken",
        "duck",
        "egg",
        "fish",
        "game",
        "goat",
        "lamb",
        "legume",
        "none",
        "offal",
        "pork",
        "shellfish",
        "tofu",
        "turkey",
        "veal",
    }
)
STARCHES: Final = frozenset(
    {
        "bread",
        "corn",
        "none",
        "other grain",
        "other noodle",
        "potato",
        "rice",
        "rice noodle",
        "root or plantain",
        "wheat dough",
        "wheat noodle",
    }
)
METHODS: Final = frozenset(
    {
        "baked",
        "boiled",
        "braised",
        "fried",
        "grilled",
        "pickled or cured",
        "poached",
        "raw",
        "roasted",
        "simmered",
        "smoked",
        "steamed",
        "stir-fried",
    }
)
TEMPERATURES: Final = frozenset(
    {
        "cold",
        "hot",
        "room",
    }
)
FLAVOURS: Final = frozenset(
    {
        "bitter",
        "briny",
        "cheesy",
        "fermented",
        "garlicky",
        "herbal",
        "meaty",
        "nutty",
        "smoky",
        "sour",
        "sweet",
        "warm-spiced",
    }
)
TEXTURES: Final = frozenset(
    {
        "brothy",
        "chewy",
        "creamy",
        "crispy",
        "crunchy",
        "flaky",
        "fluffy",
        "soft",
        "sticky",
        "tender",
    }
)
CONTAINS: Final = frozenset(
    {
        "alcohol",
        "beef",
        "dairy",
        "egg",
        "fish",
        "gluten",
        "nuts",
        "peanut",
        "pork",
        "sesame",
        "shellfish",
        "soy",
    }
)
MEAL_FITS: Final = frozenset(
    {
        "breakfast",
        "dinner",
        "either",
        "lunch",
    }
)
ADAPTATIONS: Final = frozenset(
    {
        "accompaniments",
        "form",
        "main ingredient",
        "seasoning or sauce",
        "technique",
    }
)
INGREDIENT_ROLES: Final = frozenset(
    {
        "aromatic",
        "base",
        "fat",
        "garnish",
        "seasoning",
        "souring",
    }
)
# Countries and places a dish can call home.  Territories such as Hong Kong and
# Puerto Rico count as their own places (rules v1.1).  A misspelt country would
# look like a new one and unlock a reward (D039), so this list is closed.
#
# Catalog 1.0 names two countries in two ways: "DR Congo" / "Democratic Republic of
# the Congo", and "Ivory Coast" / "Côte d'Ivoire".  Both spellings stay valid so
# 1.0 loads as it is.  A later release must settle on one of each before rewards
# are built, or one country could unlock two.
COUNTRIES: Final = frozenset(
    {
        "Afghanistan",
        "Albania",
        "Algeria",
        "Angola",
        "Argentina",
        "Armenia",
        "Aruba",
        "Australia",
        "Austria",
        "Azerbaijan",
        "Bahamas",
        "Bahrain",
        "Bangladesh",
        "Barbados",
        "Belarus",
        "Belgium",
        "Belize",
        "Bhutan",
        "Bolivia",
        "Bosnia and Herzegovina",
        "Brazil",
        "Brunei",
        "Bulgaria",
        "Cambodia",
        "Cameroon",
        "Canada",
        "Cape Verde",
        "Chile",
        "China",
        "Colombia",
        "Costa Rica",
        "Croatia",
        "Cuba",
        "Curaçao",
        "Cyprus",
        "Czechia",
        "Côte d'Ivoire",
        "DR Congo",
        "Democratic Republic of the Congo",
        "Denmark",
        "Djibouti",
        "Dominican Republic",
        "Ecuador",
        "Egypt",
        "El Salvador",
        "Eritrea",
        "Estonia",
        "Ethiopia",
        "Fiji",
        "Finland",
        "France",
        "French Polynesia",
        "Georgia",
        "Germany",
        "Ghana",
        "Greece",
        "Grenada",
        "Guadeloupe",
        "Guam",
        "Guatemala",
        "Guyana",
        "Haiti",
        "Honduras",
        "Hong Kong",
        "Hungary",
        "Iceland",
        "India",
        "Indonesia",
        "Iran",
        "Iraq",
        "Ireland",
        "Israel",
        "Italy",
        "Ivory Coast",
        "Jamaica",
        "Japan",
        "Jordan",
        "Kazakhstan",
        "Kenya",
        "Kosovo",
        "Kuwait",
        "Kyrgyzstan",
        "Laos",
        "Latvia",
        "Lebanon",
        "Liberia",
        "Libya",
        "Lithuania",
        "Luxembourg",
        "Macau",
        "Madagascar",
        "Malawi",
        "Malaysia",
        "Maldives",
        "Mali",
        "Malta",
        "Martinique",
        "Mauritius",
        "Mexico",
        "Moldova",
        "Monaco",
        "Mongolia",
        "Montenegro",
        "Morocco",
        "Mozambique",
        "Myanmar",
        "Nepal",
        "Netherlands",
        "New Zealand",
        "Nicaragua",
        "Nigeria",
        "North Korea",
        "North Macedonia",
        "Norway",
        "Oman",
        "Pakistan",
        "Palestine",
        "Panama",
        "Paraguay",
        "Peru",
        "Philippines",
        "Poland",
        "Portugal",
        "Puerto Rico",
        "Qatar",
        "Republic of the Congo",
        "Romania",
        "Russia",
        "Réunion",
        "Samoa",
        "Saudi Arabia",
        "Senegal",
        "Serbia",
        "Sierra Leone",
        "Singapore",
        "Slovakia",
        "Slovenia",
        "Somalia",
        "South Africa",
        "South Korea",
        "South Sudan",
        "Spain",
        "Sri Lanka",
        "Sudan",
        "Suriname",
        "Sweden",
        "Switzerland",
        "Syria",
        "São Tomé and Príncipe",
        "Taiwan",
        "Tajikistan",
        "Tanzania",
        "Thailand",
        "Tibet",
        "Togo",
        "Tonga",
        "Trinidad and Tobago",
        "Tunisia",
        "Turkey",
        "Turkmenistan",
        "Uganda",
        "Ukraine",
        "United Arab Emirates",
        "United Kingdom",
        "United States",
        "Uruguay",
        "Uzbekistan",
        "Venezuela",
        "Vietnam",
        "Yemen",
        "Zimbabwe",
    }
)
