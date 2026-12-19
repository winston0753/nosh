# Catalog runs 1–4: 208 to 5,495 dishes (1–2 December 2026)

The catalog these four runs produced is catalog 1.0, built under rules v1.1 (D053).

# Run 1: 208 to 2,295 dishes (1 December 2026)

## Result
2,295 dishes across 135 countries and places, 957 ingredient names, 103 parent links. Every record passes the frozen vocabulary; every parent resolves; no duplicate names.

## Stages
| Stage | What ran | Outcome |
|---|---|---|
| 0 Freeze | Rules v1 and vocabulary v1 written and fixed | 13 attributes, 34 formats, 5 adaptation types |
| 1 Enumerate | 19 agents, one per region | 2,117 dishes listed |
| 2 Identity | Code for exact names; 35 close pairs judged | 19 exact duplicates dropped; 11 pairs merged, 4 made parent links; 2,087 new dishes |
| 3 Propose | 30 agents, 70 dishes each plus 3 hidden answer-key dishes | 2,177 records, none invalid, 8 ingredients per dish |
| 4 Merge names | One agent plus review | 31 names merged; 954 names; 27 near-pairs kept apart |
| 5 Judge | 30 independent agents | 812 changes on 582 dishes (27%) |
| 6 Audit | Code checks, batch scores, second duplicate check | 99 allergen flags added; 3 parent links added; no batch redone |

## Agreement with the 90 hidden answer-key dishes (after the judge pass)
| Field | Exact | Loose |
|---|---|---|
| Format | 99% | |
| Temperature | 97% | |
| Role | 96% | |
| Main starch | 93% | |
| Main protein | 90% | 97% share a value |
| Heaviness | 89% | 100% within one step |
| Typically contains | 89% | 98% share a value |
| Cooking method | 85% | 97% share a value |
| Spice level | 83% | 100% within one step |
| Texture | 77% | 97% share a value |
| Meal fit | 73% | 100% compatible |
| US familiarity | 62% | 100% within one step |
| Flavour notes | 62% | 84% share a value |
| Ingredient names | 80% overlap | 97% of defining ingredients appear in the answer key's list |

The answer key is the 208 seed dishes, which were drafted and audited by agents but not verified by the owner, so these figures measure consistency, not truth.

## What the run showed
- The judge pass barely moved agreement (one or two points on two fields). Remaining gaps are differences of degree on subjective scales, which the judges were told not to overwrite.
- Web search was used on about 55 dishes in total across all stages.
- Judges lowered ingredient weights three times as often as they raised them.
- Three hidden dishes per batch is too few to pass or fail a batch; use 8 to 10.

## Open
- Composite ingredients are named inconsistently (a paste by name in some dishes, its components in others; wheat wrapper and wheat flour).
- Dodo and maduros are the same dish with no shared history.
- 15 dishes name a main starch their ingredient list does not clearly support.
- 40 dishes use the format `other`, mostly chaat-style snacks.
- 277 ingredient names (29%) are used by one dish.
- Flavour notes is the least consistent field.
- Parent direction is unset for crème brûlée / crema catalana and the two lobster rolls.

# Run 2: 2,295 to 3,495 dishes (2 December 2026)

## Result
3,495 dishes across 151 countries and places, 1,080 ingredient names, 185 parent links. All records valid; all parents resolve; no duplicate names.

## Stages
| Stage | What ran | Outcome |
|---|---|---|
| 1 Enumerate | 14 regional agents against the 2,295 existing names | 1,465 listed |
| 2 Identity | Code plus 13 close pairs judged | 9 exact duplicates dropped; 13 pairs all different; trimmed to 1,200, 256 kept as backlog |
| 3 Propose | 18 agents, about 67 dishes plus 8 hidden answer-key dishes each | 1,344 records, none invalid |
| 4 Merge names | Reviewed directly | 124 new names, 3 merged |
| 5 Judge | 18 independent agents | 345 changes; 1,078 of 1,344 records untouched |
| 6 Audit | Code checks, batch scores, duplicate check | 32 allergen flags added; no batch redone |

## Agreement with 144 hidden answer-key dishes (after the judge pass, exact match)
Format 98%, temperature 97%, role 94%, main protein 91%, typically contains 90%, main starch 90%, spice level 89%, cooking method 89%, heaviness 88%, texture 78%, meal fit 75%, US familiarity 67%, flavour notes 63%. Batch scores on the loose measure: 93% to 99%, 95.7% overall; 13 of 18 batches at 95% or above.

## What run 2 showed
- The ingredient vocabulary is saturating: 124 new names for 1,200 dishes, against 551 for the first 2,087.
- Results match run 1 closely with 144 hidden dishes instead of 90, so the figures are stable.
- Recurring disagreements with the answer key are systematic, not random: bread vs wheat dough for flatbreads and wraps, wheat flour vs wheat wrapper for dumplings, and main vs snack or small plate for role.
- Web search was used on about 60 dishes in listing and 4 in the later stages.

## Open (added)
- Bitterballen and Dutch kroket, and stuffed shells and manicotti, differ only in shape; the split rule says shape alone is one dish.
- 63 dishes use the format `other`; 27 name a main starch their ingredient list does not clearly support.

# Run 3: 3,495 to 4,495 dishes (2 December 2026)

## Result
4,495 dishes across 157 countries and places, 1,173 ingredient names, 238 parent links. All records valid; all parents resolve; no duplicate names.

