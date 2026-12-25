"""Dish identity: redirects and merges (D040, D046).

A split needs no code of its own: it is a new dish with a new number, and
nothing about the existing dish or anything recorded against it moves.

Nothing here commits.  The caller commits once (the direction of D038).
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from typing import Final

from sqlalchemy import func, insert, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog.models import BASE_LINK_FACTS, MARK_GENERATED, Dish, DishAlias, DishFactMark
from app.catalog.records import clean_aliases
from app.core.errors import NoshError, NotFoundError

# Arbitrary fixed number: "nosh" in ASCII.
_CATALOG_LOCK: Final = 0x6E6F7368


async def lock_catalog(db: AsyncSession) -> None:
    """Allow one catalog change at a time, until this transaction ends.

    The advisory lock orders loads and merges.  The table lock also waits for,
    and then keeps out, anyone reviewing facts with plain SQL.  Reads still work.
    Call it before reading anything: what a reviewer committed while this waited
    must be visible afterwards, which needs a new snapshot for each statement.
    """
    isolation = await db.scalar(text("SHOW transaction_isolation"))
    if isolation not in ("read committed", "read uncommitted"):  # The same in PostgreSQL.
        raise NoshError(
            code="catalog_isolation_level",
            message=f"A catalog change needs a READ COMMITTED transaction, not {isolation}",
            status_code=500,
        )
    await db.execute(select(func.pg_advisory_xact_lock(_CATALOG_LOCK)))
    await db.execute(
        text(
            "LOCK TABLE dishes, dish_aliases, dish_ingredients, dish_fact_marks "
            "IN SHARE ROW EXCLUSIVE MODE"
        )
    )


async def resolve_dish_id(db: AsyncSession, dish_id: int) -> int:
    """Return the current dish for an ID, following the redirect a merge left."""
    row = (
        await db.execute(select(Dish.id, Dish.merged_into_id).where(Dish.id == dish_id))
    ).one_or_none()
    if row is None:
        raise NotFoundError("Dish", str(dish_id))
    current: int = row.id if row.merged_into_id is None else row.merged_into_id
    return current


async def resolve_dish_ids(db: AsyncSession, dish_ids: Collection[int]) -> dict[int, int]:
    """Map each known ID to its current dish, as ``resolve_dish_id`` does for one."""
    rows = await db.execute(select(Dish.id, Dish.merged_into_id).where(Dish.id.in_(dish_ids)))
    return {dish_id: merged_into or dish_id for dish_id, merged_into in rows}


def redirect_base_links(
    links: Mapping[int, int | None],
    redirects: Mapping[int, int],
    *,
    stored: Mapping[int, int | None],
    protected: Collection[int] = (),
) -> dict[int, int | None]:
    """Return the base link of every unmerged dish once redirects are applied.

    A link to a merged dish points at the dish it became.  That can make a merge
    target descend from itself, directly or through other dishes.  One link in
    each such loop is dropped, chosen in this order:

    1. a link that is not protected (``protected`` holds the dishes whose link is
       reviewed or source-backed);
    2. a link that is already empty in ``stored``, so a load repeats what an
       earlier merge decided;
    3. a merge target's link: the target now *is* the dish it descended from;
    4. the lowest dish number.

    A loop without a merge target is not a merge's doing and is left for the
    caller to refuse.
    """
    current = {
        dish_id: None if base is None else redirects.get(base, base)
        for dish_id, base in links.items()
        if dish_id not in redirects
    }
    targets = set(redirects.values())

    def cost(dish_id: int) -> tuple[bool, bool, bool, int]:
        already_empty = dish_id in stored and stored[dish_id] is None
        return dish_id in protected, not already_empty, dish_id not in targets, dish_id

    for target in sorted(targets):
        # Every dish has one link at most, so no two loops share a dish.
        path: dict[int, None] = {}
        node: int | None = target
        while node is not None and node not in path:
            path[node] = None
            node = current.get(node)
        if node == target:
            current[min(path, key=cost)] = None
    return current


async def merge_dishes(db: AsyncSession, old_id: int, into_id: int) -> int:
    """Merge one dish into another and return the ID that both now mean.

    The old row stays, with a redirect.  Redirects are kept one step long: if
    other dishes were already merged into the old one, they now point at the
    target too.  The old name and aliases are copied to the target, whose
    ``aliases`` mark stays as it was, reviewed or not.  Repeating a merge changes
    nothing.
    """
    await lock_catalog(db)
    rows = (await db.execute(select(Dish.id, Dish.base_dish_id, Dish.merged_into_id))).all()
    links = {row.id: row.base_dish_id for row in rows}
    redirects: dict[int, int] = {
        row.id: row.merged_into_id for row in rows if row.merged_into_id is not None
    }

    for dish_id in (old_id, into_id):
        if dish_id not in links:
            raise NotFoundError("Dish", str(dish_id))
    if old_id == into_id:
        raise NoshError(
            code="dish_merge_self",
            message=f"Dish {old_id} cannot be merged into itself",
            status_code=409,
        )
    target = redirects.get(into_id, into_id)
    if target == old_id:
        raise NoshError(
            code="dish_merge_cycle",
            message=f"Dish {into_id} is already merged into dish {old_id}",
            status_code=409,
        )
    if old_id in redirects:
        if redirects[old_id] == target:
            return target
        raise NoshError(
            code="dish_already_merged",
            message=f"Dish {old_id} is already merged into dish {redirects[old_id]}",
            status_code=409,
        )

    redirects = {dish_id: target if into == old_id else into for dish_id, into in redirects.items()}
    redirects[old_id] = target
    await db.execute(
        update(Dish)
        .where(or_(Dish.id == old_id, Dish.merged_into_id == old_id))
        .values(merged_into_id=target)
    )

    protected = set(
        await db.scalars(
            select(DishFactMark.dish_id).where(
                DishFactMark.field.in_(BASE_LINK_FACTS), DishFactMark.mark != MARK_GENERATED
            )
        )
    )
    new_links = redirect_base_links(links, redirects, stored=links, protected=protected)
    for dish_id, base in new_links.items():
        if base == links[dish_id]:
            continue
        if base is not None:
            await db.execute(update(Dish).where(Dish.id == dish_id).values(base_dish_id=base))
            continue
        # The link is gone, so what changed from the base is gone too, and
        # nobody has reviewed the new, empty value.
        await db.execute(
            update(Dish).where(Dish.id == dish_id).values(base_dish_id=None, adaptations=[])
        )
        await db.execute(
            update(DishFactMark)
            .where(
                DishFactMark.dish_id == dish_id,
                DishFactMark.field.in_(BASE_LINK_FACTS),
            )
            .values(mark=MARK_GENERATED, source_reference=None, marked_at=func.now())
        )

    await _copy_names(db, old_id, target)
    return target


async def _copy_names(db: AsyncSession, old_id: int, target: int) -> None:
    names = {
        row.id: row.name
        for row in await db.execute(select(Dish.id, Dish.name).where(Dish.id.in_([old_id, target])))
    }
    aliases: dict[int, list[str]] = {old_id: [], target: []}
    for row in await db.execute(
        select(DishAlias.dish_id, DishAlias.alias)
        .where(DishAlias.dish_id.in_([old_id, target]))
        .order_by(DishAlias.alias)
    ):
        aliases[row.dish_id].append(row.alias)
    wanted = clean_aliases(names[target], [*aliases[target], names[old_id], *aliases[old_id]]).kept
    new = [alias for alias in wanted if alias not in aliases[target]]
    if new:
        await db.execute(insert(DishAlias), [{"dish_id": target, "alias": a} for a in new])
