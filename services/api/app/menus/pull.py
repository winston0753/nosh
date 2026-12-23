"""Reading a MealMe pull from disk.  No database.

A pull has one folder per area, holding ``restaurants.csv``, ``search/``,
``menus_raw/`` (missing in older pulls), ``menus/`` and, once the matching
script has run, ``dish_matches.csv``.

A store that cannot be used is skipped and listed.  A problem that puts a whole
area in doubt, such as matches made from other menus, refuses the pull.
"""

from __future__ import annotations

import csv
import json
from collections import Counter, defaultdict
from collections.abc import Collection, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Final

from pydantic import BaseModel, ConfigDict, ValidationError

from app.core.errors import NoshError

# The tiers that match_dishes.py writes for a line with a dish.
MATCH_TIERS: Final = frozenset({"strong", "exact_other_country", "likely", "weak", "family"})
NO_MATCH: Final = "none"
FEW_ITEMS: Final = 10
HIGH_PRICE_CENTS: Final = 150_00
_MAX_CENTS: Final = 2**31 - 1

# Why a store was skipped.
REVIEW: Final = "match needs review"
NOT_MATCHED: Final = "not matched"
UNREADABLE: Final = "files cannot be used"
SHARED_ID: Final = "one MealMe id for several restaurants"
EMPTY: Final = "empty menu"
NO_LOCATION: Final = "no coordinates"
OTHER_SERVICE: Final = "not from Grubhub"

# The delivery service whose menus the pull asked for.  MealMe's store ids are
# read as that service's ids.
_SERVICE: Final = "grubhub"


@dataclass(frozen=True)
class PulledItem:
    provider_item_id: str | None
    section: str | None
    name: str
    description: str | None
    price_cents: int | None
    source_url: str | None
    dish_id: int | None = None
    match_tier: str | None = None


@dataclass(frozen=True)
class PulledStore:
    """One store as MealMe describes it.  ``key`` is our ``<area>/<slug>``.

    The coordinates are not independent evidence of where the store is: see
    ``_coordinates``.
    """

    key: str
    provider_place_id: str
    name: str
    address: str | None
    longitude: float
    latitude: float
    retrieved_at: datetime
    items: tuple[PulledItem, ...]


@dataclass
class Pull:
    stores: list[PulledStore] = field(default_factory=list)
    areas: set[str] = field(default_factory=set)
    # Every dish number in the matches of the areas read.
    dish_ids: set[int] = field(default_factory=set)
    # (store, reason, detail)
    skipped: list[tuple[str, str, str]] = field(default_factory=list)
    restaurants: int = 0
    without_menu_file: int = 0
    # The counts below cover only the stores whose lines were read.
    duplicate_lines: int = 0
    unnamed_lines: int = 0
    # Lines that the pull itself marks ``unreadable``.
    unreadable_lines: int = 0
    zero_prices: int = 0
    unreadable_prices: int = 0


class _Line(BaseModel):
    model_config = ConfigDict(coerce_numbers_to_str=True)

    line_id: str
    section: str | None = None
    name: str | None = None
    description: str | None = None
    price: str | None = None
    source_url: str | None = None
    unreadable: bool | None = None


class _Menu(BaseModel):
    model_config = ConfigDict(coerce_numbers_to_str=True)

    slug: str
    match_verdict: str | None = None
    mealme_id: str | None = None
    retrieved_on: date | None = None
    items: list[_Line] | None = None


class _Unusable(Exception):
    """This store cannot be loaded; the others can."""


def _refuse(code: str, message: str) -> NoshError:
    return NoshError(code=code, message=message, status_code=422)


def _clean(value: object) -> str:
    """Trim, and drop characters that PostgreSQL text cannot hold."""
    text = value if isinstance(value, str) else ""
    return text.replace("\x00", "").encode("utf-8", "ignore").decode("utf-8").strip()


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_bytes())
    except ValueError as exc:
        raise _Unusable(f"{path.parent.name}/{path.name} is not valid JSON") from exc


