"""A few catalog dishes for the mapping tests, in the catalog file's own format."""

from __future__ import annotations

from typing import Any

from tests.catalog_samples import raw_dish

RICE = [["rice", "base", 3]]


def mapping_dishes() -> list[dict[str, Any]]:
    return [
        raw_dish(1, "Thai fried rice", aliases=["khao pad"], tags=["Thai"], ing=RICE),
        raw_dish(2, "Yangzhou fried rice", tags=["Chinese"], ing=RICE),
        raw_dish(3, "Pineapple fried rice", tags=["Thai"], ing=RICE),
        raw_dish(4, "Pad thai", tags=["Thai"]),
        raw_dish(5, "Chicken balti", aliases=["balti"], tags=["British"], protein=["chicken"]),
        raw_dish(6, "Fish and chips", tags=["British"]),
        raw_dish(7, "Mapo tofu", aliases=["麻婆豆腐"], tags=["Chinese"], protein=["tofu", "pork"]),
        raw_dish(8, "Hawaiian pizza", tags=["American"]),
        raw_dish(9, "Bombay masala toast", aliases=["Masala toast sandwich"], tags=["Indian"]),
        raw_dish(10, "Club sandwich", tags=["American"]),
        raw_dish(11, "Chicken korma", tags=["Indian"], protein=["chicken"]),
        raw_dish(12, "Lamb korma", tags=["Indian"], protein=["lamb"]),
    ]
