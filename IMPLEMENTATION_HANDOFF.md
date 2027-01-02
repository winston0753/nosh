# Nosh Implementation Handoff

- **Last updated:** 2027-01-02
- **Direction:** dish-first pivot (D032–D043, with later additions D044–D055, D057–D064, D067, D068 and D072). **The server has the dish catalog (Milestone 1), provider menu items and dish offerings (the first two pieces of Milestone 2), dish onboarding and suggestions (Milestones 3 and 4), and after-meal answers (part of Milestone 5). The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25, but no build uses the dish routes: the app can, behind a setting that is off by default (D074).** The other exception is the owner-only personal mode (D051, D052, D055), which runs a dish loop on the phone only.

This file tells the next person (or Claude session) what exists, what has been agreed but not built, and what is only history. It keeps those three apart on purpose:

- **Part A — What is implemented today:** the code on `main`. What a user sees is restaurant-shaped.
- **Part B — Accepted but not implemented:** the new milestone plan for the dish-first product.
- **Part C — Historical:** the old milestone plan. Kept for reference; superseded.

## Mission

Build the phase-one Nosh MVP around one idea (D032): **Nosh recommends one specific dish at one specific restaurant branch, proactively, on the user's meal schedule.** A "branch" is one physical location of a restaurant. "Proactively" means Nosh sends the suggestion at meal time; the user does not have to ask.

The first target is **one complete loop**, end to end, for a private tester (D009):

> dish onboarding → dish-and-restaurant recommendation → scheduled delivery → actual-dish confirmation → immediate discovery reward → updated profile and minimal avatar/journal

The North Star (the one number that says whether Nosh is working) is **confirmed personally-new dishes tried per active user** (D033). "Tried" and "enjoyed" are recorded separately; enjoyment rate is a guardrail, not part of the count.

## Read these first

Treat these root documents as authoritative:

1. `PRODUCT.md` — requirements, edge cases, and non-goals
2. `DECISIONS.md` — accepted choices, rejected alternatives, and the **Open questions** list at the end
3. `ARCHITECTURE.md` — stack, data model, APIs, and system boundaries
4. `RECOMMENDATIONS.md` — filtering, ranking, feedback, and evaluation
5. `notes.md` — dated implementation log, newest first

If anything here disagrees with `DECISIONS.md`, `DECISIONS.md` wins. Material under `docs/` is historical research and never overrides the root documents.

## Where things stand (2026-12-24)

**Confirm this against Git before acting on it.** Run `git status`, `git log --oneline -5`, and `gh pr list`. This text is a snapshot and goes stale.

### Where the last session left off