def _read_csv(path: Path, code: str) -> Iterator[dict[str, Any]]:
    """Yield a CSV file's rows.  A byte order mark, as Excel writes, is dropped."""
    try:
        with path.open(newline="", encoding="utf-8-sig") as file:
            yield from csv.DictReader(file)
    except (UnicodeDecodeError, csv.Error) as exc:
        raise _refuse(code, f"{path} is not a readable UTF-8 CSV file") from exc


def _dig(document: Any, *keys: str) -> Any:
    for key in keys:
        document = document.get(key) if isinstance(document, dict) else None
    return document


def parse_price(text: str | None) -> tuple[int | None, bool]:
    """Return the price in cents (0 included) and whether it could be read."""
    if text is None or not text.strip():
        return None, True
    try:
        cents = Decimal(text.strip()) * 100
        whole = int(cents)
    except (InvalidOperation, ValueError, OverflowError):
        return None, False
    if whole != cents or not 0 <= whole <= _MAX_CENTS:
        return None, False
    return whole, True


def _read_menu(path: Path) -> _Menu:
    try:
        menu = _Menu.model_validate(_read_json(path))
    except ValidationError as exc:
        where = ".".join(str(part) for part in exc.errors()[0]["loc"])
        raise _Unusable(f"menus/{path.name} has an unexpected value at {where or 'top'}") from exc
    if menu.slug != path.stem:
        raise _Unusable(f"menus/{path.name} is for {menu.slug!r}")
    return menu


def _find_store(area: Path, slug: str, provider_id: str) -> tuple[dict[str, Any] | None, set[str]]:
    """Return the matched store from the search answer, or from the retry's.

    Also return the ids of the delivery services named for it, if any.
    """
    for name in (f"{slug}.json", f"{slug}.retry.json"):
        path = area / "search" / name
        data = _dig(_read_json(path), "response", "data") if path.exists() else None
        found = _dig(data, "restaurants")
        for store in found if isinstance(found, list) else []:
            if isinstance(store, dict) and str(store.get("id")) == provider_id:
                services = (_dig(data, "service", "id"), _dig(store, "service", "id"))
                return store, {str(service) for service in services if service is not None}
    return None, set()


def _coordinates(store: dict[str, Any] | None) -> tuple[float, float] | None:
    """Return the (longitude, latitude) in the store's ``location``.

    This is the geocoded street address we searched with, not a coordinate that
    MealMe holds for the store: in the real pull it was identical to the search
    centre for all 272 stores returned by 2026-12-22.  So it cannot confirm that
    the right store was matched.  A store without a ``location`` is skipped.
    """
    longitude = _dig(store, "location", "longitude")
    latitude = _dig(store, "location", "latitude")
    for value in (longitude, latitude):
        if not isinstance(value, int | float) or isinstance(value, bool):
            return None
    if (longitude, latitude) == (0, 0):
        return None
    if not (-180 <= longitude <= 180 and -90 <= latitude <= 90):
        return None
    return float(longitude), float(latitude)


def _provider_item_ids(
    area: Path, slug: str, provider_id: str
) -> dict[tuple[str, str, int | None], list[str]]:
    """Return MealMe's item ids by name, description and price, in menu order.

    The normalized menu does not carry them.
    """
    path = area / "menus_raw" / f"{slug}.json"
    if not path.exists():
        return {}
    data = _dig(_read_json(path), "response", "data")
    answered_for = _dig(data, "restaurantId")
    if answered_for is not None and str(answered_for) != provider_id:
        raise _Unusable(f"menus_raw/{path.name} is the menu of another MealMe store")
    items = _dig(data, "items")
    ids: dict[tuple[str, str, int | None], list[str]] = defaultdict(list)
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and isinstance(item.get("id"), str | int):
            cents = item.get("priceCents")
            if isinstance(cents, dict | list):
                raise _Unusable(f"menus_raw/{path.name} has a priceCents that is not a number")
            key = (_clean(item.get("name")), _clean(item.get("description")), cents)
            ids[key].append(_clean(str(item["id"])))
    return ids


