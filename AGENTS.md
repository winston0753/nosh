# Nosh Implementation Brief

You are continuing the phase-one Nosh MVP in this repository.

Nosh is an iOS-first app that proactively suggests one specific dish at a specific restaurant branch on the user's meal schedule, then confirms what the user actually ate and whether they enjoyed it.

**What a user of the server product sees today is still the earlier restaurant-shaped prototype.** The app asks for one nearby restaurant, not a dish. Of the dish-first decisions (D032–D055, D057–D064, D067, D068 and D072 in `DECISIONS.md`), the server has the dish catalog (Milestone 1), provider menu items and dish offerings (the first two pieces of Milestone 2), dish onboarding and dish suggestions (Milestones 3 and 4, server only), and after-meal answers (part of Milestone 5, server only). The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25, but the app calls the dish routes only behind a build setting that is off by default (D074), so nobody gets a dish from the server. The other exception is the owner-only personal mode (D051, D052, D055), which runs a dish loop on the phone only. Never describe a planned feature as if it exists.

## Before you change anything

1. Inspect Git state first: `git status --short`, `git diff`, and relevant untracked files. Earlier sessions may have left uncommitted work, including partially finished changes. Determine what is already done before editing.
2. Preserve existing user work. Do not use `git reset`, `git checkout --`, `git clean`, or delete or revert files unless the user explicitly asks.
3. Do not commit, stage, or push unless the user asks.
4. Re-run the checks in `README.md` rather than trusting counts written in documents.

## Source of truth

Read these before changing code:

1. `PRODUCT.md` — requirements, MVP scope, edge cases, and non-goals
2. `DECISIONS.md` — accepted product and technical choices
3. `ARCHITECTURE.md` — stack, data model, APIs, and system boundaries
4. `RECOMMENDATIONS.md` — filtering, ranking, feedback, and evaluation
5. `IMPLEMENTATION_HANDOFF.md` — milestone sequence, status, and MVP definition of done
6. `notes.md` — dated implementation log (newest first); older entries are historical

Root documents are canonical. Files under `docs/` are historical research. `DECISIONS.md` explains how to read each decision's status line (Implemented, Accepted (not implemented), Proposed, Superseded, Amended).

## Current state (as of 2027-01-02)

