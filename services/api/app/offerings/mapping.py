"""Mapping a menu line to a catalog dish (D054).  Pure: no database, no model call.

The order is D054's:

1. The line's own name and description.  The name is a dish's name or alias, or
   it names only a kind of dish ("fried rice") and the name or description also
   says which one ("Yangzhou").
2. The restaurant's cuisine, only if it points to exactly one dish.
3. Otherwise the owner is asked, once per restaurant and kind of dish.

Names are compared whole, never by similarity: a line that only resembles a
dish is ``NOT_IN_CATALOG``.  A protein the restaurant lets you choose ("chicken
pad thai") is reported beside the dish and never makes it another dish (D040).

Which words count as a protein or as decoration, and what makes a description
clear enough, are readings of D054 recorded in D057, not owner decisions.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from collections import defaultdict
from collections.abc import Collection, Iterable, Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import Final

Words = tuple[str, ...]


class Method(StrEnum):
    """How a line was mapped.  The values are stored."""

    NAME = "name"
    ALIAS = "alias"
    DESCRIPTION = "description"
    INFERRED = "inferred_from_cuisine"
    OWNER = "owner"


class Outcome(StrEnum):
    MAPPED = "mapped"
    ASK_OWNER = "ask_owner"
    NOT_IN_CATALOG = "not_in_catalog"


@dataclass(frozen=True)
class CatalogDish:
    id: int
    name: str
    aliases: tuple[str, ...] = ()
    cuisine_tags: tuple[str, ...] = ()
    ingredients: tuple[str, ...] = ()
    proteins: tuple[str, ...] = ()


@dataclass(frozen=True)
class Mapping:
    """What one line means.

    ``kind`` is the kind of dish the owner is asked about and ``candidates`` the
    dishes it could be.  Both are empty unless the owner is asked.
    """

    outcome: Outcome
    dish_id: int | None = None
    method: Method | None = None
    protein: str | None = None
    kind: str | None = None
    candidates: tuple[int, ...] = ()


# Words a restaurant puts around a dish's name to offer a choice of protein.
_PROTEINS: Final = frozenset(
    {
        *("beef", "chicken", "duck", "lamb", "pork", "prawn", "seafood", "shrimp"),
        *("tofu", "vegetable", "veggie"),
    }
)
# In a dish's own name these too say what it is made of.
_NAMED_PROTEINS: Final = _PROTEINS | {
    *("crab", "fish", "goat", "lobster", "mutton", "oyster", "salmon", "squid", "tuna", "turkey"),
}
_SAME_PROTEIN: Final = {"prawn": "shrimp", "veggie": "vegetable"}
# The catalog's word for these.
_CATALOG_PROTEIN: Final = {"shrimp": "shellfish", "seafood": "shellfish"}
# Words around a name that do not change what is eaten.
_DECORATION: Final = frozenset(
    {
        *("authentic", "choice", "classic", "dinner", "famous", "half", "homemade", "house"),
        *("kid", "large", "lunch", "medium", "our", "regular", "side", "small", "special"),
        "traditional",
    }
)
# Dropped at an edge only together with a word above: "pad thai with chicken".
_LINKS: Final = frozenset({"with", "w", "and", "or", "of"})
# "Fish and chips" is not a kind of chips, nor "sopa de tortilla" of tortilla.
_JOINERS: Final = _LINKS | {"al", "con", "de", "in", "on", "over", "y"}

# "12. ", "S6." and "A1 ", but not "7 Up".
_MENU_CODE: Final = re.compile(
    r"^\s*#?\s*(?:[A-Za-z]{1,2}-?\d{1,3}(?:[.):]\s*|\s+)|\d{1,3}[.):]\s*)(?=[^\d\s])"
)
_PARENTHESES: Final = re.compile(r"\([^()]*\)|\[[^\[\]]*\]")
_APOSTROPHES: Final = re.compile("['\u2018\u2019\u02bc`]")
_ACCENTS: Final = re.compile("[\u0300-\u036f]")


def _singular(word: str) -> str:
    """Fold a plural.  Only the same result on both sides matters, not the spelling."""
    if word.isascii() and len(word) > 4 and word.endswith("ie"):
        return word[:-2] + "y"
    if len(word) <= 3 or not word.isascii() or word.endswith(("ss", "us", "is")):
        return word
    if word.endswith("ies") and len(word) > 4:
        return word[:-3] + "y"
    if word.endswith(("ches", "shes", "sses", "xes", "oes")):
        return word[:-2]
    return word[:-1] if word.endswith("s") else word


def words(text: str) -> Words:
    """Split a name into comparable words: no case, accents, punctuation or plural."""
    plain = _ACCENTS.sub("", unicodedata.normalize("NFKD", text))
    plain = _APOSTROPHES.sub("", unicodedata.normalize("NFKC", plain).casefold())
    plain = plain.replace("&", " and ")
    return tuple(_singular(word) for word in re.split(r"[\W_]+", plain, flags=re.UNICODE) if word)


def line_key(name: str, description: str | None) -> str:
    """Identify a line by its text, so that a review can tell whether it changed."""
    return hashlib.sha256(f"{name}\0{description or ''}".encode()).hexdigest()


def _contains(text: Words, phrase: Words) -> bool:
    size = len(phrase)
    return any(text[at : at + size] == phrase for at in range(len(text) - size + 1))


def _readings(name: str) -> list[tuple[Words, Words]]:
    """The ways to read a menu name, the most literal first.

    Beside each are the proteins in the brackets it leaves out: "Balti (Vegetable)"
    is no more a chicken balti than "Vegetable Balti" is.
    """
    plain = _PARENTHESES.sub(" ", name)
    left_out = words(" ".join(_PARENTHESES.findall(name)))
    proteins = tuple(word for word in left_out if word in _NAMED_PROTEINS)
    texts = [(name, ()), (plain, proteins)]
    texts += [(_MENU_CODE.sub("", text), hidden) for text, hidden in texts]
    readings = [(words(text), hidden) for text, hidden in texts]
    # "Mapo Tofu 麻婆豆腐" names one dish twice.
    readings += [(tuple(word for word in read if word.isascii()), h) for read, h in readings]
    return [reading for reading in dict.fromkeys(readings) if reading[0]]


def _without_edges(reading: Words, hidden: Words) -> Iterator[list[tuple[Words, str | None]]]:
    """Yield what is left after taking protein and decoration words off the ends.

    Each step takes off one word more, so the longest name that fits wins.  Beside
    it are the proteins taken off, and the ``hidden`` ones from brackets.
    """
    loose = _PROTEINS | _DECORATION | _LINKS
    front = next((n for n, word in enumerate(reading) if word not in loose), len(reading))
    back = next((n for n, word in enumerate(reversed(reading)) if word not in loose), len(reading))
    for removed in range(front + back + 1):
        step = []
        for start in range(max(0, removed - back), min(front, removed) + 1):
            end = len(reading) - (removed - start)
            rest = reading[start:end]
            taken = reading[:start], reading[end:]
            if not rest:
                continue
            # A link goes only together with a word it links, and never stays behind.
            if (start and rest[0] in _JOINERS) or (reading[end:] and rest[-1] in _JOINERS):
                continue
            if any(edge and set(edge) <= _LINKS for edge in taken):
                continue
            proteins = [word for edge in taken for word in edge if word in _PROTEINS]
            step.append((rest, " ".join(dict.fromkeys((*proteins, *hidden))) or None))
        yield step


def _proteins_in(text: Iterable[str]) -> frozenset[str]:
    return frozenset(_SAME_PROTEIN.get(word, word) for word in text if word in _NAMED_PROTEINS)


class Catalog:
    """The dishes a line can be mapped to, by name.

    Leave out merged dishes (a merge copies their names to the target) and those
    that cannot be ordered.
    """

    def __init__(self, dishes: Iterable[CatalogDish]) -> None:
        self._names: dict[Words, set[int]] = defaultdict(set)
        self._aliases: dict[Words, set[int]] = defaultdict(set)
        self._tags: dict[int, frozenset[Words]] = {}
        # The proteins in the dish's own name ("chicken" of "Chicken balti"), and
        # those the catalog says it has.
        self._proteins: dict[int, frozenset[str]] = {}
        self._catalog_proteins: dict[int, frozenset[str]] = {}
        self._own_name: dict[int, Words] = {}
        # kind -> dish -> the words that tell the dish from others of its kind
        self._kinds: dict[Words, dict[int, set[Words]]] = defaultdict(lambda: defaultdict(set))
        ingredients: set[Words] = set()
        for dish in dishes:
            self._tags[dish.id] = frozenset(words(tag) for tag in dish.cuisine_tags)
            self._own_name[dish.id] = words(dish.name)
            self._proteins[dish.id] = _proteins_in(words(dish.name))
            self._catalog_proteins[dish.id] = frozenset(dish.proteins)
            ingredients |= {words(ingredient) for ingredient in dish.ingredients}
            for name in (dish.name, *dish.aliases):
                key = words(name)
                if not key:
                    continue
                (self._names if name == dish.name else self._aliases)[key].add(dish.id)
                for at in range(1, len(key)):
                    if key[at - 1] not in _JOINERS and key[at] not in _JOINERS:
                        self._kinds[key[at:]][dish.id].add(key[:at])
        # One dish is not a kind, and neither is an ingredient ("rice") or a protein.
        for kind in list(self._kinds):
            alone = len(self._kinds[kind]) < 2
            if alone or kind in ingredients or set(kind) <= _PROTEINS | _DECORATION:
                del self._kinds[kind]

    def map_line(
        self, name: str, description: str | None = None, cuisines: Collection[str] = ()
    ) -> Mapping:
        """Map one line.  ``cuisines`` are the restaurant's, written as catalog cuisine tags."""
        steps = [step for reading in _readings(name) for step in _without_edges(*reading)]
        shared: tuple[int, ...] = ()
        kind: tuple[Words, str | None] | None = None
        for step in steps:
            for index, method in ((self._names, Method.NAME), (self._aliases, Method.ALIAS)):
                found = {dish: protein for rest, protein in step for dish in index.get(rest, ())}
                if len(found) == 1:
                    ((dish_id, protein),) = found.items()
                    if self.contradicts(dish_id, protein):
                        continue
                    return Mapping(Outcome.MAPPED, dish_id, method, protein)
                if found and not shared:
                    # A name that several dishes share says as little as a kind does.
                    shared = tuple(sorted(found))
                    kind = next((r, p) for r, p in step if r in index)
            # The barest kind: a protein is a choice, so "chicken fried rice" asks
            # the same question as "fried rice".
            for rest, protein in step:
                shorter = kind is None or len(rest) < len(kind[0])
                if not shared and shorter and rest in self._kinds:
                    kind = rest, protein
        if kind is None:
            return Mapping(Outcome.NOT_IN_CATALOG)
        rest, protein = kind
        candidates = shared or tuple(sorted(self._kinds[rest]))
        possible = tuple(dish for dish in candidates if not self.contradicts(dish, protein))

        described = self._described(rest, possible, (words(name), words(description or "")))
        if described is not None:
            return Mapping(Outcome.MAPPED, described, Method.DESCRIPTION, protein)
        inferred = self._inferred(rest, possible, cuisines)
        if inferred is not None:
            return Mapping(Outcome.MAPPED, inferred, Method.INFERRED, protein)
        return Mapping(
            Outcome.ASK_OWNER, protein=protein, kind=" ".join(rest), candidates=candidates
        )

    def contradicts(self, dish_id: int, protein: str | None) -> bool:
        """Tell whether the dish is named after another protein than the line's.

        "Vegetable balti" is not the restaurant's version of "Chicken balti".  "Pork
        mapo tofu" is one of "Mapo tofu", because the catalog says that has pork.

        False for a dish that is not in this catalog.
        """
        named = self._proteins.get(dish_id)
        if protein is None or not named:
            return False
        chosen = _proteins_in(protein.split())
        in_catalog_words = {_CATALOG_PROTEIN.get(word, word) for word in chosen}
        return not chosen & named and not in_catalog_words & self._catalog_proteins[dish_id]

    def _qualifiers(self, kind: Words, dish_id: int) -> set[Words]:
        return self._kinds[kind][dish_id] if kind in self._kinds else set()

    def _described(
        self, kind: Words, candidates: tuple[int, ...], texts: tuple[Words, ...]
    ) -> int | None:
        """Return the one candidate that the text names in full or as "<which> style".

        "Yangzhou fried rice" also says "fried rice" of other dishes, so the
        longest name wins, and only if it covers every shorter one.
        """
        said: dict[int, Words] = {}
        for dish_id in candidates:
            for which in self._qualifiers(kind, dish_id):
                phrases = ((*which, *kind), (*which, "style"))
                if any(_contains(text, phrase) for text in texts for phrase in phrases):
                    said[dish_id] = max(said.get(dish_id, ()), which, key=len)
        if not said:
            return None
        best = max(said, key=lambda dish_id: len(said[dish_id]))
        others = (which for dish_id, which in said.items() if dish_id != best)
        if all(which != said[best] and _contains(said[best], which) for which in others):
            return best
        return None

    def _inferred(
        self, kind: Words, candidates: tuple[int, ...], cuisines: Collection[str]
    ) -> int | None:
        """Return the one candidate that the restaurant's cuisine points to.

        That is the only candidate with one of these cuisines, or, among several,
        the only one named after it: the Thai "fried rice" is "Thai fried rice",
        although other fried rice dishes are Thai too.

        The dish's own name must end in the kind.  One known by it only through an
        alias is a different thing too often: "sandwich" at an Indian restaurant
        is not "Bombay masala toast".
        """
        wanted = {words(cuisine) for cuisine in cuisines}
        fits = [dish_id for dish_id in candidates if self._tags[dish_id] & wanted]
        if len(fits) > 1:
            fits = [dish_id for dish_id in fits if self._qualifiers(kind, dish_id) & wanted]
        if len(fits) != 1 or self._own_name[fits[0]][-len(kind) :] != kind:
            return None
        return fits[0]
