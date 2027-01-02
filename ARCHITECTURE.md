# Nosh Architecture

- **Status:** Phase-one baseline, being reconciled with the dish-first pivot
- **Version:** 0.2
- **Last updated:** 2026-12-24

> **Read this first.** On 2026-11-10 Nosh pivoted from suggesting "one nearby unvisited restaurant" to suggesting "one specific dish at a specific restaurant branch" (DECISIONS.md D032–D043, with later additions D044–D055, D057–D064, D067, D068 and D072). **Everything this document labels "Planned" does not exist yet.** Of the dish-first product, the server has the shared dish catalog (Milestone 1), provider menu items and dish offerings (the first two pieces of Milestone 2), dish onboarding and suggestions (Milestones 3 and 4; D067), and after-meal answers (part of Milestone 5; D068). The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25, but the app calls none of the dish routes. The other exception is the owner-only personal mode (D051, D052, D055), which runs a dish loop on the phone only (§6). The app still gets restaurants from 20 fictional San Francisco fixture places using `policy_v0`.
>
> This document keeps three things apart:
>
> - **Implemented today** — what the code on `main` does.
> - **Planned (not implemented)** — accepted decisions with no code yet.
> - **Superseded / historical** — older plans kept for context, labelled as such.
>
> Where something is not decided, this document says so and points to the "Open questions" list at the end of DECISIONS.md.

## 1. Architecture goals

- Deliver one complete loop with minimal operational complexity. Today that loop is restaurant suggestion → visit confirmation. The planned first target is: dish onboarding → dish-and-restaurant recommendation → scheduled delivery → actual-dish confirmation → immediate discovery reward → updated profile and a minimal avatar and journal.
- Keep meal-time recommendation behaviour deterministic, testable, and reconstructable. No LLM call at meal time (D006, D041).
- Keep the three data classes apart (D034; of the dish-first personal data, only the onboarding answers and dish suggestions are built): the shared catalog Nosh owns, provider content from outside sources, and personal data.
- Support local development and a small private TestFlight cohort (D009).
- Keep user location, preferences, and meal history private by default.

## 2. Non-goals

Phase one does not use microservices, a message broker, a graph database, a separate vector database or vector service, an event platform, real-time streaming infrastructure, an agent framework, or a globally replicated system (D004, D041). pgvector stays absent (D013).

Nosh Meals and social features are possible later extensions. Nothing in this document creates tables, services, or infrastructure for them.

## 3. System overview

### 3.1 Implemented today

```text
┌─────────────────────────────┐
│ Expo React Native app       │
│ iOS-first, TypeScript       │
│ (placeholder SF location;   │
│  Go opens Apple Maps)       │
└──────────────┬──────────────┘
               │ HTTPS / JSON
               ▼
┌─────────────────────────────┐
│ FastAPI modular monolith    │
│                             │
│ API and auth boundary       │
│ Meal schedule               │
│ Suggestion sessions         │
│ policy_v0 (restaurants)     │
│ dish_v2 (dishes; no app yet)│
│ Dish onboarding and search  │
│ Visits, history, progress   │
│ Data and account deletion   │
└──────────────┬──────────────┘
               │
               ▼
┌─────────────────────────────┐
│ PostgreSQL + PostGIS        │
│ (local Docker today;        │
│  Supabase planned, D030)    │
│ pgvector absent (D013)      │
│ 20 fixture places           │
└─────────────────────────────┘
        Supabase Auth (email code) verifies users
```

There is no notification worker, no push sending and no outside place provider. The API has run on Fly.io with Supabase Postgres since 2026-12-24 (D030); it has no users, and no app build uses it.

### 3.2 Planned (not implemented)

```text
                 OFFLINE (batch jobs, same codebase)
┌───────────────────────────────────────────────────────────┐
│ Sources (undecided, D042) → adapters → branch match →      │
│ menu items → catalog mapping (LLM allowed, D041) →         │
│ review → published dish offerings                          │
└───────────────────────────┬───────────────────────────────┘
                            ▼
┌─────────────────────────────┐        ┌─────────────────────┐
│ PostgreSQL + PostGIS        │◄──────►│ FastAPI monolith    │
│ shared catalog              │        │ + scheduler/worker  │
│ provider content (tagged)   │        │ deterministic dish  │
│ personal data               │        │ ranking, no LLM     │
└─────────────────────────────┘        └──┬───────┬──────────┘
                                          │       │
                    live place status/hours│       │ push
                    (pilot: own hours)    ▼       ▼
                                 ┌──────────────┐ ┌──────────────────┐
                                 │ status/hours │ │ Expo Push Service │
                                 └──────────────┘ └──────────────────┘
```

- Google Places is **no longer** the planned candidate source. D021 was superseded by D034 before anything was built. Candidates come from Nosh's own published dish-offering index.
- Live place status and opening hours are a separate input that can make an offering ineligible right now. The pilot uses stored hours from restaurants' own sites, with no live check (D064).
- Which map the card shows and which maps app Go opens is an open question (open question 5). The code opens Apple Maps.

## 4. Technology choices

These are implemented unless marked.

### Mobile

- Expo SDK 58 and React Native 0.88 (D019)
- TypeScript with strict checking
- Expo Router
- TanStack Query
- Supabase JS client for email one-time-code sign-in; session stored with `expo-secure-store`
- `expo-notifications` is imported only by personal mode (D051), for its local lunch reminder. The restaurant-shaped app does not use it
- Typed API client, hand-written in `apps/mobile/src/api/`. Generating it from OpenAPI is planned, not implemented.
- Planned: `expo-location` in the foreground only, to revalidate the meal area when the app opens (D017, D035). The app requests no location today.
- EAS: `apps/mobile/eas.json` exists, with `development` and `personal` profiles. The owner's personal build (bundle identifier `com.winstontang.nosh`, D029) has been on TestFlight since 2026-12-16. The product's TestFlight build is still planned (Milestone 6, D048)

### API

- Python 3.11+ (`requires-python`); CI runs 3.12
- FastAPI, Pydantic v2
- SQLAlchemy 2 (async) with asyncpg
- Alembic migrations
- `uv` for dependency and environment management
- pytest

### Data

- PostgreSQL with PostGIS: local Docker Compose today; Supabase-hosted Postgres planned for shared environments (D005, D030)
- PostGIS geography points and GiST indexes for radius queries
- pgvector absent (D013); the `postgis/postgis` image does not include it

### Operations

- One API container (Fly.io, D030; deployed 2026-12-24)
- Planned: one lightweight scheduler/worker process built from the same codebase (none exists today)
- Offline batch jobs in `services/api/jobs/`: catalog loading and batch scoring, menu loading and purge, menu mapping, offering review (also of paused dishes) and mapping scoring today; acquisition from further sources is planned
- Structured logs
- GitHub Actions for linting, typing, tests, migration checks, and the simulator regression

## 5. Repository layout

Implemented today:

```text
nosh/
├── apps/
│   └── mobile/              # Expo app (app/ routes, src/ code and tests)
│       ├── app/personal/    # personal-mode screens (D051)
│       ├── src/personal/    # personal-mode logic: ranking, reminder, on-device history
│       └── eas.json         # EAS build profiles (development, personal)
├── services/
│   └── api/
│       ├── app/
│       │   ├── api/             # /v1 router
│       │   ├── auth/
│       │   ├── core/            # database, errors
│       │   ├── users/           # profile, product-data and account deletion
│       │   ├── schedules/       # meal schedule
│       │   ├── places/
│       │   ├── catalog/         # dish catalog: tables, checks, loading, merges, scoring; browsing and search
│       │   ├── menus/           # provider menu items: table, reading a pull, loading, purge (no routes)
│       │   ├── offerings/       # dish offerings: mapping, review, publishing, scoring (no routes)
│       │   ├── recommendations/ # policy_v0 (restaurants); dish_v2, similarity and food limits
│       │   ├── suggestions/
│       │   ├── meals/           # after-meal answers, the journal, and the two-people pause
│       │   ├── visits/
│       │   ├── retention/       # deletes everyone's data 90 days after the pilot (no routes)
│       │   └── notifications/   # table models only
│       ├── alembic/versions/    # migrations 0001–0015
│       ├── tests/
│       └── jobs/                # same uv project and `app` package as the API
│           ├── ingest_places/
│           ├── load_catalog/     # loads a catalog release
│           ├── load_menus/       # loads a MealMe pull; purges a source
│           ├── load_place_facts/ # pilot restaurants: area, hours, the owner's yes or no
│           ├── build_area_list/  # copies the app's list of areas
│           ├── map_menus/        # maps stored menus to catalog dishes
│           ├── review_offerings/ # review sheets; publish, unpublish; paused dishes
│           ├── delete_after_pilot/ # deletes everyone's data once that is due (D079)
│           ├── evaluate_menu_mapping/ # scores the menu mapping
│           └── evaluate_catalog/ # scores a generated batch
├── catalog/                 # catalog rules, run report, 500-dish sample, answer-key corrections
├── prototypes/              # static web prototypes: lunch pick, catalog explorer
├── docs/                    # historical research and early design notes (not canonical)
├── .claude/skills/          # restaurant, menu and hours gathering skills
├── .github/                 # CI workflow and pull request template
├── .easignore               # what EAS cloud builds leave out (D051)
├── db/
│   └── init.sql             # local database initialisation
├── spike/                   # cuisine-policy simulator
├── tests/                   # root spike tests
├── docker-compose.yml       # local development and test databases
├── pyproject.toml           # root uv project: the simulator and its tests
├── README.md
├── AGENTS.md                # brief for coding agents
├── CLAUDE.md                # imports AGENTS.md; adds Claude Code instructions
├── PRODUCT.md
├── ARCHITECTURE.md
├── RECOMMENDATIONS.md
├── DECISIONS.md
├── IMPLEMENTATION_HANDOFF.md
└── notes.md
```

