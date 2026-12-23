# Dish catalog

Nosh's dish catalog is generated offline by a staged agent pipeline (D041) and scored against hidden answer-key dishes. The API project can check, load and score catalog files (`services/api/app/catalog/`); the commands are in the root [`README.md`](../README.md#dish-catalog). No API route, ranking or screen uses the catalog yet.

| File | What it is |
|---|---|
| `rules-v1.md` | The labelling rules (v1.1) every record follows |
| `run-report-2026-12.md` | How the catalog grew from 208 to 5,495 dishes over four runs, with agreement scores and open problems |
| `catalog-sample.json` | A 500-dish sample of the 5,495-dish catalog |
| `answer-key-v1.1.json` | The changes that bring the 208 answer-key dishes up to rules v1.1 |

## Catalog version and how it is measured
- The full 5,495-dish catalog of 2 December 2026, built under rules v1.1, is **catalog 1.0**. Versions are numbered "edition.release": the edition goes up when the rules change in a way that changes existing dishes, and the release goes up for each release that adds or corrects dishes under the same rules. Dish IDs never change between versions (D053).
- From now on, generated dishes are measured against the existing answer key (the 208 seed dishes, updated to rules v1.1), with 8 to 10 key dishes hidden in every batch. A batch passes when the must-be-right facts (format, role, main protein, main starch, home country, typically contains) each reach 90% exact match, the judgement fields reach 95% within one step, and the automatic checks all pass. A batch that fails is redone (D053).

## About the sample
- Drawn in proportion to each country's share of the full catalog, with at least one dish from each of the 164 countries and places. Every parent link in the sample resolves inside the sample.
- The full catalog is kept outside this repository.
- Every fact is agent-generated. None has been reviewed by the owner (D040, D047), and the agreement scores in the run report measure consistency with an agent-drafted answer key, not truth.

## Record fields
`n` number in the full catalog · `name`, `aliases` · `primary`, `secondary` country · `tags` cuisine tags · `parent`, `adapt` base dish and what changed from it · `orderable` · `format`, `role` · `protein`, `starch` · `method` · `spice` (0 to 3) · `heavy` (1 to 3) · `temp` · `flavour` · `texture` · `contains` · `fam` US familiarity (1 to 4) · `meal` · `ing` ingredients as `[name, role, centrality 1 to 3]` · `desc` · `note`

## The vocabulary
The rules refer to `vocab_v1.json` and `ingredient_vocab.txt`. Neither is in this repository. The allowed values in `services/api/app/catalog/vocab.py` were first rebuilt from the rules and catalog 1.0, then compared with the original `vocab_v1.json` when it was found on 2026-12-21: every list matches exactly. The list of countries is ours; the original has none. Cuisine tags and ingredient names have no closed list; only their shape is checked.

## The answer key under rules v1.1
The key is dishes 1 to 208 of the full catalog, read from that file and not copied here. `answer-key-v1.1.json` holds 22 changes on 20 of them (D053): 8 to role, 3 to starch, 2 to protein and 9 to "typically contains". It also lists 5 dishes whose pastes or sauces are not listed the v1.1 way; ingredients are not scored, so those change nothing.

- All of them are generated judgements. Nobody has reviewed them.
- Only clear cases are changed. Borderline ones, such as roti canai, sate ayam, vada pav, xiaolongbao and ceviche as a main, are left as they were.
- Two are open judgement calls for the owner:
  - **Katsu curry** (21): whether soy belongs in "typically contains", because of the curry roux.
  - **Jianbing** (11): a griddled wrap whose starch was left as wheat dough, while Peking duck's became bread.
- They apply when a batch is scored. Catalog 1.0 is unchanged. If a later release adopts a change, the key still works: a correction accepts a dish that already has the new value.

## Catalog 1.1
Catalog 1.1 (21 December 2026, rules v1.1) has 10,000 dishes from 202 countries and places: the 5,495 of catalog 1.0 with their numbers and names unchanged, plus 4,505 new ones numbered from 5,496. The full file stays outside this repository, like 1.0.

It passes every automatic check but not the D053 pass mark. On 460 hidden answers it matched 98.5% on format, 95.2% on role, 96.5% on main starch, 87.6% on main protein and 72.0% on the exact allergen list. It caught 95% of the key's single allergen flags. Home country was given to the drafters, so it was not tested. Five of 46 batches pass every mark. The owner accepted the release with that known gap on 21 December 2026. Every fact stays marked as generated, and allergen flags must not be shown as safety advice.

## Catalog 1.2
Catalog 1.2 holds corrections from a first review pass over 1.1.

## Catalog 1.3
Catalog 1.3 corrects one allergen.

## Catalog 1.4
Catalog 1.4 (23 December 2026) has 10,050 dishes: the 10,000 of catalog 1.3 unchanged, plus 50 new main dishes, numbered 10001 to 10050, for under-represented countries. The full file stays outside this repository, like the others.

- **How the 50 were made:** one agent drafted them and another checked them independently. The checker added missing allergen or diet flags to ten dishes and dropped two.
- **How it was measured:** it passes the automatic file checks. The new dishes were **not** scored against D053's hidden answer key, so the release does not meet D053's pass mark. Catalog 1.1 has the same known gap: it was scored and fell short.
- **Two questions decided by the agent on the owner's delegation (2026-12-23).** The owner can revisit both.
  - **Guiso carrero** is Argentine, with Uruguay as its second country.
  - **Balandėliai** is its own entry, with Gołąbki as its base dish.
- Every fact is marked generated. None has been reviewed, and allergen flags must not be shown as safety advice.

## Known problem in catalog 1.0
Two countries are written in two ways: "DR Congo" (6 dishes) and "Democratic Republic of the Congo" (1), and "Ivory Coast" (2) and "Côte d'Ivoire" (4). Catalog 1.1 settles on "DR Congo" and "Côte d'Ivoire", because a cosmetic unlocks per country (D039). So "164 countries and places" is really 162.
