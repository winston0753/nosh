# Prototypes

Two static web pages that explore where Nosh is heading: suggesting one specific dish, not just a restaurant. They are prototypes, separate from the app in `services/api` and `apps/mobile`, and no app code depends on them. The app's personal mode (D051) copies lunch-pick's ranking (as `apps/mobile/src/personal/rank.ts`) and the data its build makes, but does not import or depend on the prototype code.

| Prototype | What it shows | Data |
|---|---|---|
| [`lunch-pick/`](lunch-pick/) | The dish-first loop on a phone: one dish at one real downtown San Mateo restaurant for a chosen lunch time, with Go / Another / Not today, tastes you set, and a lunch journal | Built by `build_data.py` from crawled menus and the full catalog, both kept outside this repository |
| [`catalog-explorer/`](catalog-explorer/) | The dish catalog: search, attributes, weighted ingredients, lineage and most similar dishes | Built by `make_data.py` from the public [500-dish sample](../catalog/catalog-sample.json) |

## How the lunch pick ranks

The page ranks at "meal time" with no model call, matching the rule that meal-time ranking stays deterministic.

1. Keep restaurants open for at least 30 minutes after the chosen time, and their dishes that are mains and fit lunch.
2. Score each dish by its similarity to the dishes you already enjoy. A dish you already enjoy gets a fixed familiar score, and a dish already in your journal counts for less.
3. Similarity is precomputed by `build_data.py`: weighted Jaccard over ingredients (centrality and rarity) and over tag attributes (rarity), plus spice and heaviness. It is the same measure the catalog explorer uses.
4. Another passes on that dish and makes its restaurant less likely. Not today ends the meal. Go is final for the meal.

The build leaves out party trays, catering, children's menus and happy hour, and marks a dish found only as a starter (spring-roll sections count as starters), or only on a dinner or breakfast menu, with `lunch: false`. Where a restaurant's own pages disagree on hours, only the hours they agree on are kept (D062). A combo or package line comes after the dish by itself, and a market-price line after one with a price.

The menu-to-dish matches it relies on are generated. By default none has been reviewed; with `--decisions` (below), the dishes approved or rejected in a review replace them, and an earlier match of a menu line that the review gave to another dish is dropped (D066). The San Mateo decisions of December 2026 were made by agents, not by the owner by hand.

## Run them locally

Catalog explorer, from the repository root:

```bash
python3 prototypes/catalog-explorer/make_data.py
python3 -m http.server -d prototypes/catalog-explorer 8000    # open http://localhost:8000
```

Lunch pick, with the private pilot data at `data/pilot`:

```bash
python3 prototypes/lunch-pick/build_data.py data/pilot san-mateo-downtown
python3 -m http.server -d prototypes/lunch-pick 8001          # open http://localhost:8001
```

To use the San Mateo decisions, turn the workbook into a CSV first, then build with the catalog and the menu pull the decisions were made on. Keep the CSV outside the repository; it holds menu content.

```bash
uv run --no-project --with openpyxl python prototypes/lunch-pick/decisions_csv.py san-mateo-decided.xlsx /tmp/decisions.csv
python3 prototypes/lunch-pick/build_data.py data/pilot san-mateo-downtown /tmp/lunch-pick.json \
    --catalog data/pilot/.work/catalog-1.4.json.gz \
    --decisions /tmp/decisions.csv \
    --decisions /tmp/decisions-extra.csv \
    --pull data/pilot/.work/load-2026-12-22/menus/menus-load \
    --line-fixes /tmp/line-fixes.csv \
    --hours data/pilot/hours-extra.csv
```

The second `--decisions` file, `--hours` (hours gathered later) and `--line-fixes` are optional. A later decisions file corrects the earlier one dish by dish, so the reviewed workbook stays as it is.

`--line-fixes` is a small CSV, also private, with these columns:

- `store` and `dish_id`: the dish at that restaurant. An empty `dish_id` means every dish there, and works only with `lunch`.
- `menu_says`: for an approved dish, another line of the pull to show, written as in the decisions.
- `own_line` (the column may be missing): for an approved dish, the `line_id` of the line to show from the restaurant's own menu. A line named in either column is shown without the restaurant's other lines for the dish.
- `lunch`: `no` when the dish is not a lunch there, whether or not it was decided on. To undo it, delete the row and build again.

It prints any approved dish left without an offering, the earlier matches dropped because their menu line went to another dish, how many earlier matches were not decided on, and the restaurants with no opening hours, which the app never suggests.

Both pages fetch their data file, so serve them over HTTP rather than opening `index.html` directly. The generated data files are git-ignored.