Milestone 1 (the dish catalog) is on `main` (PR #22), and so are the first two pieces of Milestone 2: the `menu_items` table (PR #25) and the offering tables with mapping, review and publishing (PR #27). Milestones 3 and 4 (PR #38) and the after-meal answers (PR #39) are on `main` too, server only. The downtown San Mateo dishes are published on the live server since 2026-12-25. The local foundation works end to end for restaurants. The owner's personal build (D051) has been on TestFlight since 2026-12-16; the product's own tester build is still Milestone 6, and the product is not ready for external testers. Start with "Where the last session left off" in `IMPLEMENTATION_HANDOFF.md`.

This section has three separate parts. Keep them separate when you write about the project.

### 1. Implemented today

**Do not recreate the backend, database, migrations, API, or Expo foundation. Extend what exists.**

- **Backend:** FastAPI modular monolith in `services/api/` (own uv project, `nosh-api`), SQLAlchemy 2 async + asyncpg, Alembic migrations `0001`–`0015`, `/health/live`, `/health/ready`, and OpenAPI. A deterministic `policy_v0` restaurant engine ranks 20 fictional San Francisco fixture places. Per-user meal schedule; suggestion sessions keyed by user and meal window with Go / Another / Not today / Been here already; restaurant visit confirmation, rating, correction, history, progress, and product-data deletion. Account deletion also removes the sign-in identity, once the server has `SUPABASE_SERVICE_ROLE_KEY` (D061). None of that models a dish. A session's `location` becomes the centre of a coarse grid cell before anything uses it (`app/places/coarsen.py`), and no distance is stored or returned (D079).
- **Deletion after the pilot (D079):** migration `0015` and `app/retention/`. Inert until `PILOT_END_DATE` is set; **no date is set, and only the owner sets one.** The server then deletes everyone's data and sign-in once the date is 90 days past and has been recorded for 7 days. Product data goes for everyone first, then the sign-ins. It checks 30 seconds after each start and daily; `jobs/delete_after_pilot` does it by hand. A new table with a `user_id` column is found by itself, but `_delete_rows` in `app/users/service.py` must empty it; a test fails if it does not.
- **After-meal answers (part of Milestone 5, server only; D068):** migration `0011` and `app/meals/`. What was eaten after a Go on a dish, whether it was enjoyed, appended corrections and the journal. `current_answers()` is the only place that says what is true of a meal now; whether a dish was new or the first pick is worked out from it, never stored. The dish policy reads it, and pauses a dish that two people did not enjoy at one restaurant until `jobs/review_offerings` resumes it. `POST /v1/visits` refuses a dish pick. Not built: rewards and the refactor of the older services to one commit per request. The app's part is behind a setting that is off by default (D074, D078).
- **Dish onboarding and suggestions (Milestones 3 and 4, server only; D063, D064, D067):** migration `0010`. Food limits, loved dishes, dish search and a dollar price limit. A session opened with a pilot `area` instead of a `location` suggests dishes: `app/recommendations/dish_policy.py` (`dish_v2`, pure) decides, `app/suggestions/dishes.py` loads the facts. `jobs/load_place_facts` loads each pilot restaurant's area, hours and the owner's yes or no; never commit its files. Not built: notifications. `meal_schedules.price_ceiling` is still accepted, and unused.
- **Picks near the user (server only; D072):** migration `0012`. The position never leaves the phone: the phone sends an area's name, `POST /v1/suggestion-options` lists what the next pick could be with each restaurant's point, and the phone sends back its choice as `offering_id`. The chosen restaurant hints at where the user is. `rank()` in the policy makes both the options and the server's own pick; keep it that way. `app/places/areas.json` is made from the app's list by `jobs/build_area_list`; never edit it by hand, and area ids are permanent. `GET /v1/areas` says which areas have dishes. A session can move to another area.
- **Dish catalog (Milestone 1):** `app/catalog/` has the tables (`catalog_releases`, `dishes`, `dish_aliases`, `dish_ingredients`, `dish_fact_marks`), the automatic checks, merges with redirects, and the batch scorer. `jobs/load_catalog` loads a release; `jobs/evaluate_catalog` scores a batch against the answer key (D053). The full catalog stays outside the repository; never commit it or a bulk copy. Every fact is marked generated; **no fact has been reviewed**. The loader accepts the country names of catalog 1.1 (PR #24): 10,000 dishes, which passes the automatic checks but not D053's pass mark; the owner accepted it with that known gap (`catalog/README.md`).
- **Provider menu items (first piece of Milestone 2):** migration `0007` adds `menu_items`: one line of a source's menu for one branch, with its source and retrieval time, and an unreviewed catalog match. A line has no time limit unless its source's terms set one (D076, migration `0013`): it is used until a newer pull or a purge. `app/menus/` and `jobs/load_menus` load a MealMe pull and purge one source or one store; both only report unless given `--apply`. Branches are registered in the existing `places` and `place_sources` tables as `unpublished`, so the restaurant policy never suggests them. Nothing removes expired rows yet. MealMe has not confirmed that its content may be stored (D042). Never commit a pull.
- **Offerings (second piece of Milestone 2):** migration `0008` adds `dish_offerings`, `offering_evidence` and `menu_questions`. The logic is in `app/offerings/`. `jobs/map_menus` maps stored menu lines to catalog dishes by D054's order, with no model call; `jobs/review_offerings` writes and reads the owner's CSV review sheets, and publishes or unpublishes approved offerings. The commands that write to the database only report unless given `--apply`. `jobs/evaluate_menu_mapping` scores the mapping; the real evaluation set and pass mark are open (question 17). `published_offerings()` is the only query ranking may read, and the dish policy reads it. No source may be published until `OFFERING_PUBLISHABLE_SOURCES` names one. The live server has allowed `mealme` since 2026-12-25; the default is still none. A purge also removes offerings, reviews and answers built only from that source. After a catalog merge, a moved offering returns to pending and unpublished; one the branch already had keeps its own review. The choices behind this code are in D057, accepted by the owner on 2026-12-22. Never commit a review sheet.
- **Database:** Docker Compose PostGIS 16-3.4. `db` (port 5432, `nosh_dev`) is persistent development data; `db_test` (port 5433, `nosh_test`, `--profile test`) is disposable. pytest refuses a database whose name lacks the word `test`. pgvector is intentionally absent (D013).
- **Mobile:** Expo SDK 58 app in `apps/mobile/` with Expo `~58.1.5`, Expo Router `~58.1.2`, React Native 0.88.2 (D049), React 19.3, strict TypeScript, TanStack Query, and Supabase email-code sign-in. Every session is anchored at a hard-coded San Francisco placeholder location, and Go opens Apple Maps. Do not upgrade or downgrade Expo, React Native, or Expo Router without a recorded decision. **D049 (implemented):** patch updates within SDK 58 that `npx expo install --check` asks for are applied under D049's rule.
- **Jobs:** batch jobs live in `services/api/jobs/` and import the app as `app`; run from `services/api` with `uv run --frozen python -m jobs.ingest_places.importer`.
- **Notifications:** two tables only (`device_tokens`, `notification_deliveries`). There is no worker and no device route.
- **Personal mode (D051, 2026-12-11; D052, 2026-12-16; D055, 2026-12-21; all implemented, owner's phone only):** with `EXPO_PUBLIC_NOSH_MODE=personal`, the app skips sign-in and the backend and runs an owner-only dish-first loop on the phone from bundled, git-ignored restaurant data (one area or many, D071) (`apps/mobile/app/personal/`, `apps/mobile/src/personal/`): dish pick, Go / Another / Not today, dine in / takeout / delivery handoff, after-meal confirmation, on-device history and a local weekday reminder. D052 (2026-12-16) made the reminder name the pick; its one-screen lunch ticket was replaced by the taste map's Map, Today and You tabs (D065, 2026-12-23; the ticket's code is kept, unused, in `src/personal/legacy/`). Onboarding and the after-lunch questions follow the same design (D075, 2026-12-24). D055 (2026-12-21) offers each dish once per lunch and halves the score of a dish shown in the past seven days. D077 (2026-12-26) gives each day another direction, asks about lunch an hour later, and adds food and price limits in You. It has 135 dish pictures (25 of them added on 2026-12-24), the real app icon, and an EAS project link; the first personal build was uploaded to TestFlight on 2026-12-16. Its departures from the product rules apply only to the owner's phone. It is not the server-backed pilot; the milestones below are unchanged.
- **Tests:** run the checks in `README.md` for current results. Do not rely on test counts written anywhere.

Still decided and unchanged: bundle identifier `com.winstontang.nosh` (D029); Fly.io with Supabase Postgres (D030; deployed 2026-12-24, updated to migration `0011` on 2026-12-25 and to `0013` on 2026-12-26, no users, and the app does not use it yet); private cohort (D009); no background location (D010; D017 as amended by D035).

### 2. Accepted but not implemented (the dish-first pivot, 2026-11-10, with additions to 2026-12-25)

D040, D046 and D053 are built for the catalog itself (Milestone 1, above). D034 is partly built: provider menu items with source, retrieval time and an optional expiry (D076), a purge by source, and mapping, review and publishing of offerings (above). D054 is built in the mapping job; its cuisine step never applies yet, because no loaded restaurant has a cuisine (cuisines are to come from the gathered restaurant lists, but building that loader is deferred; D057, row 8, says why and what must be fixed first). The San Mateo index, adapters for other sources, and everything a user would see are not built.

Not yet agreed: the budget (D043 is open) and text messages as a channel (D045, proposed and set aside).

- **D032 — Unit:** one dish at one restaurant branch, suggested proactively on the meal schedule.
- **D033 — North Star:** confirmed personally-new dishes tried per active user. "Tried" and "enjoyed" are separate signals; enjoyment rate is a guardrail.
- **D034 — Supply:** a published dish-offering index built offline (sources → adapters → branch match → source-backed menu items → catalog mapping → review → published offering). Three data classes kept apart: shared catalog, provider content (tagged with source, retrieval date, and an expiry if the source sets one, D076), and personal data. Google content other than place IDs is not stored.
- **D035 — Meal area:** the user confirms a coarse meal area per meal, stored as a coarse cell, never a point. A notification names a dish only when a meal area exists.
- **D036 — Legacy data:** restaurant visits and place states become read-only history. No dish backfill, no retrospective rewards. "Been here" becomes a familiarity signal only.
- **D037 — Sessions:** Go is final for the window. The system may supersede only unanswered proposals, recorded separately from user responses. An accepted proposal is never silently replaced.
- **D038 — Confirmation:** one commit per request; confirming a meal writes the dish experience, checks novelty under a per-user lock, and inserts rewards idempotently. Corrections are appended events.
- **D039 — Rewards:** a cosmetic unlocks only for a dish from a country new to the user; the avatar is computed from valid rewards. Its one-home-country-per-dish rule is now accepted (D046).
- **D040 — Catalog identity:** dishes with permanent IDs, and aliases (names only, no IDs). Every fact is marked generated, reviewed, or source-backed. Amended by D046: no separate variant level.
- **D041 — LLM boundary:** LLMs offline only, each use with its own evaluation set. No LLM call at meal time.
- **D042 — Pilot:** downtown San Mateo is the first hand-verified offering index. A source-comparison experiment runs in parallel; no source is selected. A first vendor trial (MealMe, 2026-12-13, outside the repository) found about 18 of the 40 restaurants; its storage rights are unresolved. **Planning assumption (owner, 2026-12-21):** plan as if MealMe permits our intended use of its data. MealMe has not confirmed this, and no licence has been granted. The pass marks and the new sample are in D058.
- **D043 — Budget:** open. No figure is agreed.
- **D044 — Pilot promise and measures (2026-11-12):** "When lunch crosses your mind, Nosh already has one specific dish at a nearby restaurant worth saying yes to." The pick is ready before the notification. The pilot's main measure is confirmed first-pick meals, including week two; D033 stays as the separate discovery measure. No recurring questions beyond the after-meal confirmation. The 15-minute nudge timing and the familiar/new balance are hypotheses or open, not agreed facts.
- **D045 — Text messages (2026-11-16):** SMS as a second delivery channel. **Proposed and set aside by the owner** — do not build on it.
- **D046 — Catalog shape (2026-11-17):** each dish has exactly one home country (where the dish, as named, was created; for a fusion dish, where the fusion was created). Versions cooked differently are separate dishes with qualified names ("Thai fried rice"). Several cuisine tags per dish, which never unlock anything. No variant level; an optional link to one base dish is used only for ranking similarity, never for novelty or rewards. How a menu line naming only a generic dish is mapped was left open here; answered by D054.
- **D047 — Catalog review (2026-11-17):** the owner reviews catalog discrepancies by hand for now; a later workflow of offline review agents is designed in D059 and not built.
- **D048 — Tester readiness (2026-11-17):** no general offline write queue. Milestone 5 saves and retries an unsent after-meal confirmation (built for the server source, D078); Milestone 6 has the EAS/TestFlight build and the Fly.io deployment. The owner makes real icons before the first TestFlight build (done: the real icon landed in PR #16).
- **D050 — Dine in or takeout/delivery (2026-12-10):** after Go, the app asks "Dine in, or takeout/delivery?"; dine in opens a maps app, takeout/delivery opens a delivery app by link. Nosh never places the order. Built only in personal mode so far.
- **D053 — Catalog evaluation and versions (2026-12-18):** generated dishes are measured against the existing answer key (updated to rules v1.1), 8 to 10 key dishes hidden per batch. Must-be-right facts need 90% exact match, judgement fields 95% within one step, automatic checks 100%; a failing batch is redone. Catalog versions are "edition.release"; the 5,495-dish catalog of 2 December 2026 is catalog 1.0.
- **D054 — Generic menu lines (2026-12-18):** a line such as "fried rice" is mapped from its own name and description first, then from the restaurant's cuisine if exactly one dish fits (marked inferred), otherwise the owner decides once per restaurant. A choice of protein is the restaurant's version, not a different dish.
- **D055 — No repeated picks (2026-12-21):** implemented, for the personal build only (above). The product's own rule is in D064.
- **D062 — Open, and served at lunch (2026-12-23):** proposed by the agent and implemented, for the personal build only. The lunch time follows the clock once it has passed; the lunch-pick data build keeps only the hours a restaurant's pages agree on, and leaves out trays, children's menus, starters and dinner-only dishes.

- **D065 — Taste map home (2026-12-23):** implements the first part of D056 for the personal build: Map, Today and You tabs, slide to go, and a daily map of 13 dishes. The picking rules are unchanged. Its 14 defaults are the agent's and await the owner; it has not run on an iPhone yet.
- **D066 — Approved San Mateo dishes (2026-12-24):** proposed by the agent and implemented, for the personal build only. The lunch-pick data build can take dish decisions made by agents, not by the owner by hand, on a pull of delivery menus; nothing is published on the server by it.
- **D075 — Onboarding and after lunch (2026-12-24):** implemented, for the personal build only, in the taste map design. What is recorded is unchanged. Its 14 defaults are the agent's and await the owner; it has not run on an iPhone yet.
- **D069 — Lunch area (2026-12-25):** implemented, for the personal build only. The area comes from the phone's location while the app is open, or is picked by hand; only its name is kept, never the position (D070 adds distances, in memory only). Its defaults are the agent's and await the owner; it has not run on an iPhone yet.
- **D070 — Picks by walking distance (2026-12-25):** implemented, for the personal build only; amends D069. While the phone's location is used, Today favors restaurants within a walk, shows the walking time and looks up to 2 km across the area's border. Distances live in memory only: never write them to storage, events, notifications or logs. Reminders plan without them. Its numbers are the agent's and await the owner; it has not run on an iPhone yet.
- **D071 — Many areas (2026-12-25):** implemented, for the personal build only. One data file can hold the whole Bay Area: it says which areas can be picked (`ready`), marks chains, which count for less, and names its sources; the list of areas has a search. Which areas have dishes depends on the data file in the build. Its numbers are the agent's and await the owner; it has not run on an iPhone yet.
- **D073 — Small fixes (2026-12-25):** implemented, for the personal build only. A lunch can be answered from the start of its own day, never on an earlier one, which the event log enforces; You lists pinned and enjoyed dishes together, and removing an enjoyed one appends an `unlove` event; "dishes tried" is counted by one function (`tally`); an open question closes when its day ends. Its defaults are the agent's and await the owner; it has not run on an iPhone yet.
- **D074, the server source (2026-12-25):** implemented behind `EXPO_PUBLIC_NOSH_SOURCE=server` (with personal mode), off by default; choices by the agent, awaiting the owner. Sign-in, picks, journal and settings from the API, in the same screens. `src/personal/source.ts` is the only place that chooses: do not test for the setting inside screens. The position never leaves the phone and must not enter a query key, cache, log or request; the chosen restaurant does hint at where the user is. With the setting off, the app must behave as before.
- **D078 — Answers kept until sent (2027-01-02):** implemented in the server source only (D074), so off by default; choices by the agent, awaiting the owner. Only the after-lunch answers are written on the phone before they are sent (`src/server/answers.ts`), by account, and sent again until the server takes or refuses them. Do not add other changes to it (D048), and never put a position, distance, token or email address in it. The screens say that such an answer is on the phone, and never guess what only the server knows. It has not run on an iPhone yet.
- **D077 — Variety, check-in and limits (2026-12-26):** implemented, for the personal build only. Each lunch leans on another loved dish and has a kind (familiar, adjacent, broader; 2:2:1 from Monday to Friday); cousins and restaurants of the last lunches rest. One notification asks about a lunch an hour after it. Food and price limits filter the data before anything else, and the food ones need marks from `prototypes/lunch-pick/add_limits.py`. Its defaults are the agent's and await the owner; it has not run on an iPhone yet.
- **D057 — Offering rules (2026-12-22):** implemented (above), except the cuisine source and the automatic approval of whole-name matches. Every offering is reviewed until a menu-mapping pass mark exists; after that, whole-name matches may be approved automatically, which is not built. Pilot testers may see MealMe-based dishes before MealMe confirms in writing, but no source is publishable by default: the owner turns it on with a deployment setting.
- **D058 — Source experiment (2026-12-22):** the pass marks; 40 newly drawn restaurants, with the 20 in downtown San Mateo deciding; earlier results set aside; at most $1 per usable restaurant per month for the pilot, which is not a budget. Agents gather evidence; the owner judges branch and dish matches.
- **D059 — Catalog review by agents (2026-12-22):** agents recheck only dishes seen on real menus and may settle routine facts, which stay marked generated. Home countries, merges, renames, removals and broad rules go to the owner, on one sheet of up to 40 rows, at most weekly.
- **D060 — Delivery links (2026-12-22):** an app with a direct link comes first and the others as searches; without one, searches only. Personal mode first, after the owner checks the links.
- **D061 — Privacy before outside testers (2026-12-22):** account deletion that includes the sign-in identity, no exact Home/Work points on the server, and a privacy policy link in the app. The code for all three is built (2026-12-23, migration `0009`). The policy, its address and the server key are still missing, and no deletion has run against a real sign-in project. The agent settled four of D061's five choices on the owner's delegation (2026-12-23), as built, and the fifth, the exact distances, in D079.
- **D079 — Distances, and the end of the pilot (2027-01-02):** proposed by the agent and implemented (above); its choices await the owner. The 0.005 degree grid is only for the older restaurant suggestions. It is not D035's meal-area cell, whose size stays open (question 11).
- **D063 — Onboarding (2026-12-23):** "Anything you don't eat?" with seven food limits, which the policy never overrides; no allergy setting and no allergy promise. The user pins about three loved dishes, which count as already tried.
- **D064 — Ranking rules for the pilot (2026-12-23):** hours from restaurants' own sites, with no live check; a starting familiar/adjacent/broader mix of 2:2:1 for first picks (question 6 stays open); the owner's yes or no per restaurant instead of ratings; a firm price limit in dollars; Another and Not today are not dislikes; rests for repeated dishes and restaurants; when nothing fits, only Nosh's own rules loosen, never food limits, price or opening hours. Its schema choices answer the rest of question 24.

Awaiting the owner: the evaluation set and pass mark for menu mapping (question 17; a draft is being prepared). D053's two pass-mark readings were confirmed on 2026-12-22: the 95% is one pooled score, and the 90% marks stay per fact and per batch, as built.

### 3. Historical or superseded

Kept as history only; do not build on them:

- D002 (restaurant North Star), D021 (Google Places end to end), D022 (store only provider IDs, except its rule about Google content), D023 (location-free nudges, except as the no-meal-area fallback), D024 (`policy_v1`, never built), D027 (curated-catalog retirement), D028 (~$50/month budget), and D031 (cuisine labels from place types, never built). Older entries such as D007, D008, D010, and D016 are also partly replaced; `DECISIONS.md` status lines are the full record.
- The old Milestone 3 ("Expo vertical slice") and Milestone 4 ("Notifications and private cohort readiness") plan. Its unfinished tester-readiness items and the Fly.io deployment are now placed by D048 (Milestones 5 and 6); the general offline write queue is dropped.

## Next: the dish-first milestones

They are an ordered queue. Milestone 1 is built and merged. Milestone 2 is **started**: its menu items (loader and purge) and its offering tables, mapping, review and publishing are on `main`; the San Mateo hand-verified index, the source experiment, adapters for other sources and the removal of expired rows are not built. Milestones 3 and 4 are built on the server; the app has no screens for them. Milestone 5 is **started**: after-meal answers are built on the server, and the app's server source keeps an unsent one (D078). Milestones 6 and 7 are **not started**. `prototypes/` holds two static web prototypes (lunch pick and catalog explorer). See `IMPLEMENTATION_HANDOFF.md` for detail.

1. Catalog schema, identity rules, seed, evaluation set. *(Built, PR #22.)*
2. Branch and offering tables with the San Mateo hand-verified index; source experiment in parallel. *(Started: `menu_items`, PR #25; offerings, PR #27; agent-reviewed San Mateo dishes published 2026-12-25. The source experiment is not done.)*
3. Dish onboarding and profile. *(Server built; the app has screens behind a setting that is off by default, D074.)*
4. Dish ranking with an additive proposals migration. *(Server built; the app has screens behind a setting that is off by default, D074.)*
5. Single-commit refactor, dish experience, rewards. *(Started: the dish experience is built on the server; the app keeps an unsent answer behind a setting that is off by default, D078.)*
6. Notification worker and meal area.
7. Minimal journal and avatar.

Queued after Milestone 1: build the agent catalog-review workflow (designed in D059). Before outside testers: what D061 still lacks (the policy, its address, the server key and one deletion against a real sign-in project). When the pilot ends, the owner sets `PILOT_END_DATE`, wakes the server on or after the due date or runs the job, and checks the report and what the code does not reach (D079). Milestone 5's stored, retried confirmation is built for the server source (D078). Milestone 6 includes the product's TestFlight tester build and the Fly.io deployment (D048). The owner's personal build on TestFlight does not count as Milestone 6.

First target: one complete loop — dish onboarding → dish-and-restaurant recommendation → scheduled delivery → actual-dish confirmation → immediate discovery reward → updated profile and minimal avatar/journal.

Start any of this work only when the user asks, and keep each change reviewable. Unsettled items are listed under "Open questions" in `DECISIONS.md`. Ask the user about them; do not decide them silently.

## Non-negotiable rules

Rules about unbuilt behaviour are rules for future work. They do not describe the current code. They apply to the server-backed product; the owner-only personal mode has the scoped exceptions recorded in D051, D052 and D055 (for example, its reminder names a dish without a meal area).

- Expo React Native with strict TypeScript for mobile.
- FastAPI modular monolith for the backend.
- PostgreSQL with PostGIS; no pgvector (D013).
- No microservices, graph database, vector service, or event platform (D041).
- The recommendation unit is a dish at a specific restaurant branch (D032).
- Meal-time ranking is deterministic and versioned, with no LLM call. LLMs may be used offline only, each use with its own evaluation set (D041).
- Ranking reads only the published offering index. Live place status and opening hours can make an offering ineligible; they never establish that a restaurant serves a dish (D034).
- Keep the three data classes (shared catalog, provider content, personal data) apart. Tag provider content with its source and retrieval date, and an expiry if the source's terms set one (D076). Never store Google content other than place IDs (D034).
- Go is intent, not a meal, and is final for the meal window (D037).
- The system never silently replaces an accepted proposal (D037).
- Tried and enjoyed are separate signals. Only confirmed personally-new dishes count toward the North Star (D033).
- One commit per request. Corrections are appended events, never overwrites. Rewards are inserted idempotently (D038).
- A cosmetic unlocks only for a new country, and the avatar is computed from valid rewards (D039).
- Each dish has exactly one home country; cuisine tags never unlock. There is no variant level: a version that eats differently is its own dish, and a base-dish link never affects novelty or rewards (D046).
- Catalog IDs are permanent (D040). A catalog release never overwrites a reviewed or source-backed fact.
- Legacy restaurant visits and place states are read-only history: no dish backfill and no retrospective rewards (D036).
- The meal area is a coarse cell, never a point. No background location (D035, D010).
- A notification names a dish only when a meal area exists (D035).
- Another and Not today are not strong taste rejections in the existing restaurant code (D011). For dishes they are not dislikes either: only the after-meal answer changes taste (D064).
- No ordering inside Nosh, calendar access, RAG, agents, or public-launch work. Handing off to a delivery app by link after Go is allowed (D050).
- Nosh Meals and social features are future extension points only: no tables, services, or infrastructure for them.
- Mobile writes must be idempotent.
- Never log precise coordinates, access tokens, or email addresses.
- Do not invent provider licensing rights, prices, or coverage.
- Update the canonical documents and `notes.md` when implementation changes a documented contract or completes a material milestone.

## Engineering style

- Prefer pure functions for recommendation logic.
- Keep route handlers thin and workflows in application services.
- Use explicit domain types and stable machine-readable error codes.
- Store timestamps in UTC and schedules with IANA time zones.
- Add tests for negative, retry, ownership, and duplicate-event paths.
- Preserve existing user work and the cuisine-policy simulator.
- Run destructive migration tests only against the disposable test database (port 5433); only ever `upgrade` the development database.
- Make dish-first schema changes additive so legacy restaurant data stays readable (D036).
- If a required choice is unclear, propose an entry in `DECISIONS.md` instead of silently expanding scope.

## Change completion check

A change is ready for review only when:

- all existing tests still pass, including integration tests against `db_test`;
- ruff lint and format, strict mypy, and `alembic check` pass;
- mobile TypeScript, ESLint, Jest, `npx expo install --check`, and `npx expo-doctor` pass;
- migrations apply to an empty database and have a tested rollback path;
- CI runs without application secrets;
- `git diff --check` passes;
- `README.md` commands remain reproducible;
- phase-one non-goals remain absent, and future extension points (Nosh Meals, social) have no tables, services, or infrastructure.