- **Two privacy changes are built on the server** (2027-01-02, D079), not deployed: restaurant suggestions are ranked from a coarse grid cell and store no distance, and everyone's data is deleted 90 days after the pilot's end date. No end date is set, so nothing is scheduled. D079's choices await the owner.
- **The app keeps an after-lunch answer until the server has it** (2027-01-02, D078), in its server source only, which is off by default (D074). This is the phone part of D048. D078's choices await the owner. It has not run on an iPhone. Of Milestone 5, rewards and the change of the older services are still not built.
- **Picks near the user are built on the server** (2026-12-25, D072): areas, options for the phone to choose from, the choice, and moving to another area. The position never leaves the phone; the chosen restaurant hints at where the user is. D072's choices await the owner. Next: load place facts with `exact_point` and `chain`, publish real dishes, and connect the app.
- **After-meal answers are built on the server** (2026-12-24, D068): what was eaten, enjoyment, corrections, the journal, what they teach the suggestions, and the two-people pause. This is part of Milestone 5: rewards and the change of the older services to one commit per request are not built; the app's part came with D074 and D078. D068's choices await the owner.
- **Milestones 3 and 4 are built on the server** (2026-12-24, D067): onboarding, the dollar price limit, and dish suggestions for a pilot area. D067's choices await the owner. Next: load the pilot restaurants' facts and try it on real data, then the app screens.
- **Milestone 1 is on `main`** (PR #22). **Milestone 2 is started:** its first two pieces are on `main`: the `menu_items` table with a loader and a purge (PR #25), and the offering tables with mapping, review and publishing (PR #27). The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25.
- For what each pull request changed, see `git log`, the merged pull request list on GitHub, and `notes.md`.
- **Apple and TestFlight.** The Apple Developer Program was approved on 2026-12-13, and the app exists in App Store Connect. The first personal-mode build was uploaded to TestFlight on 2026-12-16 with `npx eas-cli build -p ios --profile personal --auto-submit`, run from `apps/mobile`. This is the owner's personal build only; the product's tester build is still Milestone 6.
- **Catalog.** The full catalog (5,495 dishes, rules v1.1, 2 December 2026) was generated outside the repository; D053 names it catalog 1.0. The repository holds a 500-dish sample, the rules, the run report and the answer-key corrections in `catalog/`. The full catalog must stay outside the repository. Catalog 1.1 (21 December 2026) has 10,000 dishes and also stays outside the repository; it passes the automatic checks but not D053's pass mark, and the owner accepted it with that known gap (`catalog/README.md`). No fact in either has been reviewed.
- **Source experiment.** A first vendor trial (MealMe) ran on 2026-12-13, outside the repository, on the 40 restaurants. It found about 18 of 40 (45%): San Mateo 5 of 10, North Beach (San Francisco) 8 of 10, San Jose 5 of 10, SoHo (New York) 1 of 10. The results are in the git-ignored `data/pilot/` folder. No source is selected, and MealMe's rights to store its content are not resolved. **Planning assumption (owner, 2026-12-21):** plan as if MealMe permits our intended use of its data. MealMe has not confirmed this, and no licence has been granted.
- **New decisions on 2026-12-18:** D053 (the catalog's evaluation set, pass mark and version numbers) and D054 (how a menu line that names only a generic dish is mapped).
- **New decision on 2026-12-21:** D055 (no repeated picks), for the personal build only.
- **Decided on 2026-12-22:** D057 (the choices behind the offering code; a merge now sends a moved offering back to review), D058 (the source experiment's pass marks and new sample), D059 (the agent catalog-review workflow), D060 (which delivery app comes first) and D061 (privacy work before outside testers). Only D057 and D061 have code. The owner also lets pilot testers see MealMe-based dishes before MealMe confirms in writing; the owner turns that on with `OFFERING_PUBLISHABLE_SOURCES`, which stays empty by default.
- **Decided by the agent on the owner's delegation (2026-12-23), open to the owner's revision:** D061's choices stay as built, and the loader for restaurants' cuisines is deferred (D057, row 8). D061's fifth choice, the exact distances, was settled in D079 (2027-01-02).
- **Decided by the owner on 2026-12-23:** D063 (what onboarding asks) and D064 (the pilot's starting rules for ranking). D067 has the code's choices.
- **Pilot data set (local only).** A crawl of restaurants' own sites exists on the owner's machine under `data/pilot/`. It is gitignored and **not in the repository**. The skills that gather it are committed in `.claude/skills/` (`gather-neighborhood` for one area, `gather-all` for every area still to do). Summary: 14 areas, 500 restaurants with menus, about 50,600 menu lines. About 120 restaurants need manual capture, and 9 areas are below their target of 40 restaurants; the owner has deferred both.
- All of the pilot data is **generated, unreviewed** crawl data. It is relevant to Milestone 2 (the San Mateo hand-verified index, and the "crawling restaurants' own sites" arm of the source experiment), but it is **not** the hand-verified index and nothing has been published from it.
- The owner has set aside D045 (text messages as a second channel). It stays proposed; do not build on it.
- The repository has no branch protection. The owner reviews and merges PRs on GitHub.
- Test counts are not written here. Run the checks in `README.md` to see the current state.

---

## Part A — What is implemented today

The code on `main` is a working **local** prototype of the **old, restaurant-shaped** product. It was checkpointed as "Milestone 0.1 — Working Local Foundation". It runs on a developer's machine. The server product is **not** ready for outside testers, and nothing a user sees models dishes: the server can suggest dishes (Milestones 3 and 4), and downtown San Mateo dishes are published on the live server, but the app does not ask for them. The owner's personal build (below) is a separate, phone-only dish loop and is on TestFlight for the owner only.

### Old milestones, as they stand

| Old milestone | Status |
|---|---|
| 1 — Repository and backend foundation | Complete |
| 2 — Deterministic suggestion API | Complete |
| 3 — Expo vertical slice | Partially complete: the local slice works; tester-readiness work was never done (D048 now places it in new Milestones 5 and 6) |
| 4 — Notifications and private-cohort readiness | Not started, beyond two tables (`device_tokens`, `notification_deliveries`) |

### What the code does (verified against source on 2026-11-10)

**Stack.** FastAPI modular monolith in `services/api/` (D004); PostgreSQL with PostGIS, no pgvector (D013); Expo SDK 58 app in `apps/mobile/` (D019); Supabase email one-time-code sign-in, with a local-development mode when Supabase is not configured.

**The app's loop is about places, not dishes.** Sessions opened with a pilot `area` suggest dishes instead (`ARCHITECTURE.md` §6 and §11); the app does not open any. In the restaurant loop, proposals, the candidate queue, the API responses (`place_id`, `place_name`, `cuisine_name`, `address`), the mobile card, and visits all refer to a restaurant.

**Data.** 13 restaurant-era tables: `profiles`, `places`, `place_sources`, `cuisines`, `place_cuisines`, `user_place_states`, `suggestion_sessions`, `proposals`, `proposal_responses`, `visits`, `device_tokens`, `notification_deliveries`, `meal_schedules`. Migrations `0001`–`0005`; `0009` removed a fourteenth, `saved_anchors` (D061). Migration `0006` adds five catalog tables (Milestone 1), `0007` adds `menu_items` and `0008` adds `dish_offerings`, `offering_evidence` and `menu_questions` (Milestone 2). `0010` adds onboarding answers, pilot restaurant facts and dish proposals (Milestones 3 and 4), and `0011` adds `dish_experiences` and `dish_experience_events` (Milestone 5). `0014` removes stored distances and `0015` adds `pilot_retention` (D079); see `ARCHITECTURE.md` §7.1.

**Supply.** Restaurant suggestions read only the `fixture` place source: 20 fictional San Francisco places, whose names and addresses are stored and returned. Since 2026-12-22 (PR #25) `jobs/load_menus` can also register `mealme` branches with their menus; they are `unpublished` and never suggested. Since PR #27 `jobs/map_menus` maps those menus to catalog dishes and `jobs/review_offerings` handles review and publishing; only dish suggestions read the result. No Google provider exists.

**Ranking.** `dish_v2` ranks dishes (`RECOMMENDATIONS.md` section 3). `policy_v0` ranks restaurants. It hard-excludes any place marked `visited` or `not_interested`, inactive places, places already proposed in the session, and places with no cuisine. The search radius is fixed at 1,600 m. The old 1 to 4 price ceiling is stored but not used anywhere; dishes use `price_limit_cents`.

**Sessions.** One session per user and meal window. Go (and Not today) closes the session and empties its candidate queue. Asking again for the same meal window returns the existing session, whatever location it carries; a dish session may first replace a dish that can no longer be eaten. Opening a session empties the queues of the user's other sessions.

**Visits.** A visit linked to a proposal needs a prior Go on that exact proposal. A dish proposal is refused; it is confirmed as a meal (D068). A manual visit with no proposal is accepted. A rating is required. Editing a visit overwrites the rating or date and keeps no history.

**Meals.** After a Go on a dish, `/v1/meals` records what was eaten and whether it was enjoyed. Corrections are appended. No app screen uses it (D068).

**How saving works.** Every service function that writes saves (commits) inside the service, not once at the end of the request. D038 moves the save to the end of the request, so a confirmation and its rewards are always saved together.

**Mobile app.** It anchors every session at a hard-coded San Francisco Mission point, and on Go opens Apple Maps with a name-and-address search. In the confirmation screen, "No, I didn't go" and "Remind me later" send nothing to the server.

**Notifications.** Two tables only. No worker, no device routes. `expo-notifications` is used only by personal mode, for its local reminder.

**Personal mode (D051, added 2026-12-11).** An owner-only build (`EXPO_PUBLIC_NOSH_MODE=personal`) runs a dish-first loop entirely on the phone from bundled, git-ignored San Mateo data, with no sign-in or server. It uses `expo-notifications` for a local weekday reminder. D052 (2026-12-16) made the Today screen a one-screen lunch ticket and made the reminder name the pick. D055 (2026-12-21) offers each dish once per lunch and halves the score of a dish shown in the past seven days. It has 135 dish pictures (25 of them added on 2026-12-24) and the real app icon, and was first uploaded to TestFlight on 2026-12-16. It does not implement any milestone below; the server-backed pilot plan is unchanged.

**The server source for that app (D074, added 2026-12-25).** With `EXPO_PUBLIC_NOSH_SOURCE=server` as well, the same screens use an account: `apps/mobile/src/server/` has the client, the hooks, the sign-in and the move from the phone's data. It is off by default, needs the API of D063 to D068 and D072, and has only been checked in a browser against a local API. Since 2027-01-02 it keeps an after-lunch answer on the phone until the server has it (D078); that part has only run in tests and once in a browser, against a stand-in server. Next: set the EAS environment variables, make a build with the `server` profile, and try it on an iPhone.

**Deletion.** `DELETE /v1/me/product-data` removes the user's product data but not their Supabase sign-in identity. `DELETE /v1/me/account` removes both, and needs `SUPABASE_SERVICE_ROLE_KEY` on the server (D061). Once `PILOT_END_DATE` is set, the server deletes everyone's data and sign-in 90 days after it (D079); it is not set.

**Progress.** The progress screen still computes the old restaurant metric (D002), not the dish North Star (D033).

The full route and table detail lives in `ARCHITECTURE.md`. Do not recreate any of this; extend it.

---

## Part B — Accepted but not implemented

The milestone order and the first target are recorded in D032; the decisions each milestone implements are D032–D055, D057–D064, D067, D068 and D072 (except D049, D051, D052 and D055, which are about the mobile versions and the personal build). Not yet agreed: the budget (D043 is open) and text messages as a channel (D045, proposed and set aside). The one-home-country rule from D039 is now accepted (D046). **Only Milestone 1, the first two pieces of Milestone 2, Milestones 3 and 4, and part of Milestone 5 exist in the server product's code** (D050 is built only in personal mode). Each milestone is a reviewable change or small series of changes. No implementation starts until the owner asks.

Where a milestone touches something still undecided, it names the open question by its number in the `DECISIONS.md` Open questions list. Do not build on an assumed answer.

### New milestones

The milestones are an ordered queue. Work goes in this order; Milestone 2 is under way.

| # | Milestone | Status |
|---|---|---|
| 1 | Catalog schema, identity rules, seed, evaluation set | Built and merged (PR #22, 2026-12-21) |
| 2 | Branch and offering tables with the San Mateo hand-verified index; source experiment in parallel | Started: the `menu_items` table, loader and purge (PR #25) and the offering tables, mapping, review and publishing (PR #27) are merged; the San Mateo index and the source experiment are not built |
| 3 | Dish onboarding and profile | Server built (2026-12-24, D067); app screens behind a setting that is off by default (D074) |
| 4 | Dish ranking with an additive proposals migration | Server built (2026-12-24, D067); app screens behind a setting that is off by default (D074), and not yet tried on real data through the API |
| 5 | Single-commit refactor, dish experience, rewards | Started: after-meal answers are built on the server (2026-12-24, D068). The app asks for them behind a setting that is off by default (D074), and keeps an answer until it is sent (D078). Rewards and the refactor are not built |
| 6 | Notification worker and meal area | Not started |
| 7 | Minimal journal and avatar | Not started |

Also queued, now that Milestone 1 lays down the catalog: **build the agent catalog-review workflow** (D047), now designed in D059. Its first step is a review sheet made from questions that already exist, with no agent run. Until it exists the owner reviews catalog discrepancies by hand.

#### 1 — Catalog schema, identity rules, seed, evaluation set

**What it is.** The shared dish catalog: Nosh's own list of dishes. Each entry is a **dish** with a permanent ID. There is no separate variant level (D046): a version that eats differently is its own dish, named with a qualifier ("Thai fried rice", "Yangzhou fried rice") or by its own name ("nasi goreng"). An **alias** is just another name for a dish.

**Implements:** D040 as amended by D046, D041, D047 (interim review), D053, and the "shared catalog" data class in D034.

**Status: built and merged (PR #22, 2026-12-21).** Migration `0006`, `app/catalog/`, `jobs/load_catalog/`, `jobs/evaluate_catalog/`. Commands are in `README.md`; the tables are in `ARCHITECTURE.md` §7.1.

What it does not do, and what is left:

- No API route, ranking or app screen uses the catalog yet. Only `menu_items` and the offering tables refer to it.
- No fact has been reviewed. There is no review tool: marks can be set only in the database.
- The allowed values match the original `vocab_v1.json`, which is kept outside the repository (`catalog/README.md`).
- Catalog 1.0 writes two countries in two ways ("DR Congo" / "Democratic Republic of the Congo"; "Ivory Coast" / "Côte d'Ivoire"). Catalog 1.1 settles on "DR Congo" and "Côte d'Ivoire" (`catalog/README.md`). This matters before Milestone 5 builds rewards, or one country could unlock two.
- The owner confirmed D053's two pass-mark readings on 2026-12-22: the 95% is one pooled score, and the 90% marks apply to each field in each batch, as built.

**Done looks like:**

- Catalog tables for dishes and aliases. No variant table. Only dishes have IDs.
- Each dish has exactly one home country: where the dish, as named, was created (for a fusion dish, where the fusion was created). A dish may carry several cuisine tags, which never unlock anything (D046).
- A dish may carry an optional link to one base dish (miso carbonara → carbonara), used only for ranking similarity, never for novelty or rewards (D046).
- IDs are permanent. A merge leaves a redirect from the old ID. A split never moves a user's past experiences.
- Every catalog fact is marked generated, reviewed, or source-backed, and the catalog is versioned.
- A first seed of the catalog is loaded. (Done in a disposable test database; see `notes.md`, 2026-12-21. The long-term target is about 10,000 dishes, built as an intentional workstream with the founder hands-on.)
- An evaluation set exists for offline LLM catalog generation. Its contents, pass mark and version numbering are decided by D053: the existing answer key updated to rules v1.1, a two-level pass mark per batch, and "edition.release" numbers (the 2 December catalog is 1.0). The menu-mapping evaluation set is still open (question 17).
- Generated facts stay marked generated until the owner reviews them by hand (D047). Contested-origin home countries are settled by the owner in that review (D046).

#### 2 — Branch and offering tables with the San Mateo hand-verified index; source experiment in parallel

**What it is.** Where dishes meet restaurants. An **offering** is "this dish is on the menu at this branch". Nosh publishes offerings only after an offline process: sources → adapters → branch match → source-backed menu items → mapping to the catalog → review → published offering. In plain terms: an *adapter* is a small piece of code that reads one source's format; *branch match* means working out which physical restaurant a menu belongs to; *source-backed* means the item can be traced to the source it came from.

**Implements:** D034, D042, and the kept D022 rule (Google content other than place IDs is not stored).

**Status: started. Two pieces are merged.** Commands are in `README.md`; the tables are in `ARCHITECTURE.md` §7.1.

- **Menu items (PR #25):** migration `0007` (`menu_items`), `app/menus/` and `jobs/load_menus/` (loader and purge). It stores a MealMe pull's menus with unreviewed catalog matches.
- **Offerings (PR #27):** migration `0008` (`dish_offerings`, `offering_evidence`, `menu_questions`), `app/offerings/`, `jobs/map_menus/`, `jobs/review_offerings/` and `jobs/evaluate_menu_mapping/`. It maps menu lines by D054, takes the owner's review from CSV sheets and publishes what is approved. A purge also removes offerings built only from that source.

The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25. By default no source may be published; that server allows `mealme`. The choices behind this code are in D057. Not built: filling restaurants' cuisines from the gathered lists (deferred on 2026-12-23; D057, row 8, says why), the San Mateo index, the source comparison, adapters for other sources, and removal of expired rows. MealMe has not confirmed storage rights, and no source is selected.

**Done looks like:**

- A branch registry (the existing `places` and `place_sources` tables, reused) plus menu-item and offering tables (built), keeping the three data classes apart: shared catalog, provider content, personal data. An offering counts as derived from provider content and is deleted when its only source is purged (D057).
- Every piece of provider content carries its source and retrieval date, and an expiry if the source sets one (D076), and all content from one source can be purged on its own.
- A hand-verified index of published offerings for downtown San Mateo.
- In parallel, the source-comparison experiment: 40 newly drawn restaurants run through each vendor trial and through crawling restaurants' own sites. The 20 in downtown San Mateo decide the result, by the marks in D058; the 20 elsewhere are for information. The sample is fixed in writing before anyone looks those restaurants up. A first vendor trial (MealMe, 2026-12-13, outside the repository) has already run: it found about 18 of the 40 restaurants. D058 sets that result aside.
- Datafiniti, MealMe, and RelevantData are candidates only. No source is selected, and no vendor's prices or coverage are assumed. No vendor has confirmed any rights; for MealMe, see the planning assumption in D042.
- A menu line that names only a generic dish ("fried rice") is mapped by D054's rule: the item's own name and description first; then the restaurant's cuisine, only if exactly one qualified dish fits (marked inferred); otherwise the owner decides once for that restaurant. Nothing is guessed (D040).
- The local pilot crawl under `data/pilot/` (see "Where the last session left off") is input for this milestone, not its output: it is generated and unreviewed.

#### 3 — Dish onboarding and profile

**What it is.** How a new user tells Nosh about their eating, so the first suggestion is sensible, and the personal profile that results.

**Implements:** D032, D033 and D063; the profile follows D038 (taste evidence comes from dish experiences).

**Done looks like:**

- A dish-based onboarding flow in the app, saved as personal data and covered by deletion.
- A profile the ranking can read, with "tried" and "enjoyed" kept separate.
- Explicit constraints the user states are stored and never overridden by the policy. D063 lists the seven choices and the wording. There is no allergy setting.
- The user pins about three dishes they love; these seed the first suggestions and count as already tried (D063).
- The price limit is asked in dollars (D064): `meal_schedules.price_limit_cents`. The old `price_ceiling` stays, accepted and unused.

#### 4 — Dish ranking with an additive proposals migration

**What it is.** The recommendation policy picks one offering (a dish at a branch) for the meal window. "Additive" means the change adds new columns or tables to proposals; existing restaurant proposals stay readable.

**Implements:** D032, D034, D036, D037, D041, D064 (and D006 as amended).

**Done looks like:**

- A deterministic, versioned dish policy that reads only published offerings and makes no LLM call.
- Live place status and opening hours can make an offering ineligible right now; they never establish that a dish is served. For the pilot these are hours from restaurants' own sites, with no live check (D064); `jobs/load_place_facts` loads them.
- A visited restaurant no longer excludes its dishes; "Been here" becomes a familiarity signal only (D036).
- Proposals can reference an offering, added without changing or backfilling existing rows.
- The system can mark an unanswered proposal as superseded, with a reason, recorded separately from user responses (D037).
- It follows D064: the starting mix, quality checks, price limit, response meanings, repetition, what happens when nothing is eligible, and the proposal columns. `jobs/load_place_facts` also loads the owner's yes or no per restaurant, whether its point is exact, and whether it is a chain (D072). The pause after two people did not enjoy a dish is built too (D068).
- Open: the weights behind those rules, set and versioned with the policy, and the lasting familiar/new balance (question 6).

#### 5 — Single-commit refactor, dish experience, rewards

**What it is.** First, change the backend so each request saves exactly once. Then build the **dish experience**: the record that a user actually ate a dish. Then the discovery reward the user sees straight away.

**Implements:** D038, D033, D036, D037, D039.

**Status: started (2026-12-24, D068).** Migration `0011` and `app/meals/` have the dish experience on the server: first answer, enjoyment, appended corrections, novelty, first pick, the journal, and deletion. Not built: rewards and the discovery moment (question 16, and whether a pinned dish makes its country tried, D063), the refactor of the older services, and the notice about an accepted dish. In the app, the questions, the journal and the stored and retried confirmation are built behind a setting that is off by default (D074, D078); corrections have no screen.

**Done looks like:**

- Application services no longer commit on their own; each request commits once.
- Confirming a meal is one operation: it writes the dish experience, checks whether the dish is new to the user while holding a per-user lock, and inserts any rewards so that a retry cannot create a second one.
- The user can say they ate something else. How they pick the actual dish, and what happens if it is not in the catalog, has a choice for now that awaits the owner (question 13, D068).
- The record shows whether the dish eaten was the first one suggested for that meal, so confirmed first-pick meals can be counted (D044). The counting rule is open (question 28).
- Tried and enjoyed are recorded separately. Changing "enjoyed" never changes a reward. Changing which dish was eaten re-evaluates both dishes. Retracting an experience invalidates its reward. Corrections are appended, not overwritten.
- Go is final for the window; if an accepted offering goes stale, the user sees a notice (D037).
- An immediate discovery moment after confirmation. A newly named version of a familiar dish (miso carbonara after carbonara) is its own dish and counts as personally new (D046). Appended corrections go in a separate event table (D064).
- An after-meal confirmation that has not reached the server is saved on the phone and retried with the same idempotency key until the server accepts it (D048). There is no general offline write queue: other writes fail visibly and the user can retry. A test shows a retried confirmation creates no second experience or reward. *(Built for the server source, D078, with tests on both sides; there are no rewards yet.)*
- Legacy restaurant visits and place states stay as frozen, read-only history: no dish backfill, no retrospective rewards (D036). What the app shows for them is open (question 15).
- The map and handoff for Go are open (question 5); the code currently opens Apple Maps.

#### 6 — Notification worker and meal area

**What it is.** Scheduled delivery. A **meal area** is roughly where the user will be for a meal, confirmed by the user and stored as a coarse cell (an area), never as a point.

**Implements:** D035 (superseding D023, amending D017 and D020) and D044, with D010 unchanged.

**Done looks like:**

- The user confirms a meal area per meal; it is stored as a coarse cell and covered by deletion.
- When the app opens, foreground location revalidates the area. No background location, geofencing, or continuous tracking.
- The pick for a meal is prepared ahead, so it is already there if the user opens Nosh before the notification (D044). How far ahead, and how long it stays valid, is open (question 27).
- For the pilot the nudge goes out about 15 minutes before the scheduled eating time. This is a hypothesis to test, so the timing must be easy to change (D044). What "scheduled eating time" means is open (question 26).
- A notification worker in the same backend codebase sends deduplicated, schedule-aware notifications. It names a dish only when a meal area exists; otherwise it sends a generic nudge.
- The first EAS/TestFlight build, with the bundle identifier `com.winstontang.nosh` (D029), and the Fly.io deployment (D030). Push needs a real build and the worker needs a running server (D048).
- Before any outside tester (D061): deletion that includes the sign-in identity, no exact Home or Work points stored on the server, and a privacy policy link in the app. The code is built (2026-12-23). Still needed: `SUPABASE_SERVICE_ROLE_KEY` on the server, a published policy with `EXPO_PUBLIC_PRIVACY_POLICY_URL` set in the build, and one deletion against a real sign-in project. The exact distances are settled in D079, awaiting the owner. When the pilot ends: set `PILOT_END_DATE`, and follow "End the pilot" in `README.md`. Before a release wider than the private pilot: revisit writes that arrive after a deletion (D061, choice 4).
- Real app icons, made by the owner, are in place before that first TestFlight build (D048). Done: the real icon landed in PR #16 (2026-12-14). The owner's personal build has been on TestFlight since 2026-12-16; it does not count as this milestone's build.
- Open: cell size, how the area is confirmed or changed, and how long it is kept (question 11); send time, what a dish-naming notification may show, and whether it has actions (question 12).

#### 7 — Minimal journal and avatar

**What it is.** The visible record of exploration. The **journal** lists dishes discovered. The **avatar** is a character that gains cosmetics.

**Implements:** D039 (and D038 for reward validity).

**Done looks like:**

- A dish new to the user, including a newly named version of a familiar dish, gets a journal entry and a discovery moment (D039, D046).
- A cosmetic unlocks only when the user tries a dish whose home country is new to them. Cuisine tags never unlock anything (D046).
- The avatar is always computed from currently valid rewards, so a retraction removes its cosmetic.
- What the avatar, its cosmetics, and a journal entry are is open (question 16).

### Definition of MVP done

The MVP is done when a private tester can complete the first loop on their own phone, and the rules below hold.

1. Sign in.
2. Set a meal schedule (weekday lunch by default) and confirm a meal area.
3. Complete dish onboarding.
4. Receive, on schedule, one suggestion: a specific dish at a specific branch, drawn from published offerings.
5. Respond Go, Another, or Not today. Go is final for that meal window.
6. Get to the restaurant through a maps handoff (which map is open, question 5).
7. Confirm the dish they actually ate, including saying they ate something else.
8. Record separately whether they tried it and whether they enjoyed it.
9. See an immediate discovery reward when the dish is new to them.
10. See their updated profile, a journal entry, and the minimal avatar.
11. Correct or retract a confirmation later, with rewards and the avatar following the facts.
12. View progress on confirmed personally-new dishes tried. (The pilot's main measure, confirmed first-pick meals, is calculated by the owner from recorded events; it is not a user-facing screen, D044.)
13. Change notification settings, delete their product data, or delete their account.

Throughout, the tester never receives an offering that is unpublished, ineligible by live status, or in breach of a constraint they stated. Details that are still open questions in `DECISIONS.md` are not part of this definition until decided.

---

## Part C — Historical (superseded)

Kept so readers understand the code. **Do not build from this part.**

### Old mission (superseded by D032)

"One timely, nearby, unvisited restaurant", with Go / Another / Not today, a maps handoff, and later visit confirmation. The North Star was confirmed positively rated new restaurants (D002, superseded by D033).

### Old milestone plan (summary)

1. **Repository and backend foundation** — done.
2. **Deterministic suggestion API** (`policy_v0`, fixture restaurants, sessions, visits, progress) — done.
3. **Expo vertical slice** — partly done; see the remaining steps below.
4. **Notifications and private-cohort readiness**, which was to generate restaurant suggestions before notifying — superseded by D023 and then by D035. Only two tables exist.

### Old Milestone 3 steps

1. Expo SDK 53 → 58 (D019) — done 2026-10-21.
2. Supabase email sign-in — done 2026-10-21.
3. Meal schedule, price ceiling, Home/Work spots, Been here already (D020, D025, D026) — done 2026-10-25.
4. Google Places provider plus a fixture provider, and `policy_v1` with a price-ceiling filter — **superseded before implementation**: Google Places end to end (D021) and the store-only-IDs supply model (D022) by D034; `policy_v1` (D024) by D032. The step's prerequisite, how a visit gets a cuisine label, was answered by D031, itself superseded before implementation by D032/D034 (cuisine now comes from the catalog, D040).
5. Current-location flow, Home/Work setup, Google map, Google Maps handoff — **superseded**: the location basis is the meal area (D035); the map and handoff choice is open (question 5).
6. Persist session/proposal IDs and queue idempotent writes — **not done; replaced by D048**: no general queue; Milestone 5 stores and retries an unsent after-meal confirmation (built for the server source, D078).
7. EAS development/TestFlight build, real bundle identifier, real icons — **not done; placed by D048** in Milestone 6, with the Fly.io deployment. Bundle identifier `com.winstontang.nosh` is applied in `app.json` (D029, via D051); the real icon is done (PR #16), and the owner's personal build is on TestFlight (2026-12-16).

Location-free notifications (D023) are superseded by D035. The ~$50/month budget (D028) is superseded by D043, which leaves the figure open.

---

## Non-negotiable constraints

These match `DECISIONS.md`. They apply to all new work.

- **The unit is a dish at a branch** (D032). Every suggestion, confirmation, and reward is about a specific dish at a specific branch.
- **North Star** (D033): confirmed personally-new dishes tried per active user. Tried and enjoyed are separate signals; enjoyment rate is a guardrail.
- **LLMs offline only** (D041, amending D006). LLMs may help build the catalog and map menus, each with its own evaluation set. Meal-time ranking is deterministic and makes no LLM call.
- **Published offering index** (D034). Meal-time ranking reads only published offerings. Live place status and hours can make an offering ineligible; they never establish that a dish is served.
- **Three data classes, kept apart** (D034): shared catalog, provider content (tagged with source and retrieval date, and an expiry if the source sets one (D076); purgeable by source), and personal data.
- **Google content other than place IDs is not stored** (D034, keeping one D022 rule).
- **Meal area is a coarse cell, never a point** (D035). Foreground location only; no background location, geofencing, or continuous tracking (D010, D017).
- **Go is intent, not a visit, and is final for the meal window** (D037). The system may supersede only unanswered proposals, recorded separately from user responses. An accepted proposal is never replaced silently.
- **Legacy restaurant data is frozen, read-only history** (D036): no dish backfill, no retrospective rewards.
- **One commit per request** (D038). Confirmation and its rewards are saved together; corrections are appended.
- **Stack limits:** FastAPI modular monolith (D004); PostgreSQL with PostGIS, no pgvector (D013); no microservices, graph database, vector service, or event platform (D041). Expo React Native with strict TypeScript; Expo SDK 58 (D019) — no version change without a recorded decision.
- **Future extension points only:** Nosh Meals and social features. No tables, services, or infrastructure for them now.
- **Out of scope:** ordering inside Nosh (a link handoff to a delivery app after Go is allowed, D050), background location, calendar access, RAG, agents, and public-launch work.
- **Mobile writes are idempotent** (a retried request has the same effect as one request).
- **Never log** precise coordinates, access tokens, or email addresses.
- **Never invent** provider licensing rights, prices, or coverage (D042, D043), or restaurant attributes no source provides.
- **Update the canonical documents** in the same change whenever implementation changes a documented contract or decision.

## Next

**No implementation starts until the owner asks.** Milestone 1 is merged. Milestone 2 is under way: offerings can be mapped, reviewed and published, but the San Mateo index, the source experiment, adapters for other sources and the removal of expired rows are still to build.

Settled on 2026-11-17: one home country per dish and no variant level (questions 1, 22, and the first part of 24; D046); who reviews generated facts (the reviewer part of question 17; D047); and where the earlier tester-readiness work goes (question 19; D048).

Settled on 2026-12-18: Milestone 1's evaluation set, pass mark and catalog version numbering (the catalog-generation part of question 17; D053); and how generic menu lines are mapped (the rest of question 1; D054).

Settled on 2026-12-22: the two readings of D053's pass mark. The 95% for judgement fields is one pooled score, and the 90% marks apply to each must-be-right fact in each batch, as the scorer is built. Also D057 to D061, which answer questions 18 and 25, the thresholds in question 3, the workflow in question 17, the Home/Work part of question 11, and most of question 31.

Settled on 2026-12-23: questions 10 and 20 (D063), and 7, 8, 9, 21, 23, the rest of 24, and 4 for the pilot (D064). Question 6 has a starting setting and stays open.

Still to settle, before or during the milestone that needs it:

- **The rest of question 17:** the evaluation set and pass mark for menu mapping (Milestone 2; a scorer exists, and a draft is being prepared for the owner's sign-off). Until a mark exists, every offering is reviewed (D057, row 4).
- **D079:** the owner's word on its seven choices, such as the size of the grid and the 7 days' notice.

Deferred on 2026-12-23: the loader for restaurants' cuisines (D057, row 8). If it is ever built, it first needs the table from the gathered lists' country labels to the catalog's cuisine tags, the list's exact format, and the fixes that row names.

The other open questions (map and handoff, policy weights, a live hours check after the pilot, meal area, notifications, "I ate something else", active user, legacy screens, avatar and journal, budget, text messages, which source is used and its rights, whether delivery changes eligibility, and questions 26–30) can be settled when the milestone that needs them comes up. Each milestone above names the ones it touches.

---

## Practical reference

### Outside accounts and keys (as recorded on 2026-10-26, Apple, Expo and icon rows updated 2026-12-18)

Other rows not re-checked since 2026-10-26. Never print key values.

| Item | Status |
|---|---|
| Supabase project (reference kept in local configuration) | Free plan. Email sign-in works end to end on a real iPhone. Custom SMTP uses an interim personal sender. The Magic Link and Confirm signup templates send `{{ .Token }}` codes. Upgrade to Pro and move to a domain sender before outside testers |
| Google Cloud | Places API (New) and Maps SDK for iOS are enabled. Keys are restricted by API and by bundle ID. A budget alert and daily quotas are set; the spend cap cannot cover Maps, so the quotas are the hard stop. **These keys were set up for the superseded D021 plan. Whether they are used at all under the pivot (for example for place IDs or live status) is an open question (questions 4 and 5)** |
| Expo | Expo account set up; the app is linked to its EAS project (PR #20, 2026-12-17) |
| Apple Developer Program | Approved 2026-12-13. The app exists in App Store Connect; the personal build was uploaded to TestFlight on 2026-12-16 |
| Fly.io | Deployed 2026-12-24 as `nosh-api-winston` (D030; README, "Deploy the API"). No users; no app build uses it yet |
| Domain, privacy policy | Postponed until before outside testers; an in-app link to the policy is required by then (D061). The link is built and appears once `EXPO_PUBLIC_PRIVACY_POLICY_URL` is set |
| App icon | Done: the real icon landed in PR #16 (2026-12-14) |

### Git-ignored local configuration

Never commit these files or print their values.

- `apps/mobile/.env.local` holds:
  - `EXPO_PUBLIC_API_URL` — the development machine's LAN address, such as `http://<lan-ip>:8000`, so the phone can reach the API; update it if the network changes, and use `localhost` on a simulator;
  - the Supabase URL and publishable key;
  - `EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY` (set up for the superseded D021 plan; unused by the code).
- `services/api/.env` holds `AUTH_LOCAL_DEV=false`, `SUPABASE_URL`, `GOOGLE_PLACES_API_KEY` (also for the superseded D021 plan; unused by the code), and the database URL.

### Running the app locally

- Docker runs both databases: `db` (port 5432, development data, only ever upgraded) and `db_test` (port 5433, disposable, for destructive migration tests).
- The API runs from `services/api` with `uv run fastapi dev app/main.py --host 0.0.0.0`.
- Expo runs from `apps/mobile` with `npx expo start -c`.
- The owner tests in Expo Go on a physical iPhone.
- Run `alembic current` to see which migration the development database is at.
- Full setup and verification commands are in `README.md`.

### Working conventions

- Write explanations in plain language, in short sentences.
- Commit, push, and open PRs only when asked.
- `.agents/`, `skills-lock.json`, `research_notes/`, `reports/` and `data/pilot/` are local working material, gitignored on 2026-11-17. Keep them on disk; do not commit or delete them.
- When something is unclear, ask, or propose an entry in `DECISIONS.md`. Do not decide silently.

### Engineering expectations

- Inspect Git state before changing anything, and preserve existing work.
- Prefer explicit domain types and small modules over framework abstractions.
- Keep route handlers thin; put workflows in application services and scoring in pure functions.
- One commit per request, with transactions around state transitions (D038). This is the target from Milestone 5 onward; today's services commit internally.
- Make mobile-originated writes idempotent.
- Store timestamps in UTC and schedules with IANA time zones.
- Add tests with each behaviour, especially negative, retry, ownership, and duplicate-event paths.
- Migrations apply to an empty database and have a tested rollback; destructive migration tests run only against `db_test`.
- CI runs without application secrets.
- Do not rewrite or discard the existing cuisine-policy simulator without a documented decision.
- A change is ready for review only when the checks in `README.md` pass (tests, ruff, mypy, `alembic check`, mobile TypeScript, ESLint, Jest, `npx expo install --check`, `npx expo-doctor`) and `git diff --check` is clean. Run them; do not trust counts written in documents.

When an ambiguity conflicts with the canonical documents, stop and raise it as a proposed entry in `DECISIONS.md` rather than choosing a new product direction.
