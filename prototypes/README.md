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

The build leaves out party trays, catering, children's menus and happy hour, and marks a dish found only as a starter, or only on a dinner or breakfast menu, with `lunch: false`. Where a restaurant's own pages disagree on hours, only the hours they agree on are kept (D062).

The menu-to-dish matches it relies on are generated and not yet reviewed.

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

Both pages fetch their data file, so serve them over HTTP rather than opening `index.html` directly. The generated data files are git-ignored.
