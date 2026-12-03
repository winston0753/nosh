# Dish catalog (data only)

Nosh's dish catalog is generated offline by a staged agent pipeline (D041) and scored against hidden answer-key dishes. Nothing in the application code reads these files yet.

| File | What it is |
|---|---|
| `rules-v1.md` | The labelling rules (v1.1) every record follows |
| `run-report-2026-12.md` | How the catalog grew from 208 to 5,495 dishes over four runs, with agreement scores and open problems |
| `catalog-sample.json` | A 500-dish sample of the 5,495-dish catalog |

## About the sample
- Drawn in proportion to each country's share of the full catalog, with at least one dish from each of the 164 countries and places. Every parent link in the sample resolves inside the sample.
- The full catalog is kept outside this repository.
- Every fact is agent-generated. None has been reviewed by the owner (D040, D047), and the agreement scores in the run report measure consistency with an agent-drafted answer key, not truth.

## Record fields
`n` number in the full catalog · `name`, `aliases` · `primary`, `secondary` country · `tags` cuisine tags · `parent`, `adapt` base dish and what changed from it · `orderable` · `format`, `role` · `protein`, `starch` · `method` · `spice` (0 to 3) · `heavy` (1 to 3) · `temp` · `flavour` · `texture` · `contains` · `fam` US familiarity (1 to 4) · `meal` · `ing` ingredients as `[name, role, centrality 1 to 3]` · `desc` · `note`

The rules refer to `vocab_v1.json` and `ingredient_vocab.txt`; those two files are not in this repository yet.