## Stages
| Stage | What ran | Outcome |
|---|---|---|
| 1 Enumerate | 14 regional agents against 3,751 known names, plus the 256-dish backlog | 926 new listed; 1,182 candidates |
| 2 Identity | Code plus 11 close pairs judged | 3 exact duplicates dropped; 1 pair merged (Aragosta into Lobster tail pastry); trimmed to 1,000, 178 kept as backlog |
| 3 Propose | 15 agents, about 67 dishes plus 8 hidden answer-key dishes each | 1,120 records, none invalid |
| 4 Merge names | Reviewed directly | 90 new names, 2 merged |
| 5 Judge | 15 independent agents, told to search unfamiliar dishes | 404 changes; 846 of 1,120 records untouched |
| 6 Audit | Code checks, batch scores, duplicate check | 14 allergen flags added; no batch redone |

## Agreement with 120 hidden answer-key dishes (after the judge pass, exact match)
Temperature 99%, format 98%, role 91%, cooking method 91%, typically contains 90%, main starch 90%, main protein 89%, spice level 87%, heaviness 87%, texture 82%, meal fit 71%, US familiarity 69%, flavour notes 64%. Batch scores on the loose measure: 90% to 98%, 95.5% overall; 12 of 15 batches at 95% or above.

## What run 3 showed
- New ingredient names per dish keep falling: 90 for 1,000 dishes.
- Judges tried web search on roughly 50 dishes, but most searches returned only titles or links, so nearly all judgments still rest on model knowledge. The dishes in this run are the least familiar so far, which makes this the run with the weakest outside verification.
- Agreement on the hidden dishes is unchanged from runs 1 and 2; the hidden dishes are all well-known ones, so they do not measure accuracy on obscure dishes.

## Open (added)
- Kataifi and tel kadayıf, and Pithiviers and galette des rois, are near-identical.
- 84 dishes use the format `other`; 39 name a main starch their ingredient list does not clearly support.

# Run 4 and rules v1.1: 4,495 to 5,495 dishes (2 December 2026)

## Rules v1.1
- `bread` is anything baked or griddled and eaten as bread, including flatbreads and wheat tortillas used as wraps; a corn tortilla is `corn`. `wheat dough` is dough cooked as part of the dish (dumplings, pastry, phyllo).
- Dough made for the dish is named `wheat flour`, not "wheat wrapper".
- A paste made for the dish is listed by name with its two or three defining components; a product bought as one thing stays one name.
- `role` is `main` when a normal portion is a meal on its own.
- Shape alone does not split a dish unless menus sell the versions under different names; then they are linked with the adaptation `form`.
- Two names for one dish with shared history are linked as parent and child with no adaptations; the same dish arrived at independently is kept as two entries with no link.
- Each new record carries a confidence mark (high, medium, low) from the drafting agent.

Applied to the earlier 4,495 dishes by code or a targeted pass: 139 moved to bread, 3 pastries to wheat dough, 42 renamed to wheat flour, 35 dishes given paste components, 5 same-dish links added. The role rule was not applied to earlier dishes.

## Result
5,495 dishes across 164 countries and places, 1,266 ingredient names, 330 parent links. All records valid; all parents resolve; no duplicate names.

## Stages
| Stage | What ran | Outcome |
|---|---|---|
| 1 Enumerate | 14 regional agents against 4,673 known names, plus the 178-dish backlog | 914 new listed; about 130 confirmed by web search |
| 2 Identity | Code plus 18 close pairs judged | 1 exact duplicate dropped; 1 pair linked as two names for one dish; trimmed to 1,000, 91 kept as backlog |
| 3 Propose | 15 agents, about 67 dishes plus 8 hidden answer-key dishes each | 1,120 records, none invalid; confidence 640 high, 354 medium, 6 low |
| 4 Merge names | Reviewed directly | 86 new names, none merged |
| 5 Judge | 15 independent agents | 459 changes; 825 of 1,120 records untouched |
| 6 Audit | Code checks, batch scores, duplicate check | 31 allergen flags added; 5 corn-tortilla dishes corrected from bread to corn; no batch redone |

## Agreement with 120 hidden answer-key dishes (after the judge pass, exact match)
Format 99%, temperature 97%, main starch 93%, main protein 92%, role 91%, typically contains 91%, heaviness 89%, cooking method 87%, spice level 85%, meal fit 80%, texture 78%, US familiarity 69%, flavour notes 58%. Batch scores on the loose measure: 92% to 97%, 94.7% overall; 9 of 15 batches at 95% or above.

## What run 4 showed
- The answer key is now out of date. It follows rules v1, so it disagrees with v1.1 records where the rules changed on purpose: role (momo and doubles as mains), pastes and named sauces counted as defining ingredients (kroeung, laksa paste, bechamel). The dip to 94.7% is mostly this. (Since then, D053 (2026-12-18) updates the key to rules v1.1 and makes it the standard for later runs.)
- The first wording of the bread rule sent corn tortilla dishes to bread; caught on a hidden dish (tacos al pastor), corrected in the rule and in 5 records.
- The confidence mark separates familiar from unfamiliar dishes: 118 of 120 hidden well-known dishes were marked high, against 64% of the new ones.
- Web search at the judge stage still returns only titles or links, so judgments on medium-confidence dishes rest on model knowledge.
