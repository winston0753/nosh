"""Turn the San Mateo decisions workbook into the CSV that build_data.py --decisions reads.

    uv run --no-project --with openpyxl python prototypes/lunch-pick/decisions_csv.py WORKBOOK OUTPUT.csv

Takes every sheet that has the columns store, dish_id, Decision and "What the menu says".  openpyxl is
not a dependency of this repository.  The CSV holds menu content: write it outside the repository.
"""
import csv
import sys

from openpyxl import load_workbook

COLUMNS = {"store": "store", "dish_id": "dish_id", "decision": "Decision", "menu_says": "What the menu says"}

rows = []
for sheet in load_workbook(sys.argv[1], data_only=True):
    table = sheet.iter_rows(values_only=True)
    header = list(next(table, ()))
    if not set(COLUMNS.values()) <= set(header):
        continue
    for values in table:
        row = dict(zip(header, values))
        if row["store"]:
            rows.append({name: row[column] for name, column in COLUMNS.items()})
with open(sys.argv[2], "w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, COLUMNS)
    writer.writeheader()
    writer.writerows(rows)
print(f"{len(rows)} decisions")