Jobs live inside `services/api/jobs/` and import the application as the top-level `app` package, exactly like the API and its tests. Run them from `services/api` as `uv run --frozen python -m jobs.<job>.<module>`; never import through `services.api.app`. The directories describe ownership boundaries, not separately deployed services.

**Planned (not implemented):** new modules inside the same `app` package for acquisition from further sources, and rewards; new jobs for acquisition and notification scheduling. Module names are not decided.

## 6. Component responsibilities

### Mobile application

Implemented today:

- Account session (Supabase email code, or local-dev UUID mode)
- Meal-schedule survey and settings, including a per-meal price ceiling
- Restaurant suggestion card with Go, Another, Not today, and Been here already
- Go opens Apple Maps with a name-and-address search
- Visit confirmation and rating, history, progress, product-data deletion, and account deletion
- A privacy policy link on the sign-in and settings screens, when `EXPO_PUBLIC_PRIVACY_POLICY_URL` is set (D061)
- Every session is anchored at a hard-coded San Francisco Mission point (`PLACEHOLDER_LOCATION`)
- **Personal mode (D051, D052; owner's phone only).** With `EXPO_PUBLIC_NOSH_MODE=personal` the app skips sign-in and the server. It ranks dishes on the phone from bundled, git-ignored San Mateo data (`src/personal/rank.ts`, a pure function with no model call), shows the pick as a one-screen lunch ticket, records Go / Another / Not today and the "Dine in, takeout or delivery?" handoff (D050), asks the after-meal confirmation, keeps history on the device, and schedules a local weekday reminder that names the pick. Its departures from the product rules apply only to this build. It is not the planned dish product described below

Planned (not implemented):

- Screens for dish onboarding and the dish card (D063, D064); the server side is built
- Confirming a coarse meal area per meal, revalidated with foreground location when the app opens (D035)
- Dish suggestion card; map and handoff target undecided (open question 5)
- Notification registration and deep links
- Actual-dish confirmation, including "I ate something else" (D037; open question 13); the server side is built (D068)
- Discovery moment, journal, and avatar (D039)
- Local persistence of session and proposal identifiers. No general offline write queue (D048): an after-meal confirmation that has not reached the server is saved on the phone and retried until accepted; other writes fail visibly and the user can retry. **Built for dishes in the app's server source** (D078, off by default): `src/server/answers.ts` keeps and sends the answers, `useAnswers.ts` ties them to the signed-in account. The restaurant screens do not have it

The mobile client contains presentation logic, not recommendation logic.

### FastAPI application

Implemented today: validate Supabase access tokens, enforce user ownership, run product workflows and state transitions, generate and version restaurant recommendations, manage visit records, rank published dish offerings, record after-meal answers, serve the journal, and publish an OpenAPI contract.

Planned: insert rewards in the transaction that confirms a meal (D038), and compute the avatar.

### Scheduler/worker (planned, not implemented)

- Find users whose meal windows are approaching.
- Prepare one dish proposal when the user has a meal area; otherwise send a generic nudge (D035). The proposal is prepared ahead of the notification, so it is already there if the user opens the app first (D044).
- Send at most one meal-time notification per user and meal window, deduplicated.
- Create due confirmation prompts.
- Retry transient failures with bounded backoff.
- Ignore disabled meals and deleted users.

The pilot starts with a nudge about 15 minutes before the scheduled eating time, as a hypothesis, so the send time must be configurable (D044). The lasting send time, what a dish-naming notification may show, and whether it offers actions are open (open questions 12, 26, and 27). The first worker may poll PostgreSQL on a short interval; no message broker is needed at this scale.

### Recommendation module

Restaurants (`policy_v0`): load eligible fixture places within a fixed 1,600 m radius, apply hard filters, score cuisines and places, persist score components and the policy version, and return a proposal with factual reason codes. It has no network or LLM dependency. The stored `price_ceiling` is not used.

Dishes (`dish_v2`; D063, D064, D067, D072): used when a session is opened with a pilot `area`. RECOMMENDATIONS.md describes the rules.

- `dish_policy.py` decides, from facts it is given: what is eligible, which pick comes next, or what got in the way. `dish_similarity.py` compares two dishes and `food_limits.py` finds limited foods in catalog facts and menu text. All three are pure: no database, no clock, no LLM.
- `app/suggestions/dishes.py` loads the facts and stores the pick. It reads only `published_offerings()`, from restaurants in the area that the owner has not said no to, and leaves out paused dishes. What the user ate comes from `current_answers()` (below). Dish frequencies for the similarity are counted once per catalog release and kept in the process.
- `rank()` lists everything the next pick could be, best first. The server's own pick is the first of it, and `POST /v1/suggestion-options` returns the list, so the two always agree (D072).
- The position never leaves the phone. The phone sends an area's name, measures the way to each option itself, and sends back its choice. The chosen restaurant hints at where the user is.
- `app/places/areas.py` has the list of areas, from the app, and which are neighbors. Pure.
- The lasting familiar/new balance is open (open question 6).

### Dish catalog (implemented)

`app/catalog/` holds the shared catalog.

- **Browsing** (`browsing.py`, `router.py`): the well-known dishes shown in onboarding, taking turns between regions, and search by name or alias, which ignores case and accents. `regions.py` puts every country in one of 16 regions.
- **Checks** (`records.py`, `vocab.py`; pure). Every value is in the vocabulary, names and numbers are unique, parents exist and form no loop, and ingredients have the right shape. The vocabulary matches the original `vocab_v1.json`; the country list is ours (`catalog/README.md`).
- **Loading** (`loading.py`, `jobs/load_catalog`). All checks run first, then one transaction, so a failure loads nothing. The same file and number again is a no-op. Different contents under a loaded number, or a number older than the newest, is refused. A later release adds dishes and updates only facts still marked generated. It never overwrites a reviewed or source-backed fact; it reports the ones it kept. It writes only the facts that changed; the order of a list such as proteins or aliases does not count as a change. It is refused if a loaded dish is missing, and it never deletes a dish. A new name for a loaded number is refused unless allowed with `--rename <number>`, because the number may have been reused for another dish (D040). A protected name is kept and reported instead, and a merged dish's name is ignored. If the names that result would repeat, ignoring case, the file is refused.
- **Identity** (`service.py`). `resolve_dish_id` follows a redirect. `merge_dishes` leaves the redirect, keeps redirects one step long, copies the old name and aliases to the target, and repoints base links without making a loop. The target keeps its aliases mark: a merge is an owner decision, so a reviewed list stays protected and can hold copied names nobody reviewed one by one. To break a loop, one base link is dropped: an unprotected one if there is one, then one an earlier merge already emptied, then a merge target's, then the lowest number. A later load uses the same rule, so it repeats what the merges decided. A split is a new dish with a new number. These functions do not commit; the caller does.
- **Changes at the same time.** Loads and merges take an advisory lock and then lock the four dish tables (`SHARE ROW EXCLUSIVE`) before reading. So they wait for an open review made with plain SQL and see it, and new reviews wait for them. Reads are not blocked. Both need a `READ COMMITTED` transaction and refuse any other.
- **Scoring** (`evaluation.py`, `jobs/evaluate_catalog`; pure, no database). Compares a batch with the answer key (D053).

### Provider menus (implemented)

`app/menus/` stores the menus of a MealMe pull. It has no routes. MealMe has not confirmed that its content may be stored (D042).

- **Reading** (`pull.py`; no database). Only stores whose match verdict is `match` are used; one marked `review` needs `--accept-review`. A store is skipped and listed if its menu is empty, its files cannot be used, the search names a service other than Grubhub, or the matched store has no `location`. One MealMe id matched to several restaurants skips all of them. Lines marked `unreadable` are left out and counted. Lines with the same section, name, description and written price load once. Dish matches made from other menus refuse the whole pull.
- **Coordinates.** A registered branch's location is the geocoded street address we searched with, not an independent store coordinate: for all 272 stores the real pull had returned by 2026-12-22, MealMe's `location` was identical to the search centre. It cannot confirm that the right store was matched.
- **Loading** (`service.py`, `jobs/load_menus/loader.py`). A dry run unless `--apply`; one transaction. The dry run does the same writes and takes them back, so it also lists and skips the stores the database would refuse. A newer pull replaces that store's items, an older one is left out, and the same one changes nothing. Pulls carry a date and no time, so other content from the stored day is left out and listed unless `--replace-same-day`; a new dish match or expiry still applies. A restaurant that comes back under a new MealMe id keeps its branch, unless that id is stored for another restaurant, which refuses the store. Stored branches that a pull can no longer load keep their menu and are listed. A matched dish that is not in the loaded catalog refuses the load. Nothing is added to the catalog.
- **Purge** (`service.py`, `jobs/load_menus/purge.py`). A dry run unless `--apply`; one transaction. Removes one source's items, its `place_sources` rows, and the places it registered that nothing else refers to; `--store` limits it to one store. Pilot facts (area, hours, exclusions) do not keep a place and go with it (D067). A place that a visit, suggestion, place state, cuisine or other source refers to stays, with the name, address and location the source gave. Its metadata then has `facts_from_purged_source`. Later purges list it, or remove it once nothing refers to it; a later load of the same restaurant uses it again. Offerings and menu questions that no other source supports go too, reviewed and published ones included (D057).

### Dish offerings (implemented)

`app/offerings/` turns stored menus into offerings (D034, D054). It has no routes. The choices D034 and D054 left open are settled in D057, except the evaluation set and pass mark for the mapping.

- **Mapping a line** (`mapping.py`; pure, no model call). Names are compared whole, after folding case, accents, punctuation, plurals and menu numbers; a line that only resembles a dish is "not in the catalog". Words for a protein or a portion at either end of a name are set aside, and the protein is recorded, also one in brackets. A line with another protein than the dish is named after is not that dish. A line that names only a kind of dish ("fried rice": the end of two or more dish names) follows D054: its own text, then the restaurant's cuisine, then a question for the owner. The pull's own `dish_id` and `match_tier` are never used for this; the reviewer sees them for comparison.
- **The mapping job** (`service.py`, `jobs/map_menus`). A dry run unless `--apply`; one transaction. Brings offerings, evidence and questions in line with every stored menu; a repeat changes nothing. It approves and publishes nothing. It follows merged dishes: a moved offering returns to pending and unpublished, unless the branch already offers the target dish, whose own review then stands and covers only the lines it saw. If that review is a rejection and none of the lines it saw is still there, that offering returns to pending too (D057, row 12). It removes offerings no line supports (a rejection stays, unless a merge sends the offering back for review), and returns an approved offering to pending if every line the reviewer saw is gone. Run it after a menu load, a catalog load, a merge or new answers.
- **Review** (`jobs/review_offerings`). Writes a CSV sheet of offerings or questions and reads the filled sheet back. Each row has a `seen` value for what it showed: the dish, its menu lines and the review, or the answer to the question. A row that would change something is skipped if that is no longer current. Answered questions can be listed again to correct them; an answer does not cover a line whose protein contradicts it. Sheets hold menu content: never commit one.
- **Publishing** (`publish`, `unpublish` in the same job). Only approved offerings, and only from sources named in `OFFERING_PUBLISHABLE_SOURCES` (empty by default).
- **The published index** (`published_offerings` in `service.py`) is the one query ranking may read. It asks for a published, approved offering of a current dish with at least one menu line that the reviewer saw, from an allowed source, and not expired; a line without an expiry has no time limit (D076). So a purge, a replaced menu, an expiry or a merge withdraws an offering without any job running.
- **Scoring** (`evaluation.py`, `jobs/evaluate_menu_mapping`; no database). Precision and recall against hand-labelled lines. The real set and its pass mark are open question 17.
- Loads, purges, mappings and reviews take the same advisory lock, so they run one at a time. A mapping then also takes the catalog lock, so no merge or catalog load commits halfway through it.

### After-meal answers (implemented on the server)

`app/meals/` records what the user ate after a Go (D038, D068).

- **`answers.py`** has the one query that says what is true of a meal now (`current_answers`): the latest event, or else the first answer, with the dish after any merge. Suggestions, the journal and the pause all read it.
- **`service.py`** confirms, records enjoyment, corrects and lists. Each write takes the user lock first and commits once. Whether a dish was new, and whether it was the first pick, are worked out each time and never stored.
- **The two-people pause** (D064) is worked out from the answers too. `paused_offerings` finds the offerings that two different users did not enjoy since the owner last looked. `jobs/review_offerings` lists them (`paused`), and `resume` records that the owner looked.

### Acquisition (planned, not implemented)

Adapters for further sources (flow 1 in section 8); today there is only the MealMe loader. LLMs may help with menu mapping, with its own evaluation set (D041). The first supply is a hand-verified index for downtown San Mateo (D042).

### Place ingestion (historical)

> **Historical.** `jobs/ingest_places` loads the 20 fictional SF fixture places. It has no product role (D027). Under the pivot, branches are registered by the acquisition pipeline instead.

## 7. Database design

All user-owned tables include `user_id`, and `created_at`/`updated_at` where applicable. Timestamps are stored in UTC. Meal schedules also store an IANA time-zone name.

### 7.1 Implemented today (migrations 0001–0015)

Thirty tables: thirteen restaurant-era ones, five for the dish catalog, one for provider menu items, three for dish offerings, two for onboarding answers, three for facts about pilot restaurants, two for after-meal answers and one for the end of the pilot. Migration 0002 revokes Supabase Data API access (D014); 0003 adds response and visit constraints; 0004 adds `user_place_states.was_visited_before_nosh`; 0005 replaces `dining_contexts` with `meal_schedules` and `saved_anchors` (D020, D026), keys sessions by user, and adds the session candidate queue; 0006 adds the dish catalog; 0007 adds `menu_items`; 0008 adds the offering tables; 0009 drops `saved_anchors` (D061); 0010 adds dish onboarding and suggestions (D067); 0011 adds after-meal answers (D068); 0012 adds two marks to `pilot_places` and the reasons `area_changed` and `closer_pick` (D072); 0013 makes a menu line's expiry optional and clears the stored placeholder (D076); 0014 removes the exact distances stored with restaurant suggestions, and 0015 adds `pilot_retention` (D079).

Under the pivot, the restaurant tables below (`user_place_states`, `visits`, and the place-shaped columns of `proposals`) become frozen, read-only history (D036). That is planned; today they are live.

#### `profiles`

- `user_id` UUID, primary key and Supabase Auth reference
- `display_name` nullable
- `onboarding_state` — `complete` once dish onboarding is done or skipped
- `deleted_at` nullable

`GET /v1/me` creates the profile on first access.

#### `meal_schedules`

One row per user and meal (D020, D026); the survey sets weekday lunch on and dinner off by default.

- `user_id`, `meal_type` (`lunch` or `dinner`) — composite primary key
- `enabled`
- `local_window_start`, `local_window_end`
- `time_zone`
- `active_days` integer array
- `price_ceiling` 1–4 (`$`–`$$$$`), NULL for no ceiling. Still accepted and stored, and used nowhere; `price_limit_cents` replaces it
- `price_limit_cents` — the highest menu price before tax and tip, $25 by default; NULL means any price (D064). Only dish suggestions use it
- `notifications_enabled` — stored; nothing reads it yet
- `version`, incremented only when a stored value changes

Validation (D016; enforced by `PUT /v1/me/meal-schedule`, which replaces the whole schedule):

- `local_window_start` / `local_window_end` are strict 24-hour `HH:MM` (00:00–23:59);
- the window ends strictly after it starts on the same local day — overnight and empty windows are rejected;
- `time_zone` must load as an IANA zone;
- `active_days` is a non-empty list of unique integers 0–6 (0 = Monday, Python `weekday()`);
- two enabled meals that share an active day must not overlap (field `meals`), so at most one window is open at a time.

Failures return `422` with code `validation_error` and the offending `field`.

#### `places`

- `id` UUID
- `canonical_name`
- `location` PostGIS geography point
- `address`
- `status`
- `metadata` JSONB for non-critical source fields. `jobs/load_menus` writes `pulled_as` (our `<area>/<slug>`), which is how it recognises a restaurant, and a purge writes `facts_from_purged_source` (§6)
- `created_at`, `updated_at`

It holds the 20 fixture places, whose names and addresses are stored and returned, and any branch `jobs/load_menus` registers. Those have status `unpublished`, and `policy_v0` reads only `active` places, so a registered branch is never suggested.

#### `place_sources`

- `id` UUID
- `place_id`
- `provider` (`fixture`, or `mealme` for branches that `jobs/load_menus` registers)
- `provider_place_id`
- `source_updated_at`
- `last_seen_at`
- unique constraint on `(provider, provider_place_id)`

#### `cuisines`

- `id` UUID
- `slug` unique
- `display_name`
- `parent_id` nullable

#### `place_cuisines`

- `place_id`
- `cuisine_id`
- `is_primary`
- unique constraint on `(place_id, cuisine_id)`

#### `user_place_states`

- `user_id`
- `place_id`
- `state`: `unknown`, `visited`, or `not_interested`
- `source`: `been_here`, `confirmation`, `manual`, `import`, or (historical) `onboarding`
- `was_visited_before_nosh`: set only by Been here already (or historical onboarding Been); never reset
- `occurred_at`
- unique constraint on `(user_id, place_id)`

Writes are a single `INSERT … ON CONFLICT (user_id, place_id) DO UPDATE`, so concurrent first-time writes cannot fail, and `was_visited_before_nosh` is OR-ed with the stored value so provenance survives any writer order. Only a Been here already response records `source = been_here` and sets the flag (D018, D025); the manual settings edit and visit confirmation never do.

Today candidate building hard-excludes any place in state `visited` or `not_interested`. Planned (D036): "Been here" becomes a familiarity signal only, and a visited restaurant no longer excludes its dishes.

#### `suggestion_sessions`

- `id` UUID
- `user_id`
- `meal_window_key`
- `schedule_version` — the meal's `meal_schedules.version` at creation
- `area` — the pilot area of a session that suggests dishes, which can change until Go or Not today (D072); NULL for restaurants
- `price_limit_override_cents` — a higher price limit the user accepted for this meal only
- `nothing_fits` JSONB — for dishes, what got in the way when nothing was left
- `anchor_source` — `area` or `device`; older sessions may say `home` or `work` (saved spots, removed by D061) or `legacy_context`; the coordinate itself is never stored
- `state` — `active`, `accepted`, `skipped`, `exhausted`, or `no_candidates`
- `policy_version`
- `candidate_queue` JSONB — ranked restaurants not yet proposed; always empty for dishes
- `created_at`, `closed_at`
- unique constraint on `(user_id, meal_window_key)`

`meal_window_key` is `YYYY-MM-DD#meal_type`, the local calendar date in the meal schedule's time zone. Session creation rejects (`422 validation_error`, field `meal_window_key`) a key whose date is not a real calendar date, whose meal is not enabled in the user's schedule, or whose weekday is not an active day, and any schedule whose stored time zone or window is invalid. These checks run only when a session is created. Creation locks the user's `meal_schedules` row so concurrent requests insert one session. Every request that may pick a dish locks the user's profile row first, so two meals of one day cannot offer the same dish; the order is always profile, meal schedule, session. A dish session whose meal was since removed or turned off can be finished but picks nothing new (D067).

For restaurants, the API at creation ranks every eligible candidate within 1,600 m once, measured from the centre of the anchor's grid cell (D079). It uses `policy_v0`, in the order successive Another responses would produce, and stores the list in `candidate_queue`; the first entry becomes proposal 1. Another and Been here already turn the next entry into a proposal, so the anchor point is never needed again. The queue holds place IDs and scores, which depend on the distance from that centre, but no distances. It is emptied when the session closes (Go, Not today, or exhaustion) and when the user opens a session for any other meal window.

#### `proposals`

- `id` UUID
- `suggestion_session_id`
- `place_id` — NOT NULL
- `cuisine_id` — set for a restaurant, NULL for a dish
- `dish_id`, `offering_id`, `pick_kind` (`familiar`, `adjacent`, `broader` or `well_known`) — set for a dish. `offering_id` becomes NULL when the offering is deleted
- `superseded_at`, `superseded_reason` — the system replaced this unanswered dish (D037): `unpublished`, `closed`, `limits_changed`, `price_changed`, `place_removed`, `area_changed` or `closer_pick`. One with `closer_pick` never counts as shown (D072)
- `sequence_number`
- `total_score`
- `score_components` JSONB
- `reason_codes` text array
- `candidate_snapshot` JSONB — for a dish, no price or menu wording
- unique constraint on `(suggestion_session_id, sequence_number)`

#### `proposal_responses`

- `id` UUID
- `proposal_id`
- `user_id`
- `response`: `go`, `another`, `not_today`, or `been_here`
- `client_event_id` unique
- `responded_at`
- unique constraint on `proposal_id` (one response per proposal)

Response writes lock the owning suggestion-session row before reading the stored response or session state, so concurrent responders are serialised:

- identical retry (same proposal and action) → the stored response is returned;
- a different action on an already-answered proposal, including the loser of a concurrent race → `409 conflict`, never `422 invalid_state_transition`;
- a reused `client_event_id` for another proposal or action → `409 conflict`; for another user → `403 forbidden`;
- Go on a dish that can no longer be eaten, or any answer to a superseded one → `409 proposal_stale`;
- `422 invalid_state_transition` is reserved for unanswered proposals in a closed session;
- integrity errors from any other constraint propagate unchanged;
- every replay (same event, or same action under a new event) returns a result equivalent to the original: Go → `accepted`, Not today → `skipped`, Another → the proposal it generated with `active`, or `exhausted` with `no_candidates: true` when it generated none — even if the session has since moved on. For a dish, Another returns the session's current open pick instead, or its state when it has none, because the pick it generated may have been superseded.

#### `visits`

- `id` UUID
- `user_id`
- `place_id`
- `proposal_id` nullable
- `visited_at`
- `confirmation_source` (`app_confirmation` or `manual`)
- `rating`: positive or negative (required by the API at creation)
- `created_at`, `corrected_at`

A proposal-backed visit requires a prior `go` response on that exact proposal and a matching place. A dish proposal is refused (`422 dish_proposal`): it is confirmed as a meal. A visit without `proposal_id` (manual, D015) is accepted. `PATCH /v1/visits/{visit_id}` overwrites `rating` and/or `visited_at` and sets `corrected_at`; it keeps no history. `GET /v1/visits` pages in `(visited_at DESC, id DESC)` order. The cursor is the last visit ID of the previous page and must belong to the caller. A visit for an unknown `place_id` returns `404 not_found`.

#### `device_tokens`

- `id` UUID
- `user_id`
- `platform`
- `expo_push_token`
- `last_seen_at`
- `disabled_at` nullable

#### `notification_deliveries`

- `id` UUID
- `user_id`
- `suggestion_session_id` nullable
- `kind`
- `deduplication_key` unique
- `provider_message_id` nullable
- `state`
- `attempt_count`
- `scheduled_for`, `sent_at`

Nothing writes to `device_tokens` or `notification_deliveries` today.

#### Shared dish catalog (migration 0006)

Owned by Nosh (D034): not provider content and not personal data, so a user's deletion never touches it. Filled only by `jobs/load_catalog`. Menu items, offerings, loved dishes, dish proposals and pilot exclusions refer to it. No foreign key cascades, so a dish cannot be deleted by accident.

- **`catalog_releases`** — one row per loaded version: `edition` and `release` (unique together, D053), `rules_version`, `source_sha256`, `dish_count`, `loaded_at`.
- **`dishes`** — `id` is the permanent catalog number (D040). The database never generates it. The facts are typed columns: `name`, `home_country` (exactly one, required), `secondary_country`, `cuisine_tags`, `base_dish_id`, `adaptations`, `orderable`, `format`, `role`, `proteins`, `starch`, `methods`, `spice` (0–3), `heaviness` (1–3), `temperature`, `flavours`, `textures`, `typically_contains`, `us_familiarity` (1–4), `meal_fit`, `description`, `note`. Also `merged_into_id` (the redirect), `first_release_id` and `last_release_id` (the newest release loaded while the dish was unmerged). A name is unique, ignoring case, among dishes that are not merged. There is no variant level (D046). `base_dish_id` is for ranking similarity only; it never affects novelty or rewards.
- **`dish_aliases`** — `dish_id` and `alias`. No ID of their own. Unique within a dish, ignoring case; two dishes may share one.
- **`dish_ingredients`** — `dish_id`, `name`, `role`, `centrality` (1–3), `position`.
- **`dish_fact_marks`** — one row for every dish and fact, including the name, aliases and ingredients: `mark` (`generated`, `reviewed` or `source_backed`), `source_reference` (required for `source_backed`), `marked_at` (D040). A merge that copies names keeps the target's `aliases` mark.

Allowed text values are checked in `app/catalog/vocab.py`, not in the database. `typically_contains` describes the usual recipe, not any restaurant's version.

#### `menu_items` (migration 0007)

Provider content (D034): one line of a source's menu for one branch. Filled only by `jobs/load_menus`. Suggestions read it only through a published offering.

- `id` UUID
- `place_source_id` — the branch's `place_sources` row; deleting that row deletes its items
- `source` (today only `mealme`), `provider_item_id` nullable
- `section` nullable, `name`, `description` nullable. MealMe gives no menu sections; the pull fills `section` with the names of the item's option groups
- `price_cents` nullable: a source price of 0 is stored as NULL, meaning no single price was given
- `source_url`, `retrieved_at`, `expires_at` (empty: no time limit, the default; D076), `created_at`. No image URL is stored
- `dish_id` nullable and `match_tier` — an **unreviewed, generated** catalog match. Both are set or neither is. It is evidence for a later review, never a published offering. If the dish has been merged since, follow its redirect

#### Dish offerings (migration 0008)

Filled only by `jobs/map_menus` and `jobs/review_offerings`. They count as derived from provider content and are purged with their source (D057).

- **`dish_offerings`** — one dish at one branch (`place_id` and `dish_id`, unique together). `status` is `pending`, `approved` or `rejected`; `reviewed_at`, and `reviewed_lines` with a hash of each menu line the reviewer saw; `published_at`, only on an approved one; `pause_reviewed_at`, when the owner last looked at it after two people did not enjoy it (migration 0011). It has no source or expiry of its own: they are those of its menu lines.
- **`offering_evidence`** — the menu lines behind an offering: `menu_item_id` (primary key; the row goes when the line goes), `offering_id`, `method` (`name`, `alias`, `description`, `inferred_from_cuisine` or `owner`), `line_key` (the line's hash) and `protein`, the restaurant's choice of protein (D040).
- **`menu_questions`** — what a kind of dish means at one restaurant (D054, step 3): `place_id` and `kind` (unique together), `candidate_dish_ids`, `answered_at` and `dish_id`. An answer without a dish means that none fits.

#### Onboarding answers (migration 0010)

Personal data; both product-data and account deletion remove it.

- **`user_food_limits`** — `user_id` and `food_limit`: `meat_and_fish`, `pork`, `beef`, `fish`, `shellfish`, `dairy` or `spicy` (D063).
- **`user_loved_dishes`** — `user_id`, `dish_id`, `created_at`. A pin follows its dish through a merge.

#### Pilot restaurants (migrations 0010 and 0012)

Filled only by `jobs/load_place_facts`. Gathered from restaurants' own sites, or decided by the owner. Rows go when their place is deleted.

- **`pilot_places`** — `place_id`, `area`, `recommended` (the owner's yes or no; NULL is no answer yet and does not block), `decided_at`, `exact_point` (the place's location is its own address, so a phone may measure the way to it) and `is_chain` (ranks lower). `area` is an id from `app/places/areas.json`.
- **`place_hours`** — `place_id`, `weekday` (0 = Monday), `open_minute`, `close_minute` (over 1440 when it is past midnight; read in the user's schedule time zone, which the pilot assumes is the restaurant's too), `source_url`, `checked_on`. A place without rows is never suggested.
- **`place_dish_exclusions`** — `place_id`, `dish_id`, `meal_type`: a dish that is only a starter there, or only on another meal's menu.

#### After-meal answers (migration 0011)

Personal data. Rows go with their proposal, so both product-data and account deletion remove them. They hold no menu wording or price. The meal's day, restaurant and picked dish are read from the proposal and session.

- **`dish_experiences`**: the first answer, never changed. `id`, `user_id`, `proposal_id` (unique), `outcome` (`ate_pick`, `ate_other` or `didnt_go`), `dish_id`, `dish_name` (the user's own words, only when there is no `dish_id`), `was_pinned` (whether the dish was pinned at that moment) and `created_at`.
- **`dish_experience_events`**: later answers, append-only. `experience_id` and `sequence` (unique together), `kind` (`enjoyment` or `correction`), the whole answer after the event (`outcome`, `dish_id`, `dish_name`, `was_pinned`, `enjoyment_answered`, `enjoyed`), `client_key` (for a correction, unique per meal) and `created_at`. `enjoyed` is NULL in an answered question if the user skipped it.

### 7.2 Planned (not implemented)

> None of the tables in this section exist, except `menu_items`, `dish_offerings`, the onboarding answers, the after-meal answers and the reuse of `places` and `place_sources`. They are the minimum set implied by D032–D040. The shared catalog is built (§7.1). Column-level design is not done; only purposes are described. All are created by additive migrations with tested downgrades, so existing data stays readable (D036).

**Three data classes (D034).** Every table belongs to exactly one class, except the offering tables, which are derived from provider content (see below):

1. **Shared catalog** (owned by Nosh): built; see §7.1.
2. **Provider content** (from outside sources): `menu_items` (built; see §7.1), and the source-backed parts of `places`/`place_sources`. Every provider-content row is tagged with its source and retrieval date, and an expiry if the source's terms set one (D076), and all content from one source can be purged on its own.
3. **Personal data** (what a user tells Nosh or does in it): the onboarding answers and after-meal answers (built; see §7.1), `reward`, and the meal area.

`dish_offerings` (built; see §7.1) links catalog to branch. It is Nosh's reviewed, published claim that a branch serves a dish, built from provider evidence. It counts as derived from that content: an expiry withdraws it at once, and a purge deletes it with its review unless another source supports it (D057).

#### Branch registry and provider content

- **`places` and `place_sources` (reused)** — become the registry of restaurant branches. A branch is one physical restaurant location. The existing fixture rows stay as history. Google content other than place IDs is not stored (D034, keeping the D022 rule).
- **`menu_items`** — built; see §7.1. Menu evidence shows a dish is offered, not that it is good.

#### Published offerings

- **`dish_offerings`** — built; see §7.1. The published link "this branch serves this dish", created only after mapping and review (D034). Meal-time ranking reads only published offerings. Anything specific to how one restaurant prepares a dish lives here, not in the catalog (D040). A menu item is never guessed into a more specific dish. A menu line that names only a generic dish ("fried rice") is mapped by D054: its own name and description first, then the restaurant's cuisine only when exactly one qualified dish fits (marked inferred), otherwise the owner decides once for that restaurant.

#### Personal data

- **Onboarding answers** — built as `user_food_limits` and `user_loved_dishes`; see §7.1.
- **After-meal answers** — built as `dish_experiences` and `dish_experience_events`; see §7.1. Together with the dishes pinned in onboarding (D063) they are the source of truth for novelty and taste. Retracting an experience will invalidate its reward (D038).
- **`reward`** — a discovery reward earned from a dish experience (D038, D039). Inserted idempotently, so a retry cannot create a second reward. Each reward is individually valid or invalid; changing whether the dish was enjoyed never changes a reward. A dish new to the user (including a newly named version of a familiar dish, D046) earns a journal entry and a discovery moment; a cosmetic unlocks only when the dish's home country is also new to the user.
- **Avatar — computed, not stored (D039).** The avatar is always computed from the currently valid rewards, so a retraction removes a cosmetic. There is no avatar table.

#### Changes to an existing table

- **`proposals`** gains a nullable reference to a dish offering, in an additive migration. Today `proposals.place_id` and `proposals.cuisine_id` are NOT NULL; the offering reference is decided (D032); dish proposals keep filling `place_id`, `cuisine_id` becomes nullable and stays empty for them, and a dish proposal also stores the dish ID so that history survives a purge of the offering (D064). A system-superseded proposal is marked on the proposal itself, with the time and the reason, apart from `proposal_responses` (D037, D064).

#### To be designed (open questions, not tables)

These structures are needed but not decided. No table is added for them here.

- **Where the meal area is stored (D035).** It is a coarse cell, never a point. Cell size, confirmation, and retention are open question 11.
- **Source registry (D034)** — whether sources need a table of their own. Today a source is the `provider` / `source` text, which is enough for a purge. Nothing removes expired rows yet.

## 8. Planned data flows

> **Planned — none of these flows exists end to end.** Of flow 1, the steps from a MealMe pull to publishing are built as batch jobs (§6), and downtown San Mateo has been through them (2026-12-25). Of flow 2, the ranking and the proposal are built, for a named pilot area instead of the coarse cell; the delivery is not. Flow 3 is built except the rewards and the avatar (D068). Today the app requests a session, `policy_v0` ranks fixture places, and the user confirms a restaurant visit.

```text
(1) OFFLINE ACQUISITION  (batch jobs; LLM allowed with evaluation sets, D041)

  sources ─► adapters ─► branch match ─► source-backed ─► mapping to ─► review ─► published
  (D042,      (one per    (places /       menu items       the catalog   (human)    offering
  undecided)  source)     place_sources)  (menu_item,      (dish,                   (dish_offering)
                                          tagged source,   dish_alias)
                                          date)

(2) MEAL-TIME RANKING  (deterministic; no LLM call, D006, D041)

  meal schedule ──┐
  meal area ──────┤      ┌──────────────────────┐
  (coarse cell)   ├─────►│ deterministic dish   │─► one proposal ─► scheduled delivery
  published ──────┤      │ ranking (versioned)  │   (proposals +     (dish named only when a
  offerings       │      └──────────────────────┘    offering ref)    meal area exists; else a
  live place ─────┘                                                  generic nudge, D035)
  status/hours
  (eligibility only: can make an offering ineligible now;
   never shows a restaurant serves a dish; the pilot uses
   stored hours from restaurants' own sites, D064)

(3) OUTCOME  (one request, one transaction, D038)

  confirmation ─► ┌─────────────────────────────────────────────┐
  (actual dish,   │ write dish_experiences                      │
   or "I ate      │ novelty check under a per-user lock         │
   something      │ insert rewards idempotently                 │
   else")         └──────────────────────┬──────────────────────┘
                                         ▼
                  derived taste evidence · journal · avatar computed from valid rewards
```

## 9. Transactions

### Implemented today

- Every service function that writes calls `db.commit()` itself. The request dependency does not commit. Read functions do not commit; `upsert_user_place_state` deliberately does not, so its caller's commit includes it. `GET /v1/me` commits because it creates the profile on first access.
- Recording a proposal response uses a savepoint around the insert so a uniqueness race can be interpreted without losing the session lock.
- `confirm_visit` does a full session rollback (not a savepoint) when it loses a uniqueness race, then re-reads the existing visit.
- `update_visit` overwrites `rating` and/or `visited_at` and sets `corrected_at`. It keeps no history and writes no event.
- Confirming a dish meal, answering about enjoyment and correcting (`app/meals/`) each take the user lock first and commit once, at the end. Corrections are appended (D038).

### Planned (D038, not implemented)

- The older application services stop committing on their own. Each request commits exactly once.
- Rewards are inserted idempotently, in the transaction that confirms the meal.

## 10. API conventions

- Base path: `/v1`
- JSON field names: `snake_case`
- Identifiers: server-generated UUIDs
- Time values: RFC 3339 UTC timestamps; local schedules also include an IANA time zone
- Pagination: cursor-based when needed
- Errors: stable machine-readable code, human-readable message, and optional field details — `{"code", "message", "field"?}`. Schema validation failures use code `validation_error` with the first offending `field` and keep FastAPI's per-field list under `detail`. Unknown resources (including place IDs) return `404 not_found`.
- Writes from the mobile app carry a unique `client_event_id` or are idempotent by design (full-replacement `PUT`s)
- Authentication: Supabase bearer token
- Authorization: server-side ownership checks on every user resource
- API changes are reflected in OpenAPI in the same pull request (and in the generated TypeScript client once it exists)

### Endpoints implemented today

```text
GET    /v1/me
DELETE /v1/me/product-data
DELETE /v1/me/account                  # product data and sign-in identity (D061)

GET    /v1/me/onboarding
PUT    /v1/me/onboarding               # full replacement; idempotent
GET    /v1/onboarding/dishes           # well-known dishes to pin
GET    /v1/dishes/search

GET    /v1/me/meal-schedule
PUT    /v1/me/meal-schedule            # full replacement; idempotent

PUT    /v1/places/{place_id}/state     # manual settings edit

GET    /v1/areas                       # areas with a dish for lunch
POST   /v1/suggestion-options          # what the next dish could be; reads only
POST   /v1/suggestion-sessions
GET    /v1/suggestion-sessions/{session_id}
POST   /v1/suggestion-sessions/{session_id}/price-raise   # dishes; this meal only
POST   /v1/proposals/{proposal_id}/responses

POST   /v1/meals                       # what was eaten after a Go on a dish
GET    /v1/meals                       # the journal, newest meal first
GET    /v1/meals/pending               # dish picks with a Go and no answer yet
GET    /v1/meals/options               # the restaurant's other published dishes
POST   /v1/meals/{meal_id}/enjoyment
POST   /v1/meals/{meal_id}/corrections

POST   /v1/visits
PATCH  /v1/visits/{visit_id}
GET    /v1/visits
GET    /v1/progress

GET    /health/live
GET    /health/ready
```

There are no device routes. Visit responses are place-shaped. A proposal has `kind_of_proposal`: for a `dish` it carries `dish` (the card's facts, with the price and menu wording read live), and an empty `cuisine_name`. `distance_meters` is always null, for restaurants too (D079). `GET /v1/progress` reports the superseded D002 restaurant metric.

`POST /v1/suggestion-sessions` takes `meal_window_key` and either `area` (the name of a pilot area; gives dishes) or `location` (`{latitude, longitude}`, transient, never logged or stored, and reduced to the centre of a coarse grid cell; gives restaurants). A repeat request for the same user and meal window returns the existing session whichever it carries, always with HTTP 201. If that session suggests dishes, POST first replaces an unanswered dish that can no longer be eaten, and looks again if it had found none; GET never changes anything. `picks_left` and `nothing_fits` (what got in the way, and a price increase that would help) are null for restaurants. Creating a session empties the candidate queues of the user's other sessions.

For picks near the user (D072):

- `GET /v1/areas` gives `areas`, each with `id`, `name`, `group`, `dish_count`, `place_count` and `ready`.
- `POST /v1/suggestion-options` takes `meal_window_key`, `area`, `nearby` (default false: add places with an exact point in neighboring areas), `after_another` (default false: with a pick open, list what could follow an Another), `repick` (default false: list what could replace an open pick made before the day of the meal; not together with `after_another`) and `price_limit_cents` (list what a price raise to this amount would give; it must be higher than the limit in force). It gives `session_id` (null without a session), `picks_left` and `options`: `offering_id`, `place_id`, `place_name`, `area`, `dish_id`, `dish_name`, `pick_kind`, `score` and `place_point` (`[latitude, longitude]`, or null when it is not exact). It refuses what opening a session refuses. The list is empty while a pick is open, and when no picks are left.
- `POST /v1/suggestion-sessions`, a `price-raise` and an `another` response take an optional `offering_id`. If it is an option at that moment it becomes the pick, otherwise the server picks. Except with `repick`, an open pick is never changed by it. With any other response it gets `422 validation_error`.
- `POST /v1/suggestion-sessions` takes `repick` (default false). On the day of the meal, `offering_id` may then replace an open pick made on an earlier day, while nothing in the session was answered. Otherwise the pick stays. A repeat changes nothing.
- `GET /v1/meals/pending` items carry the restaurant's `address`, which can be null.

`POST /v1/suggestion-sessions` with another `area` moves an existing dish session there, until Go or Not today. An unanswered pick that is not in the new area or a neighbor of it is replaced. An area without restaurants gets `422`.

A window key is accepted for any date, also far ahead, if the meal is on and the date's weekday is one of its active days. So tomorrow's lunch, or Monday's on a Friday, can be opened early. The pick is checked against the restaurant's hours on the lunch's own day, at the window's start; opening the session again checks it again.

`POST /v1/proposals/{proposal_id}/responses` accepts `go`, `another`, `not_today`, and `been_here`. Been here already (D025) marks the place visited before Nosh and advances to the next proposal like Another; it is stored as its own response. A dish refuses `been_here` (D064).

The meal routes (D068):

- `POST /v1/meals` takes `proposal_id`, `outcome`, and for `ate_other` either `dish_id` or `dish_name`. The first answer gets `201`. Any repeat gets `200` and the stored meal, unchanged. Errors: `404 not_found`, `403 forbidden`, `422 restaurant_proposal`, `422 proposal_not_accepted` without a Go, and `422 validation_error`.
- `POST .../enjoyment` takes `enjoyed`: true, false, or null for skipped. The first answer stays. A meal that was not eaten gets `422 invalid_state_transition`.
- `POST .../corrections` takes `key` (a UUID the app makes) and the whole answer again, with `enjoyed`. A repeated key changes nothing. `didnt_go` takes the meal back.
- `GET /v1/meals` pages with `limit` and `cursor`, the last meal ID of the previous page, which must belong to the caller.
- `GET /v1/meals/options` takes `proposal_id`. It has the same ownership and Go errors as `POST /v1/meals`.
- A meal has `is_new`, `is_first_pick` and `corrected`, all worked out from the stored answers, and `dish_name`, always the words to show.

**Planned (not implemented):** device registration routes; routes for rewards and the avatar; and retirement of the visit and place-state write endpoints (timing is open question 15). Route shapes are not designed.

## 11. Suggestion sessions and state machine

### Implemented today

```text
active ── Another / Been here already ──► active with next proposal
  │  │                                    (exhausted when none remain)
  │  └── Not today ─► skipped   (session closed, queue emptied)
  │
  └── Go ───────────► accepted  (session closed, queue emptied)
                         │
                         ▼
                   visit confirmation (client screen)
                         ├── Yes ──► POST /v1/visits (visit + rating)
                         ├── No ───► client only; nothing sent or stored
                         └── Later ► client only; nothing sent or stored

no candidates at creation ─► no_candidates
```

A session that suggests dishes uses the same states, with these differences (D037, D064, D067):

- The next dish is ranked when it is needed, from current data. After the third Another the session is `exhausted`.
- The next dish may be the phone's choice, `offering_id` (D072). It may be in a neighboring area.
- A POST with another area moves the session (D072).
- On the day of the meal, a POST with `repick` may replace a pick made before that day. The old one counts as never shown (D072).
- A repeated POST may mark the unanswered dish superseded and pick again. That is not a response and does not use up a pick.
- `no_candidates`, and `exhausted` with picks left, become `active` again if a repeated POST or a price increase finds a dish.

State transitions are validated by the server, and duplicate requests return the already-recorded result. "No, I didn't go" and "Remind me later" exist only in the app. The "No" screen says the place will be suggested again, but nothing makes that happen.

After Go on a dish, `POST /v1/meals` records what was eaten, including something else (D037, D068). The session itself does not change.

### Planned (D037, not implemented)

- If an accepted offering goes stale, the user sees a notice.

## 12. Authentication and authorization

Implemented today:

- Supabase Auth provides passwordless email authentication.
- The mobile app is configured with only the Supabase project URL and the project's **publishable** key (the client-safe key that replaces the legacy `anon` key); it never holds a secret or service-role key. It obtains a user access token (Supabase JWT).
- Mobile sign-in is a one-time email code (`signInWithOtp` then `verifyOtp` with type `email`), which works when the email is opened on another device. The Supabase email templates for sign-in and sign-up must include `{{ .Token }}`.
- One `AuthProvider` (`apps/mobile/src/auth/`) owns the session for the whole app. The session persists in the iOS Keychain through `expo-secure-store`, split into chunks because a session can exceed SecureStore's 2 KB per-value limit. Tokens auto-refresh only while the app is in the foreground, and every API request reads the current access token.
- Query keys are scoped by user ID, and in-flight queries are cancelled and the query cache cleared whenever the signed-in user changes (sign-in, sign-out, account switch, data deletion), so one account's data is never shown to another.
- The mobile app runs in local-dev mode (UUID sign-in) when no Supabase URL and key are configured; it must match the API's `AUTH_LOCAL_DEV` setting.
- FastAPI validates signature, expiry, issuer (`{SUPABASE_URL}/auth/v1`), audience (`authenticated`), role (`authenticated`), and UUID subject. `SUPABASE_URL` is required in production mode.
- Signature verification uses the project's JWKS (`{SUPABASE_URL}/auth/v1/.well-known/jwks.json`, RS256/ES256 asymmetric signing keys), so the API needs no shared JWT secret. `SUPABASE_JWT_SECRET` (HS256) exists only for projects still on the legacy shared secret; leave it empty for new projects.
- Local/test environments use a UUID-bypass adapter (`AUTH_LOCAL_DEV=true`) restricted to loopback database hosts and guarded by `APP_ENVIRONMENT`.
- The Supabase Data API is blocked at the database level (migration 0002 revokes all privileges from the `anon` and `authenticated` roles; D014).
- FastAPI connects as the superuser (local Docker) or as Supabase's `postgres` role (production). That role is not a superuser, but it owns the product tables. PostGIS must be in Supabase's `extensions` schema: in `public`, its tables belong to Supabase's superuser and migration 0002 cannot revoke them. `alembic/env.py` refuses to migrate otherwise.
- The mobile app does not directly write product tables.
- Database row-level security is defense in depth, not a substitute for API authorization.

## 13. Account and data deletion

### Implemented today

`DELETE /v1/me/product-data` removes product data: visits, notification deliveries, suggestion sessions with their proposals, responses and after-meal answers, meal schedules, food limits, loved dishes, place states, device tokens, and the profile. It does **not** delete the Supabase sign-in identity.

`DELETE /v1/me/account` (D061) first looks the user up through the Supabase Auth admin API (`app/auth/admin.py`), read-only, to confirm that the service-role key works. It then deletes the same product data and commits, and last deletes the identity through the same API. A user that Supabase no longer knows passes the check. Both deletions succeed when there is nothing left to delete, so a repeat is safe.

| Answer | Meaning |
|---|---|
| `204` | Product data and identity are gone (or already were) |
| `502 identity_deletion_failed` | Product data is gone; the identity may remain. The user can still sign in, and repeating the request finishes the job |
| `503 account_deletion_unavailable` | Nothing was deleted by this request. Either there is no usable `SUPABASE_SERVICE_ROLE_KEY` (empty, or not plain printable ASCII), or the server is in local-dev mode, or the lookup failed: Supabase refused the key (401 or 403), gave another error, or could not be reached |

Product data goes first because a user without an identity could never sign in to remove the rest. The service-role key stays on the server and is never logged. An access token issued before deletion stays valid until it expires, so another signed-in device could still write in that time. A request already in progress that commits just after the deletion can also leave rows. Both gaps are accepted for the private pilot and must be revisited before a wider release (D061, choice 4).

**After the pilot (D079).** `app/retention/` deletes everyone's data once the pilot has been over for 90 days. It does nothing until `PILOT_END_DATE` is set; no date is set.

- `pilot_retention` has at most one row: `end_date`, `first_seen_at` (when the server, or the job with `--apply`, first saw that date), and when the last deletion that found anyone began, with its counts. The counts stay empty if it was interrupted. `confirmed_supabase_host` is the host, and only the host, of the Supabase project known to be the right one. It is not personal data. Another date replaces the row. Without the setting, the server removes it at its start, and tries again if that fails.
- `plan_deletion()` is pure. A deletion is due when the date is 90 days past (UTC) and was first seen at least 7 days ago.
- It covers each user with a profile or any other row of their own, in two passes. First everyone's product data goes, one transaction for each user, which leaves an empty profile. Then, user by user, the identity goes, and then the profile. Identities that Supabase does not know are counted apart, because that is also what another project would answer. Once the pass is over, their profiles go too if the host is confirmed: it deleted an identity in this run or an earlier one under the same end date, or the owner ran the job with `--identities-already-gone`. If not, they stay and the run is incomplete. An access token can outlive its identity, normally by up to an hour, so a phone can write a new profile after the deletion; with the host confirmed, the next run removes it. At the end the users and rows are counted again, and anyone left makes the run incomplete. Without a usable key, or when Supabase refuses, the empty profile stays, so that the next run finds the identity. An error with one user does not stop the others.
- It runs in the API process 30 seconds after each start and then every 24 hours, and as `jobs/delete_after_pilot`. A PostgreSQL advisory lock keeps two runs apart. Errors are logged and never reach a request. An incomplete run is logged as an error, and the job exits with 1. The log has dates and counts only.
- **Limits.** The check runs only while the server is awake: the machine stops when idle, and a free Supabase project pauses. On or after the due date, wake the server or run the job, and check the report. People with a sign-in but no rows in the database are not found; remove them in Supabase. Logs, email records and backups are not touched.

### Planned (not implemented)

Deletion must also remove:

- `reward`, the personal table that is still to come;
- the meal area, wherever it is stored (D035);
- pending and scheduled notifications for the user.

The shared catalog and provider content are not personal data and are not removed by a user's deletion. Provider content is instead purgeable per source (D034).

## 14. Notifications

### Implemented today

Two tables only (`device_tokens`, `notification_deliveries`). There is no worker, no device route, and no push sending. `meal_schedules.notifications_enabled` is stored. `expo-notifications` is installed in the app but not imported.

### Planned (D035, not implemented)

- When the user has a meal area, a meal-time notification may name the proposed dish.
- When no meal area exists, the notification is a generic nudge (D035). How and when the suggestion is then produced is not decided (open questions 11 and 12).
- Put only opaque identifiers and non-sensitive display text in the payload.
- Confirmation prompts deep-link to the stored suggestion session.
- Use a unique deduplication key per user, meal window, and notification kind.
- Keep the in-app flow usable when notification permission is denied.
- Send time, payload content, and actions are open (open question 12).

> **Superseded:** D023 (notifications are location-free nudges that never name a place) was superseded by D035 before it was implemented.

## 15. Location

- **Today:** the API accepts a transient `location` per session (D017); the coordinate is never stored or logged. Database errors are logged without query parameters for the same reason. Before anything uses it, the point becomes the centre of a 0.005 degree grid cell, about 550 by 440 m (`app/places/coarsen.py`, D079). Candidates, scores and order come from that centre, and no distance is stored or returned. This grid is not the meal-area cell planned below, whose size is open (question 11). No Home or Work point is stored (D061). The app always sends a hard-coded San Francisco point.
- **Planned (D035):** the user confirms a coarse meal area per meal, stored as a coarse cell and never as a point. The app revalidates it with foreground location when opened. Background location, geofencing, and continuous tracking remain prohibited (D010, D017).

## 16. LLM boundary (D041, not implemented)

- LLMs may be used **offline only**: for catalog generation and for mapping menu items to the catalog. Each use has its own evaluation set. For catalog generation the set and pass mark are decided (D053); for menu mapping they are open question 17.
- LLM output enters the product only as stored facts marked generated, reviewed, or source-backed (D040), and through reviewed offerings (D034).
- Meal-time ranking stays deterministic and makes no LLM call.
- No microservices, graph database, vector service, or event platform. pgvector stays absent (D013).
- Untrusted provider text is never placed into a model prompt without isolation and validation.
- Tracing for offline LLM jobs is kept separate from the deterministic recommendation path.

No LLM is used anywhere in the code today.

## 17. Testing strategy

Run the checks in `README.md` for current results; this document does not record test counts.

### Unit tests

- score functions and policy priors;
- hard-filter invariants;
- state-machine transitions;
- time-window and daylight-saving calculations;
- response semantics;
- serialization and validation.

### Integration tests

- PostGIS radius queries;
- migrations from an empty database, with rollback;
- idempotent session and response writes, including genuine concurrent-database tests;
- authorization boundaries;
- product-data deletion cleanup;
- account deletion with a fake identity client: every personal table emptied, other users untouched, repeats, retry after a failure, and no credential; and the 0009 upgrade and downgrade with a saved point present;
- menu loading, replacement, per-source purge, registered branches staying out of suggestions, and the 0007 downgrade with rows present;
- offerings: mapping repeats, review of changed menus, publishing, expiry, merges, purge, old review sheets, two mappings at once, a merge during a mapping, and the 0008 downgrade with rows present;
- dish onboarding and suggestions: the whole loop, ownership, retries, requests at the same time, superseding, a stale Go, the price increase, purge and deletion, restaurant sessions left as they were, and the 0010 downgrade with rows present;
- after-meal answers: first answers, retries, ownership, simultaneous requests, corrections and what they make new again, merges, purge and deletion, what they teach the suggestions, and the two-people pause.
- catalog loading, protected facts, reviews made during a load or merge, merges and redirects, and the 0006 downgrade with rows present.

Planned additions: notification deduplication; single-commit confirmation with idempotent rewards under concurrency; correction and retraction re-evaluating rewards; deletion of the new personal tables.

### Contract tests (planned)

- OpenAPI schema generation;
- generated TypeScript client is current;
- supported mobile-client version behaviour.

### Evaluation tests

- Retain the existing cuisine-policy simulator as a regression and mechanism test.
- Compare policy versions on common synthetic or logged sessions.
- Today: prevent release if a policy recommends visited or ineligible places.
- Today: a generated catalog batch is scored against the answer key (D053), offline and outside CI, because the key is read from the full catalog.
- Today: the menu mapping can be scored against hand-labelled lines; only an invented example exists. Planned: the real evaluation set (D041, open question 17); the dish policy never recommends an offering that is unpublished, ineligible, or against an explicit constraint.

## 18. Environments and deployment

### Local (implemented)

- Docker Compose PostgreSQL with PostGIS: `db` (port 5432, development data) and `db_test` (port 5433, disposable, `--profile test`); pgvector absent (D013)
- FastAPI development server
- Expo app in local-dev or Supabase sign-in mode
- deterministic fixture data

### Shared development (planned)

- separate Supabase project
- deployed API container
- Expo development build
- synthetic or consenting tester data only

### Production/TestFlight (planned)

D048 places the first EAS/TestFlight build and the Fly.io deployment in Milestone 6 (notification worker and meal area), because push needs a real build and the worker needs a running server. The real app icon is done (PR #16). A separate owner-only personal build (D051) already exists and has been on TestFlight since 2026-12-16; it does not count as the Milestone 6 build.

- separate Supabase project with PostGIS
- API on Fly.io, connecting through Supabase's direct or session connection (not the transaction pooler); `alembic upgrade head` as a release step (D030). Done by hand on 2026-12-24 (`services/api/Dockerfile`, `fly.toml`; README, "Deploy the API"). Each server opens at most 5 database connections, to fit the session pooler's limit
- migration-only database changes through CI/CD
- protected secrets
- EAS/TestFlight build with bundle identifier `com.winstontang.nosh` (D029)
- backups and the account-deletion procedure tested before inviting users

The API remains a standard container with environment-based configuration; no Fly-specific service becomes a core dependency (D012, D030).

## 19. Observability

- Structured logs with request ID, user pseudonymous ID, endpoint, duration, and error code
- No precise coordinates, email addresses, access tokens, or free-form personal text in logs
- Planned metrics: API errors, job failures, notification failures, no-candidate sessions, recommendation latency, and (offline) acquisition and mapping job outcomes
- Persist product events in first-party tables before adding a third-party analytics SDK

## 20. Security and privacy

- Least-privilege credentials per environment
- TLS for all remote traffic
- Secrets outside the repository
- Coordinates excluded from routine logs and error reports; the planned meal area is a coarse cell, never a point
- Explicit account deletion and scheduled-job cancellation
- Required before outside testers (D061): deletion that includes the sign-in identity, no exact Home or Work point stored on the server, and a privacy policy link in the app. The code is built; the service-role key, the policy and its address are not in place
- Everyone's data is deleted 90 days after `PILOT_END_DATE` (D079, section 13). No date is set, so nothing is scheduled
- Provider content tagged with source and retrieval date, and an expiry if the source's terms set one (D076), and purgeable per source (D034)
- Each source's license rules represented in acquisition and display code once its rights are established (D042)
- Untrusted provider text never inserted into model prompts without isolation and validation

## 21. Evolution path

Add complexity only when evidence requires it:

1. Hand-verified San Mateo offering index → measured sources chosen by the D042 experiment
2. Simple worker polling → managed scheduled jobs or a queue
3. Factual reason codes → grounded explanations
4. Structured filters → hybrid search (would add pgvector; deferred per D013)
5. Private cohort → public App Store readiness
6. Later extension points only, with nothing built now: Nosh Meals and social features (including group preferences)

## 22. Provider terms constraints

> **Superseded as the supply model.** D021 (Google Places end to end) and D022 (store only provider IDs) were superseded by D034 before a Google provider was built. Their detailed rules (one provider in the meal-time path, live fetches, field masks, free-tier quotas) no longer describe the plan. The evidence in `docs/research/2026-10-20-place-data-and-map-terms.md` is kept as historical research.

Rules that still stand:

- **Google content other than place IDs is not stored** (D034, keeping the D022 rule).
- **Every item of provider content is tagged** with its source, retrieval date, and expiry, and each source's content can be purged on its own (D034).
- **Rights are measured, not assumed.** Whether any source's content may be stored, processed, or displayed is established per source by the D042 experiment. This document asserts no vendor's rights, prices, or coverage.
- **Keys** stay in server configuration or are restricted to the app's bundle identifier, and are never logged.
- **Tests and CI** use fixture data and need no provider key.

Still open: which map the dish card shows and which maps app Go opens (open question 5; the code opens Apple Maps), and which provider would supply a live check of status and hours after the pilot (rest of open question 4; the pilot has none, D064).

## 23. Open questions

These are not decided. The canonical list is "Open questions" in DECISIONS.md; the numbers below refer to it. Questions 1, 7–10, 18–25 are answered (D046, D048, D054, D057, D061, D063, D064) and no longer listed here. The scheduled eating time (26) also stays open; D067 says what the server does until then.

- A provider for a live check of place status and hours after the pilot (4; the pilot has none, D064); map and handoff (5).
- Sources and their rights (3); budget (2).
- Policy weights and the lasting familiar/new balance (6; D064 gives a starting setting).
- Meal area cell size, confirmation, and retention (11); notifications (12); "I ate something else" (13).
- Avatar and journal content (16). The menu-mapping evaluation set and pass mark (remainder of 17; the rest is answered by D047, D053 and D059).
- Legacy screens and retiring the visit and place-state write endpoints (15).
- What "active user" means for the North Star (14).
- Whether choosing takeout/delivery changes which offerings are eligible (remainder of 31; D060).