def _read_matches(path: Path) -> dict[str, tuple[str, int | None, str | None]]:
    """Return the menu name, dish number and tier for each line."""
    if not path.exists():
        raise _refuse(
            "menu_matches_missing",
            f"{path} does not exist. Run match_dishes.py on the area, or load --without-matches.",
        )
    matches: dict[str, tuple[str, int | None, str | None]] = {}
    for row in _read_csv(path, "menu_matches_invalid"):
        try:
            line_id, dish, tier = row["line_id"], row["dish_n"], row["tier"]
            dish_id = int(dish) if dish else None
            if line_id in matches or tier not in (MATCH_TIERS if dish_id else {NO_MATCH}):
                raise ValueError
            matches[line_id] = (_clean(row["menu_name"]), dish_id, tier if dish_id else None)
        except (KeyError, TypeError, ValueError) as exc:
            raise _refuse(
                "menu_matches_invalid", f"{path} has an unexpected row: {row.get('line_id')}"
            ) from exc
    return matches


def _read_items(
    area: Path,
    menu: _Menu,
    provider_id: str,
    matches: dict[str, tuple[str, int | None, str | None]] | None,
    pull: Pull,
) -> tuple[PulledItem, ...]:
    ids = _provider_item_ids(area, menu.slug, provider_id)
    items: list[PulledItem] = []
    # The price as written: two prices that cannot be read are not the same price.
    seen: set[tuple[str, str, str, str]] = set()
    counts: Counter[str] = Counter()
    for line in menu.items or []:
        name, section, description = map(_clean, (line.name, line.section, line.description))
        cents, readable = parse_price(line.price)
        same = ids.get((name, description, cents))
        provider_item_id = same.pop(0) if same else None
        if line.unreadable:
            counts["marked"] += 1
            continue
        if not name:
            counts["unnamed"] += 1
            continue
        identity = (section, name, description, _clean(line.price))
        if identity in seen:
            counts["duplicate"] += 1
            continue
        seen.add(identity)
        counts["zero"] += cents == 0
        counts["unreadable"] += not readable
        dish_id = tier = None
        if matches is not None:
            matched_name, dish_id, tier = matches.get(line.line_id, (None, None, None))
            # Line numbers are positions, so a newer menu can reuse one.
            if matched_name != name:
                raise _refuse(
                    "menu_matches_stale",
                    f"{area.name}/dish_matches.csv does not fit line {line.line_id} of the menu. "
                    "Run match_dishes.py on the area again, or load --without-matches.",
                )
        items.append(
            PulledItem(
                provider_item_id=provider_item_id,
                section=section or None,
                name=name,
                description=description or None,
                price_cents=cents or None,
                source_url=_clean(line.source_url) or None,
                dish_id=dish_id,
                match_tier=tier,
            )
        )
    pull.unreadable_lines += counts["marked"]
    pull.unnamed_lines += counts["unnamed"]
    pull.duplicate_lines += counts["duplicate"]
    pull.zero_prices += counts["zero"]
    pull.unreadable_prices += counts["unreadable"]
    return tuple(items)


def _read_store(
    area: Path,
    menu: _Menu,
    matches: dict[str, tuple[str, int | None, str | None]] | None,
    pull: Pull,
) -> None:
    key, provider_id = f"{area.name}/{menu.slug}", menu.mealme_id
    if menu.retrieved_on is None or not provider_id:
        raise _Unusable("the menu lacks its MealMe id or retrieval date")
    if _clean(provider_id) != provider_id:
        raise _Unusable("the MealMe id has characters that cannot be stored")
    # A later pull never replaces a newer one, so a date in the future would
    # keep this menu for good.  A day of slack covers time zones.
    if menu.retrieved_on > (datetime.now(UTC) + timedelta(days=1)).date():
        raise _Unusable(f"the retrieval date {menu.retrieved_on} is in the future")
    store, services = _find_store(area, menu.slug, provider_id)
    if services - {_SERVICE}:
        pull.skipped.append((key, OTHER_SERVICE, ", ".join(sorted(services))))
        return
    coordinates = _coordinates(store)
    if store is None or coordinates is None:
        pull.skipped.append((key, NO_LOCATION, ""))
        return
    name = _clean(store.get("name"))
    if not name:
        raise _Unusable("the matched store has no name")
    items = _read_items(area, menu, provider_id, matches, pull)
    if not items:
        pull.skipped.append((key, EMPTY, "no line can be used"))
        return
    pull.stores.append(
        PulledStore(
            key=key,
            provider_place_id=provider_id,
            name=name,
            address=_clean(store.get("address")) or None,
            longitude=coordinates[0],
            latitude=coordinates[1],
            retrieved_at=datetime.combine(menu.retrieved_on, time(), UTC),
            items=items,
        )
    )


def read_pull(
    root: Path, *, accept_review: Collection[str] = (), with_matches: bool = True
) -> Pull:
    """Read every area under ``root``.

    ``accept_review`` names ``<area>/<slug>`` stores to load although their
    match still needs review.
    """
    areas = sorted(path.parent for path in root.glob("*/menus") if path.is_dir())
    if not areas:
        raise _refuse("menu_pull_empty", f"{root} has no <area>/menus folder")

    pull = Pull()
    selected: list[tuple[Path, _Menu]] = []
    not_accepted = set(accept_review)
    for area in areas:
        csv_path = area / "restaurants.csv"
        if not csv_path.exists():
            raise _refuse("menu_pull_incomplete", f"{csv_path} does not exist")
        slugs = {row.get("slug") for row in _read_csv(csv_path, "menu_pull_invalid")}
        if None in slugs:
            raise _refuse("menu_pull_invalid", f"{csv_path} has a row without a slug")
        pull.areas.add(area.name)
        paths = sorted((area / "menus").glob("*.json"))
        pull.restaurants += len(slugs)
        pull.without_menu_file += len(slugs - {path.stem for path in paths})
        for path in paths:
            key = f"{area.name}/{path.stem}"
            try:
                menu = _read_menu(path)
                if path.stem not in slugs:
                    raise _Unusable("not in restaurants.csv")
            except _Unusable as exc:
                pull.skipped.append((key, UNREADABLE, str(exc)))
                continue
            if menu.match_verdict == "review" and key in not_accepted:
                not_accepted.remove(key)
            elif menu.match_verdict != "match":
                reason = REVIEW if menu.match_verdict == "review" else NOT_MATCHED
                pull.skipped.append((key, reason, ""))
                continue
            selected.append((area, menu))
    if not_accepted:
        raise _refuse(
            "menu_review_unneeded",
            f"Not waiting for review in this pull: {', '.join(sorted(not_accepted))}",
        )

    uses = Counter(menu.mealme_id for _, menu in selected if menu.mealme_id)
    by_area: dict[Path, list[_Menu]] = defaultdict(list)
    for area, menu in selected:
        key = f"{area.name}/{menu.slug}"
        if menu.mealme_id and uses[menu.mealme_id] > 1:
            pull.skipped.append((key, SHARED_ID, f"MealMe id {menu.mealme_id}"))
        elif not menu.items:
            pull.skipped.append((key, EMPTY, ""))
        else:
            by_area[area].append(menu)
    for area, menus in by_area.items():
        matches = _read_matches(area / "dish_matches.csv") if with_matches else None
        pull.dish_ids |= {dish for _, dish, _ in (matches or {}).values() if dish is not None}
        for menu in menus:
            try:
                _read_store(area, menu, matches, pull)
            except _Unusable as exc:
                pull.skipped.append((f"{area.name}/{menu.slug}", UNREADABLE, str(exc)))
    return pull
