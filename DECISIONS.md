# Nosh Decision Log

- **Status:** Active
- **Last updated:** 2027-01-02

This file records product and architecture decisions that affect multiple parts of the system. Each entry includes the selected option, rejected alternatives, consequences, and conditions for reconsideration.

**Direction change (2026-11-10): the dish-first pivot.** Nosh now recommends one specific dish at a specific restaurant branch, instead of one nearby unvisited restaurant. Decisions D032–D043 record the pivot, and D044 and the entries after it add to it. **The server has** the dish catalog (D040, D046 and D053), provider menu items and dish offerings (part of D034, and D054), dish onboarding and suggestions (D063, D064, D067 and D072) and after-meal answers (D068). **No build uses these yet** (the app can, behind a setting that is off by default: D074), although downtown San Mateo dishes are published on the live server (2026-12-25): users still get what the older entries describe (restaurant suggestions from fixture places, `policy_v0`). The other exception is the owner-only personal mode (D051, D052, D055, D065), which runs a dish loop on the phone only. Older entries are never deleted; their status lines say what replaced them.

How to read a status line:

- **Implemented** — the code does this today.
- **Accepted (not implemented)** — agreed, but no code exists yet.
- **Proposed, awaiting confirmation** — not yet agreed; do not build on it.
- **Accepted** (with nothing after it) — an older standing choice that still holds; the surrounding text says whether it has been carried out.
- **Partially implemented** — some of it is in the code; the status line says which part.
- **Accepted (not started)** — agreed work that is not code, such as an experiment, and has not begun.
- **Open** — the entry records that a figure or choice is not yet agreed.
- **Resolved** — a deferred choice that a later entry has since made.
- **Superseded** — replaced by a later entry; kept as history.
- **Amended** — still stands, with the change the named entry describes.

**"Decided by the agent on the owner's delegation"** means that the owner told the agent to use its best judgement and the agent chose. The owner did not make that choice, and can revisit it at any time.

In entries dated before 2026-11-10, "the North Star" means the earlier restaurant measure (D002), now superseded by D033.

Questions that are not yet decided are listed under "Open questions" at the end of this file.

Detailed historical ADRs may remain under `docs/decisions/`; this file is the canonical index and current decision state.

## D001 — Name the product Nosh

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Name the product and repository `Nosh`.

### Alternatives considered

- **Forage:** strong discovery metaphor but does not directly evoke eating or consumption.
- **Tuck, Crumb, Morsel, Savor, Bite:** useful candidates with different tone and positioning tradeoffs.
- **Toast-like spelling variants:** rejected because they would be derivative and potentially confusing with the established Toast brand.

### Consequences

The repository, package metadata, and documents use Nosh. The name still requires trademark, domain, App Store, and handle checks before public launch.

## D002 — Optimize confirmed positive new visits

- **Status:** Superseded by D033 (2026-11-10) — the North Star is now confirmed personally-new dishes. The code's progress screen still computes this restaurant metric
- **Date:** 2026-10-12

### Decision

Use confirmed positively rated new restaurants per monthly active user as the North Star.

### Alternatives rejected

- **Distinct restaurants tried:** rewards bad experiences.
- **Been-to percentage:** unstable for small categories and confounded with taste.
- **Go taps or Maps opens:** measures intent rather than real visits.

### Consequences

Phase one requires visit confirmation and a quality signal. Suggestions and handoffs alone do not count as successful outcomes.

## D003 — Build an Expo iOS-first client

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Use Expo React Native with TypeScript for the phase-one mobile client and distribute through TestFlight.

### Alternatives rejected

- **Native SwiftUI:** stronger access to the newest iOS features but adds a second unfamiliar application language and slower cross-platform iteration.
- **Responsive web app:** insufficient proof of the notification-centered mobile experience.

### Consequences

The design must stay within Expo-supported notification and deep-link behavior unless a specific native capability justifies a config plugin or native module.

## D004 — Use a FastAPI modular monolith

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Build one FastAPI service with internal modules for contexts, places, suggestions, recommendations, visits, notifications, and users.

### Alternatives rejected

- **Microservices:** unjustified operational cost and distributed failure modes at private-cohort scale.
- **Backend logic only in Supabase functions:** weakens the Python recommendation and evaluation workflow.
- **Node-only backend:** possible, but it would split the existing Python simulation from the production policy.

### Consequences

Module boundaries must remain explicit, but deployment stays simple. A component becomes a separate service only after measured scaling or reliability pressure.

## D005 — Use Supabase PostgreSQL with PostGIS

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Use Supabase for hosted PostgreSQL and passwordless authentication. Enable PostGIS for radius queries. pgvector is deferred and absent in phase one (superseded by D013); vector retrieval is out of scope.

### Alternatives rejected

- **SQLite as the shared database:** insufficient for geospatial queries and concurrent hosted use.
- **Separate geospatial and vector databases:** unnecessary complexity.
- **Direct client access for all product writes:** makes recommendation state transitions and authorization harder to centralize.

### Consequences

The mobile app authenticates with Supabase using only the project URL and the client-safe publishable key, but the FastAPI service owns product writes and recommendation workflows. FastAPI verifies access tokens against the project's JWKS (asymmetric signing keys) and needs no shared JWT secret; the HS256 `SUPABASE_JWT_SECRET` path remains only for projects still on the legacy secret.

## D006 — Keep the recommendation core deterministic

- **Status:** Accepted; amended by D041 (2026-11-10) — LLMs are allowed offline (catalog generation, menu mapping); meal-time ranking stays deterministic with no LLM call
- **Date:** 2026-10-12

### Decision

Use deterministic code and a versioned learning policy for candidate filtering and ranking. Do not require an LLM during meal-time recommendation generation.

### Alternatives rejected

- **LLM-generated decisions:** adds latency, cost, nondeterminism, and difficult evaluation to a structured ranking problem.
- **Lowest been-to percentage:** underperforms random selection in the repository's simulator.

### Consequences

Future LLM components are limited to language-shaped tasks and receive their own evaluation suites.

## D007 — Use directions-only handoff in phase one

- **Status:** Superseded by D021 (2026-10-20) — the Maps-only principle stands, but the handoff target is Google Maps. D021 was itself superseded by D034 (2026-11-10) before it was implemented; the code still opens Apple Maps, and which map the dish card uses is an open question
- **Date:** 2026-10-12

### Decision

The Go action opens Apple Maps. Phase one does not place orders, make reservations, or guarantee a delivery destination.

### Alternatives rejected

- **Delivery-app integration:** consumer ordering APIs and reliable cross-provider place matching are not established.
- **Restaurant-site ordering:** inconsistent availability and still requires entity verification.

### Consequences

The product validates restaurant discovery and visit behavior without depending on ordering partnerships.

## D008 — Start with curated place data

- **Status:** Superseded by D021 and D027 (2026-10-20), which were in turn superseded by D034 (2026-11-10). The 20 fixture places are still what the code reads today
- **Date:** 2026-10-12

### Decision

Use a small, reviewed fixture for initial neighborhoods before building a broad ingestion pipeline.

### Alternatives rejected

- **Nationwide ingestion first:** delays the user loop and adds licensing, taxonomy, and entity-resolution work before validation.
- **Live Google Places for all product surfaces:** introduces cost and caching constraints too early.

### Consequences

The first cohort is geographically constrained. The schema still records provider IDs and source timestamps so repeatable ingestion can replace fixtures later.

## D009 — Build for the founder and a private cohort

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Design phase one for the founder plus a few invited testers using private TestFlight distribution.

### Alternatives rejected

- **Single-user-only schema:** creates avoidable migration work and unsafe ownership assumptions.
- **Public launch:** increases support, privacy, data coverage, and App Review scope before retention evidence exists.

### Consequences

Authentication and user isolation are required, while growth, monetization, and public onboarding optimization are deferred.

## D010 — Avoid sensitive ambient permissions in phase one

- **Status:** Accepted — the rules against background location and calendar access stand. The "dining contexts" part was replaced by the meal schedule (D020), and the location basis is amended by D035 (2026-11-10, not implemented)
- **Date:** 2026-10-12

### Decision

Use user-configured dining contexts. Do not request background location or calendar access.

### Alternatives rejected

- **Automatic visit detection:** creates battery, privacy, permission, and App Review costs before the product has earned trust.
- **Calendar-aware timing:** useful later, but not required to test the core loop.

### Consequences

The app may occasionally suggest at a bad moment. Not today is recorded as timing feedback, and timing automation can be reconsidered after real usage.

## D011 — Interpret Another conservatively

- **Status:** Accepted for `policy_v0` (the restaurant policy the code runs today). What Another means for a dish suggestion is an open question
- **Date:** 2026-10-12

### Decision

Treat Another as weak negative evidence for the proposed restaurant, not as a strong cuisine rejection. Treat Not today only as timing feedback.

### Alternatives rejected

- **Full cuisine rejection:** a place-first card does not reveal whether the user rejected the cuisine, restaurant, distance, or mood.
- **No event logging:** loses an important interaction needed for later analysis.

### Consequences

The production policy will initially learn more slowly than the toy simulator. Real response data should determine whether the interface needs separate Another place and Different cuisine actions.

## D012 — Defer the API hosting vendor

- **Status:** Resolved by D030 (2026-10-26)
- **Date:** 2026-10-12

### Decision

Package the FastAPI application as a standard container and select the shared hosting vendor when the first deployable vertical slice exists.

### Alternatives considered

- Render, Fly.io, Railway, and a managed FastAPI offering may all be evaluated.

### Consequences

No vendor-specific runtime service may become a core application dependency during the initial build.

## D013 — Defer pgvector to a future phase

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Remove `CREATE EXTENSION vector` from the phase-one migration and local initialization. The `postgis/postgis` Docker image does not include pgvector, and the feature (embedding-based craving retrieval) has no defined evaluation set in phase one.

### Alternatives rejected

- **Install pgvector in the Docker image now:** requires building a custom image or using a different base image, adding operational complexity for a feature with no current use.
- **Add a combined postgis+pgvector image:** `pgvector/pgvector:pg16` does not include PostGIS; a custom Dockerfile is needed. Defer until an embedding feature has a concrete plan.

### Consequences

The extension can be added in a single migration when the first embedding feature is scoped. The `ARCHITECTURE.md` note "pgvector installed but not used" is revised to "pgvector deferred." The schema is otherwise unchanged.

## D014 — Revoke Supabase Data API access from product tables

- **Status:** Accepted
- **Date:** 2026-10-12

### Decision

Keep product tables in the `public` schema but revoke all privileges from the `anon` and `authenticated` Supabase roles.  Set default privileges so future tables are not auto-granted.  FastAPI connects with the postgres superuser or a dedicated service-role credential and retains full access.  PostgREST (the Supabase Data API) is blocked from reading or writing any product table directly.

### Alternatives rejected

- **Private schema:** Requires renaming the schema in all SQLAlchemy models and Alembic migrations.  Effective but significantly more disruptive than a one-migration REVOKE.
- **Row-Level Security only:** RLS adds policy complexity and is described in ARCHITECTURE.md as defense in depth, not the primary access control layer.
- **No action:** Any PostgREST client with the `anon` key could read all product tables without authentication.

### Consequences

Migration 0002 implements the REVOKE.  The DO blocks guard against the Supabase roles not existing in a plain local PostgreSQL instance.  Downgrade restores the default Supabase grants explicitly.

## D015 — Manual visits may omit a proposal

- **Status:** Implemented. Restaurant visits become read-only history under D036 (2026-11-10, not implemented); the dish experience (D038) replaces them going forward
- **Date:** 2026-10-12

### Decision

The `POST /v1/visits` endpoint accepts `proposal_id=null` for visits the user logs independently of a Nosh suggestion.  When `proposal_id` is provided, the service validates that the proposal exists, belongs to the user, and its session is in state `accepted`.

### Alternatives rejected

- **Require a proposal for every visit:** Prevents the user from logging visits to restaurants they found through other channels.  Reduces utility and creates a false impression that Nosh is the only discovery path.
- **Allow any session state:** Would let users confirm visits that were never accepted via Go, undermining the Go-is-intent principle.

### Consequences

Manual visits count toward visit history and can affect the North Star metric, but they do not influence cuisine preference state (no Beta update) because there is no proposal to link them to a cuisine selection event.  The progress metric already correctly handles this by checking only the confirmed-positive count.

## D016 — Strict dining-context schedules; no overnight windows

- **Status:** Implemented — since D020 (migration 0005) these rules apply to the meal schedule; dining contexts no longer exist
- **Date:** 2026-10-16

### Decision

Validate every dining-context schedule on create and update: strict 24-hour `HH:MM` bounds, an IANA time zone that loads, a non-empty list of unique active days 0–6 (0 = Monday), and a window whose end is strictly after its start on the same local day. Overnight windows remain unsupported. Suggestion-session keys (`YYYY-MM-DD#meal_type`) must name a real date on an active day with the context's meal type, and the context's stored schedule must itself be valid. Failures return `422 validation_error` with the offending `field`.

### Alternatives rejected

- **Accept overnight windows:** a late-night window spans two local dates, which makes the meal-window key, active-day check, and DST handling ambiguous. No phase-one meal type needs it.
- **Validate only in the mobile client:** other clients, the future scheduler, and pre-validation rows would bypass it.
- **Separate error codes per rule:** one stable `validation_error` code plus `field` and a message is enough for the client; specific rules stay visible in the message and tests.

### Consequences

Late-night dining contexts cannot be configured until a decision defines how an overnight window maps to a meal-window date. Contexts written before this validation existed cannot open sessions until they are corrected. Whether session keys must also fall within a bounded distance of "today" is undecided (see notes.md 2026-10-16).

## D017 — Foreground location at use time, saved anchor as fallback

- **Status:** Accepted; amended by D020 (2026-10-20) — the fallback anchors are optional Home/Work spots, not dining-context points. The API contract (a transient `location` on session creation) is implemented (2026-10-25); the app does not yet request the device location. Amended again by D035 (2026-11-10, not implemented): the location basis for a suggestion becomes a user-confirmed coarse meal area, and foreground location is used to revalidate it when the app opens
- **Date:** 2026-10-16

### Decision

When the user opens a suggestion, the app should by default use the device's current location, obtained in the foreground with when-in-use permission at that moment. Each dining context keeps a saved anchor point (its map point) that is used whenever permission is denied, location is unavailable or stale, or the user prefers the anchor. Background location, geofencing, and continuous tracking remain prohibited (PRODUCT.md §12, D010).

### Alternatives rejected

- **Saved anchor only:** misses the common case of eating somewhere other than the saved point, but remains the fallback.
- **Background or significant-change location:** violates D010 and the phase-one privacy principle.

### Consequences

The use-time coordinate is transient request input: it must never be logged, must not be stored with more precision or longer than the recommendation record requires, and must not replace the context's anchor without an explicit user action. The API contract for passing a use-time location is not yet designed; until it is, suggestions use the anchor.

## D018 — Onboarding classifications have their own endpoint

- **Status:** Accepted; amended by D025 (2026-10-20) — the provenance rule stands, recorded from the suggestion card. The context-scoped onboarding endpoint below was removed with dining contexts (migration 0005, 2026-10-25); Been here already now records `source = been_here`. Amended by D036 (2026-11-10, not implemented): place states are frozen history and "Been here" becomes a familiarity signal only
- **Date:** 2026-10-16

### Decision

Onboarding classifications use `PUT /v1/contexts/{context_id}/onboarding-places/{place_id}/state`, which records `source = onboarding` and — for Been — sets `user_place_states.was_visited_before_nosh = TRUE` permanently. The place must be an active place within the context's radius (the set onboarding presents), otherwise `422 place_not_in_context`. `PUT /v1/places/{place_id}/state` is the manual settings edit: it records `source = manual` and never sets the flag. Neither a later Nosh confirmation nor a reclassification clears it.

### Alternatives rejected

- **A client-supplied `source` field on the manual endpoint:** any caller could claim onboarding provenance for any place, with no link to the places onboarding showed.
- **Infer provenance from timing (e.g. before the first session):** onboarding can be skipped and resumed, so timing is unreliable.

### Consequences

A restaurant marked Been during onboarding never counts toward the North Star, even when later visited through Nosh. A mistaken Been tap therefore cannot be undone by reclassifying; correcting it would need an audited administrative change. The onboarding history prior is built only from flagged places (RECOMMENDATIONS.md §5.1).

## D019 — Upgrade Expo SDK 53 to the latest SDK (58)

- **Status:** Implemented (2026-10-21)
- **Date:** 2026-10-20; corrected 2026-10-21

### Decision

Upgrade the mobile app from Expo SDK 53 (React Native 0.79, Expo Router 5) to the latest Expo SDK, one SDK at a time, before adding the Supabase, location, and map dependencies Milestone 3 needs. This was first recorded as SDK 57 on the mistaken belief that it was the latest release; SDK 58 shipped on 2026-09-29, so the target is SDK 58 (React Native 0.88, Expo Router 58, React 19.3).

### Alternatives rejected

- **Stay on SDK 53 with an Xcode 26 EAS image:** since 2026-04-28 App Store Connect accepts only builds made with Xcode 26 and the iOS 26 SDK; Expo warns SDK 53 and older may not build with it and recommends SDK 54 or later.
- **Upgrade only to SDK 54:** the minimum compliant version, but already four releases behind and certain to need another upgrade during phase one.
- **Stop at SDK 57:** compliant and still patched, but one release behind with no offsetting benefit once the upgrade was underway.

### Consequences

New dependencies are installed once against the final SDK. Expo Router, React Native, and related packages move to the versions SDK 58 pins; SDK 58 requires Node `^22.13.0` or `^24.3.0`, and CI runs Node 22. `react-dom` is pinned to the React version so npm cannot resolve Expo's optional `react-dom` peer to an incompatible release, and `react-test-renderer` is an explicit, exact dev dependency because `jest-expo` 58 no longer installs it. The npm audit baseline in README was re-measured.

## D020 — Current location first; a meal schedule replaces dining contexts

- **Status:** Implemented (2026-10-25, migration 0005) — server, schedule survey, and Home/Work API; the app does not request the device location and anchors at a placeholder point. Amended by D035 (2026-11-10, not implemented): the meal schedule and the one-session-per-meal-window key stay; the location basis becomes a user-confirmed coarse meal area per meal. Amended by D061 (implemented 2026-12-23, migration 0009): the saved Home and Work spots, their API and their stored points are removed
- **Date:** 2026-10-20

### Decision

A suggestion is anchored at the device's foreground location when the user opens the app at meal time, wherever they are. Dining contexts are replaced by one per-user meal schedule set from an onboarding survey: weekday lunch is the default, and dinner is opt-in. Users may save optional Home and Work anchors, used only when location permission is denied or a fix is unavailable. Suggestion sessions are keyed by `(user_id, meal_window_key)`. The D016 schedule rules (strict `HH:MM`, IANA zone, unique days 0–6, no overnight windows) apply to the meal schedule.

### Alternatives rejected

- **Saved dining contexts as the primary unit (original F2):** users are not always at the office or home at lunch; fixed anchors miss the common case.
- **Background or significant-change location:** violates D010.

### Consequences

A pre-curated neighborhood catalog cannot serve "anywhere," so candidates come from a live provider (D021). Overlapping contexts disappear. The `dining_contexts` table, its endpoints, and the context screens are replaced in a migration with a tested downgrade.

## D021 — Google Places end to end for phase one

- **Status:** Superseded before implementation by D034 (2026-11-10). No Google provider was ever built. The terms research it cites remains valid evidence
- **Date:** 2026-10-20
- **Evidence:** `docs/research/2026-10-20-place-data-and-map-terms.md`

### Decision

Each suggestion session makes one Google Places API (New) Nearby Search request with an explicit Enterprise field mask (rating, review count, opening hours, price level, primary type) around the session's anchor. Those fields drive filtering and ranking. The card shows Google place details on a Google map with Google attribution, and Go opens the place in Google Maps. Apple Maps is not used in the meal-time path.

### Alternatives rejected

- **Rank with Google, display and hand off with Apple:** prohibited — Google Service Specific Terms §14.2 forbids using Places content "in conjunction with a non-Google map"; ToS §3.2.3(e) forbids displaying or using Places content on one.
- **Apple MapKit / Apple Maps Server API only:** free and Apple-native, but no rating, review count, hours, or price, so the quality floor and open-now filter are impossible.
- **Foursquare for ranking, Apple for display:** about $6/month, but Foursquare Master Terms §7.5.7 forbids co-mingling its ranking signals with Nosh's own.
- **Yelp:** $229/month minimum.
- **Overture curated catalog:** no ratings or hours, and cannot cover arbitrary locations.

### Consequences

D007's Apple Maps handoff is superseded; the phase-one rule "Maps-only handoff, no ordering" remains. The mobile app needs a Google Maps SDK key restricted to the bundle ID; the API needs a server key. Whether re-ranking counts as "modifying search results" (ToS §3.2.3(g)) is ambiguous and must be clarified with Google before any public launch. Tests and CI use a fixture provider and need no Google key.

## D022 — Persist only provider IDs and Nosh-owned data

- **Status:** Superseded as the supply model by D034 (2026-11-10). One rule is kept: Google content other than place IDs is not stored. What was implemented (2026-10-25) remains in the code: sessions rank candidates once and store the queue; `places` still holds fixture names and addresses
- **Date:** 2026-10-20

### Decision

The database stores the Google `place_id` (storable indefinitely) and Nosh-owned data only: user place states, responses, visits, ratings, chain-list matches computed from Nosh's own list, proposal ranks, and score components computed from Nosh-owned inputs. Names, addresses, ratings, review counts, hours, types, and anything derived from them are fetched live and not persisted. A session stores its ranked list of `place_id`s at creation; Another advances through that list without re-querying the provider. On the device, only session and proposal identifiers and queued writes are cached; card content requires the network.

### Alternatives rejected

- **Store a full candidate snapshot (current `candidate_snapshot`):** caches Google content contrary to ToS §3.2.3(a)–(b).
- **Store Google-derived scores or cuisine buckets:** no derived-data exception exists; a stored score approximates the rating.

### Consequences

PRODUCT principle 6 narrows to "reconstructable from stored IDs, ranks, Nosh-owned components, and policy version." Recommendation replay cannot reproduce provider inputs that have since changed. Because a queue of place IDs with distances can reveal where the user was, a session's queue is emptied when it closes and when the user opens a session for a newer meal window. The offline edge case "cache the current card" narrows to IDs and queued writes. History screens resolve names live. Cuisine learning needs a per-visit cuisine label that is Nosh- or user-owned; how it is captured is an open question to settle before `policy_v1` is implemented.

## D023 — Notifications are location-free nudges

- **Status:** Superseded before implementation by D035 (2026-11-10) — a notification may name a dish when a meal area exists; the location-free nudge remains only as the fallback when none exists
- **Date:** 2026-10-20

### Decision

A meal-time notification carries no restaurant. Tapping it opens the app, which obtains a foreground location and creates the suggestion session then. In-notification Go / Another / Not today actions are not offered in phase one.

### Alternatives rejected

- **Generate the suggestion before notifying (original F7):** requires knowing where the user is without background location, which D010 forbids.
- **Location-push or Live Activity techniques:** need Always permission or rely on undocumented behavior.

### Consequences

The scheduler only sends deduplicated, schedule-aware reminders and confirmation prompts; it does not pre-generate suggestions. A WidgetKit widget (which may receive location under "While Using the App or Widgets") is a possible later addition, not phase one.

## D024 — `policy_v1` ranking

- **Status:** Superseded before implementation by D032 (2026-11-10). `policy_v1` was never built; the dish policy is described in RECOMMENDATIONS.md
- **Date:** 2026-10-20

### Decision

Replace `policy_v0` with `policy_v1`, a pure, versioned policy:

- **Hard filters:** open through the meal window; not visited and not Not interested; not already proposed in the session; within walking range; at or under the user's price ceiling (D026).
- **Quality floor:** a review-count-adjusted (Bayesian) rating; places below the floor are excluded unless nothing clears it.
- **Weighted components:** walking time; quality above the floor; a hidden-gem boost for places above the floor with few reviews; price fit; learned cuisine preference (Thompson sampling, as in `policy_v0`); a national-chain penalty from a Nosh-maintained, versioned list of national chains (local chains are not penalized). The penalty is large enough that a listed chain wins only when no other candidate clears the floor.
- **Determinism:** candidates are sorted by provider ID before sampling and tie-breaking.
- Star rating is never maximized. The `highly_rated` reason code is removed.

### Alternatives rejected

- **Maximize rating:** surfaces famous places and works against discovering lesser-known restaurants.
- **Exclude chains outright:** removes the fallback when nothing else is open nearby.
- **Use the provider's chain field:** Google has none; Foursquare's does not distinguish national from local chains.

### Consequences

Weights and the chain list are versioned with the policy. RECOMMENDATIONS.md documents the components once implemented.

## D025 — "Been here already" on the card replaces bulk onboarding classification

- **Status:** Implemented (2026-10-25) — a `been_here` proposal response. Amended by D036 (2026-11-10, not implemented): "Been here" keeps its meaning but becomes a familiarity signal only; a visited restaurant no longer excludes its dishes
- **Date:** 2026-10-20

### Decision

The suggestion card gets a secondary "Been here already" action alongside the three primary actions. It marks the place visited before Nosh (D018 provenance: never counts toward the North Star), excludes it, and shows the next proposal. It is recorded as its own idempotent event, not as Another.

### Alternatives rejected

- **Bulk onboarding classification of nearby places:** requires a fixed neighborhood, which D020 removes, and is the most tedious onboarding step.

### Consequences

The context-scoped onboarding endpoints are replaced. Another becomes a cleaner signal because "already been" is separated from it.

## D026 — Lunch budget is a per-meal price ceiling

- **Status:** Partially implemented (2026-10-25) — the survey collects a 1–4 ceiling per meal and the API stores it; nothing enforces it. `policy_v1` (D024), which was to enforce it, is superseded. The ceiling remains an explicit user constraint; how it applies to dish offerings was open until D064. Amended by D064 (2026-12-23, not implemented): the ceiling becomes a dollar limit on the dish's menu price
- **Date:** 2026-10-20

### Decision

The onboarding survey asks for a typical per-meal ceiling. It is a hard filter and a price-fit component in `policy_v1`. Phase one does not track spending.

### Alternatives rejected

- **Monthly spend tracking:** requires entering an amount at every confirmation, adding friction to the step most likely to be skipped, and adds a finance feature to the MVP.

## D027 — Retire the curated-catalog plan

- **Status:** Superseded as the supply model by D034 (2026-11-10) — Nosh again stores its own index, now of dish offerings rather than restaurants. The Overture-seeded restaurant catalog this entry retired is still not being built
- **Date:** 2026-10-20

### Decision

Do not build the Overture-seeded curated catalog proposed in the 2026-10-19 research report. The 20 fictional SF fixtures remain only as data for the test place provider.

### Consequences

`jobs/ingest_places` loses its product role and is kept only to load fixtures until the provider abstraction replaces it.

## D028 — Phase-one operating budget

- **Status:** Superseded by D043 (2026-11-10) — the new figure is open
- **Date:** 2026-10-20

### Decision

Target about $50/month: Supabase Pro (~$25; the free tier pauses idle projects), Apple Developer Program (~$8 amortized), a small API host (~$5–7), and Google Maps Platform within its free monthly caps. At about 330 sessions/month, one Nearby Search Enterprise call per session fits inside the 1,000 free calls, and live card and history details fit inside the 5,000 free Place Details Pro calls.

### Consequences

Google Cloud quotas and billing alerts must be set so usage cannot exceed the free caps unnoticed. A larger cohort requires revisiting this decision.

## D029 — Bundle identifier `com.winstontang.nosh`

- **Status:** Accepted; applied to `app.json` by D051 (2026-12-11) and used by the personal TestFlight build (2026-12-16). The product's tester build is still Milestone 6 (D048)
- **Date:** 2026-10-26

### Decision

The iOS bundle identifier is `com.winstontang.nosh`, using the developer's name as the namespace because no domain is owned. It replaces the placeholder `com.nosh.app`.

### Consequences

The identifier is permanent once the App Store Connect app record exists. The Google Maps SDK for iOS key is already restricted to it.

## D030 — Host the API on Fly.io with Supabase Postgres

- **Status:** Implemented (deployed 2026-12-24, ahead of Milestone 6, where D048 had placed it; no app build uses it yet)
- **Date:** 2026-10-26

### Decision

Run the FastAPI container on a small Fly.io machine (about $2–5/month). The production database is the Supabase project's Postgres with the PostGIS extension enabled, so there is no second database bill. Connect through Supabase's direct or session connection, not the transaction pooler, which breaks asyncpg prepared statements. Run `alembic upgrade head` as a release step.

### Alternatives rejected

- **Render ($7/month starter):** simpler dashboard, slightly higher cost, no other advantage.
- **Railway with its own Postgres:** a second database bill and extra PostGIS setup.

### Consequences

D012's container-first rule stands: no Fly-specific service becomes a core dependency. The Google server key can be IP-restricted once the Fly machine has a static egress address.

## D031 — Cuisine labels from place types, confirmed by the user

- **Status:** Superseded before implementation by D032/D034 (2026-11-10). Accepted on 2026-10-26 but never recorded in this file at the time and never implemented; recorded here on 2026-11-10 so the history is complete
- **Date:** 2026-10-26

### Decision

Settle the open question D022 left (how a visit gets a cuisine label without storing Google-derived data) in three parts: at meal time, look the cuisine up from Google place types using a fixed table; at visit confirmation, show an LLM's guess for the user to confirm or change; store only the label the user confirmed.

### Alternatives rejected

- **Store a cuisine derived from Google place types:** D022 forbids storing values derived from provider content.

### Consequences

None in the code: nothing was built. Under the dish-first pivot the cuisine comes from the dish catalog (D034, D040), so no per-visit cuisine guess is needed.

## D032 — The recommendation unit is a dish at a specific restaurant branch

- **Status:** Accepted (not implemented)
- **Date:** 2026-11-10
- **Supersedes:** the restaurant as the recommendation unit throughout; D024

### Decision

Nosh recommends one specific dish offered at one specific restaurant branch, proactively, on the user's meal schedule. Every part of the product that was built around "a restaurant" (suggestions, ranking, confirmation, the success metric, history) is redefined around "a dish at a branch".

The dish policy offers three kinds of suggestion: familiar, adjacent, and broader exploration. It widens toward other culinary regions when the user's recent experience is concentrated. It never overrides a constraint the user has stated explicitly. The balance between the three kinds, and every weight, is undecided (open question 6).

The pivot's scope is: onboarding and preferences; the dish catalog and its semantic layer; restaurant and menu acquisition; dish-to-restaurant matching; the recommendation policy; scheduled delivery; suggestion sessions and actions; actual-meal confirmation and corrections; exploration rewards, the avatar, and the journal; evaluation and operations.

### Alternatives rejected

- **One nearby unvisited restaurant (the original unit, PRODUCT.md 0.1):** superseded by this decision.
- **`policy_v1` restaurant ranking (D024):** it ranks restaurants; it was never implemented and is superseded.

### Consequences

Today's code is restaurant-shaped: proposals, the candidate queue, the API responses, the card, and visits all refer to a place. Moving to dishes is new work, done additively so existing data stays readable (D036): proposals gain a nullable reference to an offering, and the existing `places` and `place_sources` tables are reused as the registry of restaurant branches. The planned minimum set of new tables is `dish`, `dish_alias`, `dish_trait`, `menu_item`, `dish_offering`, `user_dish_preference`, `dish_experience`, and `reward` (ARCHITECTURE.md; column design is not done).

The agreed order of work is seven milestones, none started: (1) catalog schema, identity rules, seed, and evaluation set; (2) branch and offering tables with the San Mateo hand-verified index, with the source experiment in parallel; (3) dish onboarding and profile; (4) dish ranking with an additive proposals migration; (5) single-commit refactor, dish experience, and rewards; (6) notification worker and meal area; (7) minimal journal and avatar. The first target is one complete loop: dish onboarding → dish-and-restaurant recommendation → scheduled delivery → actual-dish confirmation → immediate discovery reward → updated profile and minimal avatar and journal. Details are in IMPLEMENTATION_HANDOFF.md. Nosh Meals and social features are possible later extensions only; no tables, services, or infrastructure are created for them now.

## D033 — North Star: confirmed personally-new dishes tried

- **Status:** Partially implemented on the server 2026-12-24 (D068): each meal says whether its dish was new, apart from whether it was enjoyed. The measure itself is not calculated. Amended by D044 (2026-11-12) — this stays as the separate discovery measure; for the San Mateo pilot the main behavioural measure is confirmed first-pick meals
- **Date:** 2026-11-10
- **Supersedes:** D002

### Decision

The North Star is confirmed personally-new dishes tried per active user. Enjoyment rate is a guardrail, not part of the count. "Tried" and "enjoyed" are two separate signals and are recorded separately.

### Alternatives rejected

- **Confirmed positively rated new restaurants per monthly active user (D002):** measures restaurants, not dishes, and folds enjoyment into the count.

### Consequences

A dish the user tried and did not enjoy still counts as tried; a falling enjoyment rate is the warning that exploration is producing poor meals. Changing whether a dish was enjoyed never changes whether it was new (D038). The existing progress endpoint still reports the D002 restaurant metric until the dish experience exists.

## D034 — Supply model: a published dish-offering index built offline

- **Status:** Accepted. Partly implemented (2026-12-22, migration 0007): provider menu items with source, retrieval time and expiry, a loader for a MealMe pull, and a purge by source; (migration 0008) mapping to the catalog, the owner's review and publishing, with the choices recorded in D057. The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25, and `dish_v1` ranks them (D067). Amended by D076 (2026-12-26): a menu has an expiry only if its source's terms set one. Amended by D064 (2026-12-23, not implemented): the pilot uses hours from restaurants' own sites, with no live check
- **Date:** 2026-11-10
- **Supersedes:** D021, D022, and D027 as the supply model

### Decision

Nosh stores its own published index of dish offerings, built offline in this order: sources → adapters → branch match → source-backed menu items → mapping to the dish catalog → review → published offering. Meal-time ranking reads only published offerings.

Live place status and opening hours are a separate eligibility input. They can make an offering ineligible right now; they never establish that a restaurant serves a dish.

Data falls into three classes, kept apart:

1. **Shared catalog** — owned by Nosh (dishes, aliases, and their facts; D040 as amended by D046).
2. **Provider content** — anything obtained from an outside source. Every item is tagged with its source and retrieval date, and an expiry if the source sets one (D076), and all content from one source can be purged on its own.
3. **Personal data** — what a user tells Nosh or does in it.

One rule from D022 is kept: Google content other than place IDs is not stored.

### Alternatives rejected

- **Live Google Places candidates at meal time (D021):** place data does not say which dishes a restaurant serves.
- **Store only provider IDs (D022) as the whole supply model:** a dish recommendation needs stored menu evidence.
- **No Nosh-held catalog (D027):** the dish unit requires one.

### Consequences

Menu acquisition and offline processing move into scope (they were non-goals). Which sources are used is not decided (D042). Whether a given source's content may be stored, processed, and displayed is a license question measured by the D042 experiment, not assumed. Menu evidence shows that a dish is offered; it does not show the dish is good.

## D035 — Location basis: a user-confirmed coarse meal area

- **Status:** Accepted (not implemented). Amended by D044 (2026-11-12) — the pick is prepared ahead so it is ready if the user opens the app before the notification
- **Date:** 2026-11-10
- **Supersedes:** D023. **Amends:** D017 and D020

### Decision

For each meal, the user confirms a coarse meal area: roughly where they will be for that meal. It is stored as a coarse cell, never as a point. When the app opens, it revalidates the area using foreground location. When no meal area exists, the notification is a generic nudge. A notification may name a dish only when a meal area exists.

### Alternatives rejected

- **Location-free nudges only (D023):** a named dish in the notification is the proactive suggestion the product is built around, and it needs a location basis before the app is opened.
- **Background location:** still prohibited (D010).

### Consequences

Suggestions can be prepared before the user opens the app without tracking them. The meal area is personal data and is covered by deletion. Background location, geofencing, and continuous tracking remain prohibited. The cell size, how the user confirms the area, and what happens to the saved Home/Work spots are open questions.

## D036 — Legacy restaurant data is frozen, read-only history

- **Status:** Accepted (not implemented)
- **Date:** 2026-11-10
- **Amends:** D018 and D025

### Decision

Restaurant visits and place states recorded before the pivot are frozen as read-only history. They are not converted into dish experiences (no dish backfill) and earn no rewards after the fact (no retrospective rewards). "Been here" keeps its original meaning (the user had been to that restaurant before Nosh) and becomes a familiarity signal only. A visited restaurant no longer excludes its dishes from being suggested.

### Alternatives rejected

- **Backfill dish experiences from restaurant visits:** a restaurant visit does not record which dish was eaten.
- **Keep excluding visited restaurants:** under the dish unit, a familiar restaurant can serve a dish that is new to the user.

### Consequences

The code today does the opposite: candidate building excludes every place marked visited. That changes when dish ranking is built. Existing rows and their provenance flag (D018) are kept unchanged.

## D037 — Sessions: Go is final; the system may replace only unanswered proposals

- **Status:** Partially implemented on the server 2026-12-24, for dish suggestions (D067) and for saying "I ate something else" (D068). Not built: the notice about an accepted dish, and any app screen
- **Date:** 2026-11-10

### Decision

- One suggestion session per user and meal window stays.
- Go is final for that window. There is no "change my pick".
- The system may supersede an unanswered proposal (for example, the location changed or the offering went stale). This is recorded separately from a user response.
- An accepted proposal is never replaced silently. If an accepted offering goes stale, the user sees a notice.
- If the user ate something else, they say so at confirmation.

### Alternatives rejected

- **A "change my pick" action after Go:** rejected; the correction happens at confirmation.
- **Recording a system replacement as a user response (such as Another):** it would be read as the user's feedback when the user did nothing.

### Consequences

Proposals need a way to be marked superseded by the system, with a reason, distinct from the user's responses. Built for dish proposals on 2026-12-24 (D067); restaurant proposals are never superseded.

## D038 — Confirmation is one transaction; rewards follow the facts

- **Status:** Partially implemented on the server 2026-12-24 (D068): dish experiences, novelty and appended corrections, with one commit per request. Not built: rewards, and the change of the older services to one commit per request. Amended by D063 (2026-12-23): a dish pinned in onboarding counts as already tried
- **Date:** 2026-11-10

### Decision

- Application services stop committing on their own. Each request commits once.
- Confirming a meal is one operation that writes the dish experience, checks whether the dish is new to the user while holding a per-user lock, and inserts any rewards idempotently (a retry cannot create a second reward).
- Taste evidence is derived from dish experiences, not stored separately as the source of truth.
- Corrections are appended as new events; earlier records are not overwritten.
- Changing whether the dish was enjoyed never changes a reward.
- Changing which dish was eaten re-evaluates both the old and the new dish.
- Retracting an experience invalidates its reward.

### Alternatives rejected

- **Services that commit internally (today's code):** a confirmation and its reward could be saved separately, so one could exist without the other.
- **Overwriting a rating in place (today's code):** loses the history of what changed.

### Consequences

A refactor of the existing services is required before the dish experience is built. Novelty and rewards can always be recomputed from the experience history.

## D039 — Rewards and avatar: a cosmetic only for a new country

- **Status:** Accepted (not implemented). The one-home-country rule, first proposed here, was accepted by D046 (2026-11-17). Amended by D046: there is no separate variant level, so "a new variant of a dish" is now a newly named dish
- **Date:** 2026-11-10

### Decision

- A cosmetic for the avatar unlocks only when the user tries a dish from a country that is new to them.
- A dish new to the user gets a journal entry and a discovery moment, but no cosmetic unless its home country is also new to the user. Under D046 a newly named version of a familiar dish (for example miso carbonara after carbonara) is its own dish, so this covers it.
- The avatar is always computed from the rewards that are currently valid, so a retraction removes the cosmetic.
- Each dish has exactly one home country for unlock purposes, plus optional secondary associations that never unlock anything. (Proposed on 2026-11-10; accepted by D046 on 2026-11-17, where the secondary associations are the dish's cuisine tags.)

### Alternatives rejected

- **A cosmetic for every new dish:** rejected; a new dish gets a journal entry and a discovery moment instead.
- **Storing the avatar's state directly:** it could drift from the rewards after a correction.

### Consequences

Rewards must be individually valid or invalid (D038). The catalog records one home country per dish (D046).

## D040 — Catalog identity: dish, variant, alias

- **Status:** Implemented (2026-12-21, migration 0006, Milestone 1) for the catalog itself; the offering parts are not. Amended by D046 (2026-11-17) — there is no separate variant level. A version that eats differently is its own dish with its own permanent ID, and may link to one base dish. ID permanence, merge redirects, aliases, fact marking, and versioning stand
- **Date:** 2026-11-10

### Decision

- The catalog has three levels: dish, variant, and alias. Only dishes and variants have IDs. Variants are one level deep (no variants of variants).
- A variant is something that eats differently: a regional style, a different main protein, or a different preparation. A difference in name only is an alias.
- IDs are permanent. Merging two entries leaves a redirect from the old ID. Splitting an entry never moves a user's past experiences.
- Every fact in the catalog is marked as generated, reviewed, or source-backed. The catalog is versioned.
- Anything specific to how one restaurant prepares a dish lives on the offering, not in the catalog.
- A menu item that names only the dish is recorded at dish level, not guessed into a variant.
- The target size is about 10,000 dishes, built as an intentional workstream with the founder hands-on.

### Alternatives rejected

- **Deeper variant trees:** rejected; one level keeps identity and novelty checks simple.
- **IDs for aliases:** rejected; a name is not a different thing to eat.

### Consequences

Novelty ("is this new to me?") and rewards rely on stable IDs, so the identity rules must be settled before experiences are recorded against them. Cuisine comes from the catalog (this is what makes D031 unnecessary).

## D041 — LLM boundary: offline only

- **Status:** Partially implemented — the evaluation set and scorer for catalog generation exist (2026-12-21, D053). Menu mapping is a deterministic job (2026-12-22, D054, D057) with a scorer; its evaluation set and pass mark are open. No LLM is called anywhere in the code
- **Date:** 2026-11-10
- **Amends:** D006

### Decision

LLMs may be used offline, for catalog generation and menu mapping, each with its own evaluation set. Meal-time ranking stays deterministic and makes no LLM call. D013 (no pgvector) stands. No microservices, graph database, vector service, or event platform.

### Alternatives rejected

- **No LLM use anywhere (the earlier reading of D006 and the PRODUCT.md 0.1 non-goals):** a catalog of about 10,000 dishes and menu mapping are language-shaped tasks.
- **An LLM call in the meal-time path:** still rejected, for D006's reasons.

### Consequences

LLM output enters the product only through stored, marked facts (generated, reviewed, or source-backed; D040) and reviewed offerings (D034).

## D042 — Pilot area and source-comparison experiment

- **Status:** Accepted (not started). No source is selected. A first vendor trial (MealMe) ran on 2026-12-13, outside the repository, on the 40 restaurants: about 18 of 40 were found (45%). The results are in the git-ignored `data/pilot/` folder; MealMe's storage rights are not resolved. **Planning assumption (owner, 2026-12-21):** plan as if MealMe permits our intended use of its data. MealMe has not confirmed this, and no licence has been granted. **Amended by D058 (2026-12-22):** the pass marks are set, the sample is 40 newly drawn restaurants with 20 in downtown San Mateo, and earlier results, this trial included, are set aside. The owner also lets pilot testers see MealMe-based dishes before a written yes (D057)
- **Date:** 2026-11-10

### Decision

Downtown San Mateo is the first hand-verified offering index. Neighborhoods in San Francisco, San Jose, and New York City are comparison samples only.

A source-comparison experiment runs about 40 restaurants (10 per area) through each vendor trial and through crawling the restaurants' own sites. It measures: correct branch, menu presence, item detail, freshness, mapping accuracy, review minutes, cost per usable offering, and license rights for storage, processing, and display. Pass/fail thresholds are set before any results are looked at.

Datafiniti, MealMe, and RelevantData are candidates, not selected.

### Alternatives rejected

- **Choosing a vendor before measuring:** nothing about any vendor's coverage, price, or license has been confirmed.

### Consequences

Until the experiment reports, the only supply is the hand-verified San Mateo index. No vendor's licensing rights, prices, or coverage are assumed anywhere in these documents, except MealMe's rights, for planning only (see the status line).

## D043 — Operating budget is open

- **Status:** Open — D028's figure is superseded and no new figure is agreed
- **Date:** 2026-11-10
- **Supersedes:** D028

### Decision

D028's target of about $50/month no longer holds. The new figure is open until the D042 experiment reports. For planning only: about $50–75/month while running on hand-verified data, and more if a paid feed is used.

Vendor pricing and menu coverage were **not** confirmed from vendor documentation. The planning range is not a quote.

### Consequences

No paid feed is committed to. The budget is decided after the experiment, as a new entry or an update to this one.

## D044 — Pilot promise, a ready pick, and what the pilot measures

- **Status:** Partially implemented on the server 2026-12-24 (D068): a confirmed meal says whether it was the first pick. Not built: the rest, and the measure itself (question 28). The parts listed under "Assumptions to test" are hypotheses, not agreed facts
- **Date:** 2026-11-12
- **Amends:** D033 and D035

### Decision

The San Mateo pilot is built around one promise:

> "When lunch crosses your mind, Nosh already has one specific dish at a nearby restaurant worth saying yes to."

Agreed:

- **The pick is ready early.** If someone opens Nosh before the notification arrives, the suggestion for that meal is already there.
- **Actions stay as they are.** Go, Another, Not today, and the existing after-meal confirmation. No recurring questions are added.
- **One pilot conversation.** After a participant has had a few Nosh lunches, the owner asks them once, in conversation and outside the app: "Think about the last Nosh dish you ate. How did you decide on it?"
- **Main behavioural measure: confirmed first-pick meals.** How often a user eats the first dish suggested for a meal, whether that dish is familiar or new to them, and whether they keep doing so in week two.
- **Taste match is kept apart from decision help.** If a participant says they had already chosen that dish before Nosh suggested it, it counts as a positive taste match. It is recorded separately from a decision Nosh helped make. The conversations are how the pilot learns when Nosh helped someone decide.
- **Discovery is measured separately.** Confirmed personally-new dishes tried per active user (D033) stays, as its own measure.
- **The familiar/new balance stays open** until the pilot shows what brings people back (open question 6).

Unchanged: the pilot area and scope (D042), and everything deferred (Nosh Meals, social features, ordering, a chat concierge).

### Assumptions to test

- **Nudge timing.** The pilot starts by sending the nudge about 15 minutes before the user's scheduled eating time. This timing is a hypothesis and is expected to change.
- **The first pick is the right thing to watch.** That eating the first suggestion, and still doing so in week two, shows the promise is being kept.
- **One conversation is enough** to tell a decision Nosh helped make from a dish the person had already chosen.
- **People want the pick before they are asked.** That a suggestion already waiting is more useful than one produced when the app opens.

### Alternatives rejected

- **A recurring in-app question about how the user decided:** adds friction to every meal and changes the behaviour being measured.
- **Counting only personally-new dishes as success:** would miss the case where Nosh correctly suggests something familiar the person is glad to eat.
- **Fixing the familiar/new balance now:** there is no evidence yet for what brings people back.

### Consequences

- The suggestion must exist before the notification is sent, so it is prepared ahead of the meal rather than only when the app opens. This relies on the meal area (D035). When no meal area exists, nothing can be prepared ahead; what happens then stays open (questions 11 and 12).
- The confirmation record must make it possible to tell whether the dish eaten was the first one suggested for that meal.
- "Had already chosen it" versus "Nosh helped me decide" comes from the pilot conversations, not from app data. The app does not ask.
- Until a later decision says otherwise, "the North Star" in these documents still means D033's discovery measure. During the pilot it is read alongside, and after, the main behavioural measure.
- Today's meal schedule stores a time window, not a single eating time. What "scheduled eating time" means is open (question 26).

## D045 — Text messages (SMS) as a second delivery channel

- **Status:** Proposed, awaiting confirmation; set aside by the owner on 2026-11-16 and not being pursued for now. Do not build on it
- **Date:** 2026-11-16
- **Relates to:** D035, D037, D038, D041, D043, D044

### Proposal

Nosh may deliver the meal-time message as a text message (SMS) as well as, or instead of, a push notification. SMS is a **delivery channel**, not a separate feature:

- **One worker decides what to send.** The planned notification worker (milestone 6) prepares the pick ahead of time (D044), applies the dish-naming rule (D035), and sends at most one message per user and meal window. The channel only decides how that message is delivered. The deduplication key includes the channel.
- **Push comes first.** Milestone 6 builds push as planned, but designs the worker and `notification_deliveries` with a channel field from the start, so SMS can be added without rework. The schema change is additive: a channel column, a per-user channel preference (push, SMS, or both), and later a table for inbound replies.
- **SMS starts one-way.** The text carries the pick and a link that opens the app; the user answers Go, Another, or Not today in the app. Example: "Lunch idea: the khao soi at ___ (8 min walk). Open: <link>".
- **Replies, if added later, are fixed keywords only** (for example 1 = Go, 2 = Another, 3 = Not today). They follow the app's rules: Go is final for the window (D037), each reply is one idempotent commit (D038), and no LLM reads them (D041). Free-text replies are out of scope; they would become the conversational concierge listed as a non-goal.
- **The phone number is personal data.** It is verified with a one-time code (Supabase phone sign-in can do this), stored with the user's personal data, never logged, and removed by `DELETE /v1/me/product-data`.
- **Explicit opt-in.** Texting needs recorded consent (when and how the user agreed), working STOP and HELP keywords, and an immediate stop after an opt-out. Push permission and SMS consent are separate.

### Why

- It reaches people who denied push permission, and a text is harder to miss than a banner, which suits the promise that the pick is already waiting (D044).
- Treating it as a channel keeps one place that decides what Nosh says, so the D035 and D037 rules cannot drift between channels.

### Alternatives rejected

- **iMessage:** apps cannot send iMessages programmatically. Apple Messages for Business is a separate, approval-gated product for customer service.
- **SMS instead of push, from the start:** every message costs money, and sender registration and consent handling are real work before the first pilot message.
- **Two-way free-text conversation:** a conversational concierge is a non-goal, and reading free text would put language handling in the meal-time path.

### Consequences

- **Cost.** Every text costs money, so SMS depends on the open budget (D043). Provider prices were **not** checked; no figure is assumed.
- **Sender registration.** US carriers require a registered sender (a 10DLC campaign or a verified toll-free number). Approval can take weeks, and unregistered traffic is filtered. Carriers also filter texts with links, so delivery is less certain than push.
- **Universal links.** The link in the text needs universal-link setup in the Expo app.
- **Deletion.** The product-data deletion endpoint, and its tests, must cover the phone number, consent records, and any inbound replies.
- Open details are question 30.

## D046 — Catalog: one home country per dish, qualified names, no separate variant level

- **Status:** Implemented in the catalog (2026-12-21, migration 0006, Milestone 1). Rewards, novelty and ranking, which will use it, are not built
- **Date:** 2026-11-17
- **Confirms:** the one-home-country rule proposed in D039. **Amends:** D040

### Decision

- **One home country.** Every dish has exactly one home country for unlock purposes. This confirms the rule D039 proposed.
- **Versions that differ are separate dishes.** A dish that many countries cook differently (for example fried rice) is not one entry. Each version is its own entry, told apart by a qualifier in its name ("Thai fried rice", "Yangzhou fried rice") or by the dish's own name ("nasi goreng"). Each has its own home country.
- **Where the home country comes from.** It is where the dish, as named, was created. For a fusion dish it is where the fusion was created: miso carbonara's home country is Japan, because wafu pasta is a Japanese style.
- **Cuisine tags.** A dish may carry several cuisine tags (miso carbonara: Japanese and Italian). Cuisine tags are D039's "secondary associations". They never unlock anything.
- **No separate variant level.** What D040 called a variant (something that eats differently) becomes its own dish, with its own permanent ID and the variant detail in its name. Miso carbonara is its own dish, not a variant of carbonara.
- **Optional base-dish link.** A dish may link to one base dish (miso carbonara → carbonara). The link is used only for ranking similarity. It never affects novelty or rewards.
- **Unchanged from D040:** aliases (names only, no IDs); permanent IDs; a redirect from the old ID on merge; fact marking (generated, reviewed, or source-backed); catalog versioning.

### Alternatives rejected

- **One "fried rice" entry with many versions under it:** a single entry cannot have one home country when the versions come from different countries.
- **Keeping a variant level under each dish (D040 as first written):** it needs a rule for whether a new variant is new to the user. Making each version its own dish answers that with the same rule as any other dish.
- **Several home countries per dish:** a dish could then unlock more than one cosmetic, or the system would have to choose one at confirmation time.

### Consequences

- Trying a newly named version (miso carbonara after carbonara) is a personally-new dish for the North Star (D033) and gets a journal entry and a discovery moment. It unlocks a cosmetic only if its home country is new to the user (D039).
- This answers open question 22 and the first part of open question 24. The catalog has no variant table.
- Contested-origin cases (where the dish was created is disputed) are settled by the owner during review (D047).
- Still open: how a menu line that names only a generic dish ("fried rice") is mapped when several qualified entries exist. D040's "do not guess" principle still applies, so the mapping rule must be decided (open question 1). **Answered by D054 (2026-12-18).**

## D047 — Catalog review: the owner reviews now; an agent review workflow later

- **Status:** Partially implemented — every fact carries a mark, and a new release never overwrites a reviewed one (2026-12-21). No fact has been reviewed and there is no review tool. Amended by D059 (2026-12-22), which designs the later workflow; it is not built
- **Date:** 2026-11-17
- **Relates to:** D040, D041, D046

### Decision

- **Now:** the owner reviews catalog discrepancies by hand. A generated fact stays marked generated until the owner reviews it (D040). This includes contested-origin home countries (D046).
- **Later:** review moves to a workflow of offline workers (agents), each reviewing one segment of the catalog, each with its own evaluation set (D041). The owner has asked for help setting this up. It is not designed yet.

### Alternatives rejected

- **Trusting generated facts without review:** D040 requires every fact to be marked, and an unreviewed fact must stay marked generated.
- **Designing the agent workflow before the catalog exists:** there is nothing to segment or evaluate yet.

### Consequences

- The "who reviews generated facts" part of open question 17 is answered. Still open: the evaluation sets and pass marks for catalog generation and menu mapping, catalog version numbering, and the design of the agent review workflow. **Answered by D053 (2026-12-18)** for catalog generation's evaluation set and pass mark, and for version numbering; the menu-mapping evaluation set and the agent workflow are still open. **The agent workflow is designed by D059 (2026-12-22).**
- The agent workflow runs offline only. It never runs at meal time (D041).

## D048 — Earlier tester-readiness work goes into Milestones 5 and 6

- **Status:** Partially implemented. The app saves and retries an unsent after-meal answer since 2027-01-02, in its server source only, which is off by default (D078). The real-icon part is done (PR #16, 2026-12-14). Not done: the Milestone 6 build; the personal TestFlight build (D051) is not that one
- **Date:** 2026-11-17
- **Relates to:** D029, D030, D038

### Decision

- **No general offline write queue.**
- **Milestone 5** (single-commit refactor, dish experience, rewards): an after-meal confirmation that has not reached the server is saved on the phone and retried with the same idempotency key until the server accepts it. Other writes are not queued. They fail visibly and the user can retry; mobile writes are already required to be idempotent.
- **Milestone 6** (notification worker and meal area): the EAS/TestFlight build, with the bundle identifier `com.winstontang.nosh` (D029), and the Fly.io deployment (D030) happen here. Push notifications need a real build, and the worker needs a running server.
- **Real app icons:** the owner creates them. They are needed before the first TestFlight build in Milestone 6.

### Alternatives rejected

- **A general offline queue for every write:** more work than the pilot needs. The confirmation is the one write that must not be lost.
- **Building and deploying before Milestone 6:** nothing before the notification worker needs a real build or a hosted server.

### Consequences

- This answers open question 19.
- Milestone 5 needs a stored, retried confirmation on the phone, with a test that a retry creates no second experience or reward (D038).

## D049 — Keep the mobile app on the versions Expo SDK 58 expects

- **Status:** Implemented (2026-12-05)
- **Date:** 2026-12-05
- **Relates to:** D019

### Decision

Apply the patch and minor updates within Expo SDK 58 that `npx expo install --check` expects: `expo` ~58.1.1, `expo-constants` ~58.0.16, `expo-font` ~58.0.12, `expo-linking` ~58.0.17, `expo-notifications` ~58.1.11, `expo-router` ~58.0.34, `expo-secure-store` ~58.0.3, `expo-status-bar` ~58.0.5, `react-native` 0.88.1, `react-native-safe-area-context` ~5.11.1, `react-native-screens` ~4.30.1, and `jest-expo` ~58.0.16. The app stays on SDK 58, React Native 0.88, and React 19.3; nothing else in `package.json` changes. CI's Expo dependency check had failed on `main` since mid-November, and the app should stay on the versions Expo expects.

2026-12-11 follow-up, same rule: Expo published newer SDK 58 patches and CI's check failed again, so `expo` ~58.1.2, `expo-router` ~58.0.35, `expo-secure-store` ~58.0.4, `expo-status-bar` ~58.0.6, `react-native` 0.88.2 and `react-native-screens` ~4.31.0 (in the personal-mode PR, D051).

2026-12-13 follow-up, same rule: Expo published `expo` 58.1.3 and `expo-router` 58.1.0, so CI's check failed again on `main`; both are updated to `expo` ~58.1.3 and `expo-router` ~58.1.0. The app stays on SDK 58 and React Native 0.88.2.

2026-12-16 follow-up, same rule, approved by the owner: `expo` ~58.1.4, `expo-notifications` ~58.1.12, `expo-router` ~58.1.1 and `jest-expo` ~58.0.17 (with the lunch-ticket change, D052).

2026-12-22 follow-up, same rule: CI's check failed again on `main`, so `expo` ~58.1.5, `expo-linking` ~58.0.18, `expo-router` ~58.1.2 and `jest-expo` ~58.0.18. The app stays on SDK 58 and React Native 0.88.2.

### Alternatives rejected

- **Leave the versions and accept a failing check:** a red CI step on `main` hides new failures, and Expo tests its SDK against these versions.
- **Pin the older versions and skip the check:** the check is part of the change completion check; skipping it gives up the warning for the next drift.
- **Move to a newer SDK:** a larger change that needs its own decision (D019 covers SDK 58 only).

### Consequences

- `package.json` and `package-lock.json` change; no application code changes.
- `expo install` would also add `expo-font` and `expo-secure-store` to the config plugins in `app.json`; that was left out, so `app.json` is unchanged.
- Expo publishes SDK 58 patches without notice, so the check can fail again; the same kind of update is expected each time and stays within SDK 58.

## D050 — After Go, ask "Dine in, or takeout/delivery?"

- **Status:** Accepted; implemented only in personal mode (D051). D060 (2026-12-22, not implemented) says which delivery app comes first
- **Date:** 2026-12-10
- **Relates to:** D007, D037, Project ADR 0005 (kept outside this repository); open questions 5 and 31

### Decision

- After the user taps **Go**, the app asks one question: "Dine in, or takeout/delivery?"
- **Dine in:** open a maps app with directions to the branch. Which maps app is still open question 5; today the code opens Apple Maps.
- **Takeout/delivery:** open the restaurant's page in a delivery app (for example Grubhub) by https link, which opens the app if installed and the website otherwise. Links are found offline per restaurant as in Project ADR 0005 (kept outside this repository). Nosh never places, pays for, or tracks the order.
- The choice is recorded as its own event. It does not change the rules for Go: Go stays intent, is final for the meal window (D037), and only the after-meal confirmation counts as a meal.

### Alternatives rejected

- **Maps handoff only (D007):** leaves out people who want the suggested dish but are not going to the restaurant.
- **Ordering inside Nosh:** delivery apps offer no consumer ordering API, and order placement stays a non-goal.

### Consequences

- PRODUCT.md §9.7 and §10 gain the question and two events (the choice, and the delivery-app handoff). §15 is clarified: a link handoff to a delivery app is allowed; ordering inside Nosh and delivery-app integrations remain non-goals.
- A delivery link per restaurant becomes part of what the offering index needs (Project ADR 0005 describes how links are found).
- New open question 31: whether delivery changes which offerings are eligible, which delivery app is used when several have the restaurant, and what the card shows when no delivery link is known. **The last two are answered by D060 (2026-12-22).**

## D051 — An owner-only personal build that runs entirely on the phone

- **Status:** Accepted 2026-12-11 by the owner. Implemented as personal mode in `apps/mobile`; built with EAS and uploaded to TestFlight on 2026-12-16. Amended by D052 (2026-12-16): the reminder now names the pick, and the Today screen is a lunch ticket
- **Date:** 2026-12-11
- **Relates to:** D029, D030, D032, D037, D041, D044, D048, D050; open questions 5, 9, 13, 31

### Decision

- The owner gets a personal build of Nosh for their own iPhone only. It is the dish-first loop of the lunch-pick prototype (`prototypes/lunch-pick/`) as an app: onboarding with dishes they already enjoy, one dish at one downtown San Mateo restaurant for lunch, Go / Another / Not today, "Dine in, takeout or delivery?", the after-meal confirmation with enjoyment, a journal of dishes and restaurants, and a weekday lunch reminder.
- **Everything lives on the phone.** The San Mateo data from the lunch-pick build is bundled into the app; personal history and settings are stored on the device. No server, no Fly.io, no push server, no sign-in. The reminder is a local notification scheduled on the phone.
- It is the same app, switched at build time: `EXPO_PUBLIC_NOSH_MODE=personal` selects personal mode; unset, the app is the restaurant-shaped app as before. Installed through TestFlight from an EAS cloud build (`eas.json` profile `personal`), with the bundle identifier `com.winstontang.nosh` (D029).
- Ranking is the prototype's, ported as a pure deterministic function with no model call (D041). History feeds it: dishes he enjoyed join his taste seeds, and dishes already eaten count less.
- **Delivery is a search link.** Delivery opens a DoorDash, Uber Eats or Grubhub search for the restaurant name in San Mateo, labelled as a search. It is a stand-in until a source (for example MealMe) provides real per-restaurant links (D050, Project ADR 0005). Takeout opens the restaurant's own website; dine in opens Apple Maps directions.
- **Unchanged:** the server-backed pilot (Fly.io with Supabase, D030), the seven dish-first milestones, and D048's placement of the TestFlight build and deployment in Milestone 6 all stay as planned for the product. This build does not count as any milestone being done.

### Scoped exceptions (owner's own phone only)

This build departs from rules written for the server product. The departures apply only to this build on the owner's phone and are not precedents for the product:

- **No published offering index (D034).** Ranking reads the lunch-pick data: generated, unreviewed menu-to-dish matches from restaurants' own sites, not the hand-verified published index. The app says the matches are unreviewed.
- **Personal data stays on the phone, not on a server (D038).** "One commit per request" and the novelty check run against an on-device, append-only event log with deterministic event IDs and serialised writes instead of a database transaction. Nothing is synced or backed up beyond what iOS does for app data.
- **No meal area (D035).** The area is fixed to downtown San Mateo. The reminder therefore never names a dish.
- **Answers chosen for this build only,** not for the product's open questions: Another passes on that dish and lowers that restaurant (as the prototype does) and "not enjoyed" only marks the dish as tried (question 9); "I ate something else" picks from that restaurant's dishes or takes a typed name (question 13); the reminder defaults to 11:45 on weekdays (questions 12 and 26); delivery uses three search links (question 31).
- **The private data file is not in the repository.** It is git-ignored at `apps/mobile/assets/pilot/data.json` and copied in by `npm run copy-pilot-data`. A repository-root `.easignore` (which EAS uses instead of the `.gitignore` files) mirrors them but lets that one file through, so EAS cloud builds bundle it while `/data/pilot/` and the other private folders stay out.

### Alternatives rejected

- **Wait for the server pilot (Milestones 1–6):** the owner wants to use the loop now, on their own phone.
- **Deploy a small server for the owner only:** hosting and secrets for one user, with no benefit over the phone.
- **Commit the data to the repository:** the repository is public and the data is the owner's private crawl.

### Consequences

- `apps/mobile` gains personal-mode screens (`app/personal/`), pure logic in `src/personal/` with tests on an invented fixture, `@react-native-async-storage/async-storage` 2.2.0 (the version SDK 58 expects; no Expo, React Native or Expo Router version changes, D049), `metro.config.js` (resolves the data file only in personal mode, else an empty stub), and `eas.json`.
- `app.json` now has the D029 bundle identifier `com.winstontang.nosh` (it said `com.nosh.app`), an iOS build number, and `ITSAppUsesNonExemptEncryption: false`. The Android package is aligned to the same identifier.
- Real app icons (D048): the real icon landed in PR #16 (2026-12-14), before the first personal TestFlight upload.
- Data on the phone is lost if the app is deleted. Updating the San Mateo data means copying a new file and making a new build.

## D052 — Personal mode: the lunch ticket screen, and a reminder that names the pick

- **Status:** Accepted 2026-12-16 by the owner, for the personal build only (D051). Merged as PR #19 (2026-12-16). Amended by D065 (2026-12-23): the taste map's Today replaced the lunch ticket described here; the reminder is unchanged. Amended by D073 (2026-12-25): the reminder ends with "Open Nosh and slide to go."
- **Date:** 2026-12-16
- **Relates to:** D035, D037, D044, D050, D051; open questions 9 and 12

### Decision

- **The Today screen is a lunch ticket that fits one screen on every iPhone, with no scrolling.** The pick is a ticket: the dish picture, the dish name, and four labelled facts (restaurant, open till, price as listed, home country). Journal and Settings move to two icons at the top right.
- **Swipe for the next pick, three per lunch.** Swiping the ticket left (or tapping Another) records the existing Another response. After the third pass an end card offers "See the three again" (the existing reset) or Not today. A swipe right does nothing.
- **Tear the stub to Go, with a five-second undo.** Go is the ticket's stub: pull it down or tap it. The Go response is recorded only after five seconds without Undo, so Go stays final once recorded (D037). After Go the ticket asks "Dine in, takeout or delivery?" as before (D050).
- **Optional daily reveal.** A setting, on by default, shows the ticket face down at lunch until the user turns it over. The pick is already made; the reveal only delays showing it.
- **The weekday reminder invites, then names the pick, with no action buttons:** the title asks a question from the dish's home country ("Feeling Thai today?"), and the body names the dish, restaurant and closing time ("Larb at New Thai Elephant, open till 3 PM. Your ticket is waiting."). Tapping it opens the app on that ticket, and the ticket shows the same dish the reminder named. This replaces D051's "the reminder never names a dish" for the personal build: the fixed downtown San Mateo area stands in for a meal area (D035).

### Scoped to the personal build

- The three-pick limit, the five-second undo, and the rule that a pass does not count against a dish are this build's answers, not the product's (open question 9 was answered later, by D064).
- For open question 12 this build answers: the notification may name the dish and restaurant, and offers no actions. The product's answer stays open.

### Alternatives rejected

- **Buttons on the notification (Go / Another / Not today):** the owner wants the tap into the app, where the ticket is torn off. A lock-screen Live Activity was also set aside; it needs a native widget extension.
- **A swipe right as Go:** too easy to trigger by accident for a final action.

### Consequences

- The reminder is scheduled as one-off notifications for the next few weekday lunches, recomputed when the app opens and whenever history or settings change, instead of five repeating weekly ones.
- The announced pick is stored per lunch window so the app can put it first.

## D053 — Catalog evaluation set, pass mark and version numbers

- **Status:** Implemented (2026-12-21, Milestone 1): the scorer, the key's v1.1 corrections and version numbers. No new batch has been scored. The owner confirmed the two readings under "Implementation notes" on 2026-12-22
- **Date:** 2026-12-18
- **Relates to:** D040, D041, D047; open question 17

### Decision

Decided by the owner:

- **Evaluation set.** The existing answer key is the standard that generated dishes are measured against from now on. It is the 208 seed dishes that were hidden as answer-key dishes in catalog runs 1–4, updated to rules v1.1. Every batch hides 8 to 10 key dishes. The key measures whether a batch agrees with it. Checking the key by hand is not part of this decision; the key stays marked generated and is reviewed under D047 like any other generated fact.
- **Pass mark, two levels per batch.**
  - **Must-be-right facts** (format, role, main protein, main starch, home country, and typical allergens, "typically contains"): each needs a 90% exact match with the key. Any allergen the key has that the batch missed goes to the owner for review.
  - **Judgement fields** (spice level, heaviness, texture, flavour notes, US familiarity, meal fit): 95% within one step, or sharing at least one value for fields that hold several values.
  - **Automatic checks** (every value is in the vocabulary, no duplicate names, every parent dish exists): must pass 100%.
  - A batch that fails is redone.
- **Version numbers: "edition.release".** The edition goes up when the rules change in a way that changes existing dishes. The release goes up for each release that adds or corrects dishes under the same rules. The 5,495-dish catalog of 2 December 2026, built under rules v1.1, is **catalog 1.0**. The rules document keeps its own label (v1.1); the catalog edition is the rules' major number. Dish IDs never change between versions (D040), and each fact keeps its generated, reviewed or source-backed mark.

### Alternatives rejected

- **A new 150-dish key, checked by hand:** the owner judged the existing key enough; measuring generated dishes is what it was built for.
- **One overall 95% score:** treats a missed allergen the same as a spice level that is one step off.
- **90% exact match on every field:** flavour notes (58–64%) and US familiarity (about 69%) would fail every run.
- **A plain counter, or release dates, as version numbers:** neither shows when the rules changed.

### Implementation notes (2026-12-21)

These are readings made while building it. The first two were confirmed by the owner on 2026-12-22; the rest are not owner decisions.

- **Confirmed by the owner (2026-12-22): 95% is one pooled score.** The judgement fields need 95% all together, not each one. The scorer pools the six fields and also reports each one. The run history pointed this way: in run 1, flavour notes shared a value 84% of the time, so a per-field mark would have failed the run, while pooled scores were near 95%.
- **Confirmed by the owner (2026-12-22): the 90% marks stay as built.** Each must-be-right fact needs 90% exact match in each batch, as the decision is written. With 8 or 9 key dishes no miss is allowed; with 10, one miss is allowed. Fields are not scored over a whole run instead. In runs 1 to 4, exact agreement on role, protein, starch and "typically contains" was 89% to 96%, so some ordinary batches may fail a field and be redone.
- **The key's update to v1.1** is `catalog/answer-key-v1.1.json`: 22 changes on 20 dishes, each with its reason. They are generated judgements that nobody has reviewed. They change the key only, not catalog 1.0.
- "Either" agrees with lunch and dinner, but not with breakfast. Two empty lists agree.
- Key dishes are found in a batch by name. A batch without 8 to 10 of them fails.

### Consequences

- This answers the catalog-generation part of open question 17: its evaluation set, its pass mark, and catalog version numbering.
- Still open in question 17: the evaluation set and pass mark for menu mapping, and the design of the agent review workflow (D047). **The workflow is answered by D059 (2026-12-22).**

## D054 — Mapping a menu line that names only a generic dish

- **Status:** Implemented (2026-12-22, migration 0008) as an offline job. How its words are read is recorded in D057. Step 2 never applies yet, because no loaded restaurant has a cuisine; D057 (row 8) says where cuisines will come from
- **Date:** 2026-12-18
- **Relates to:** D034, D040, D046; open question 1

### Decision

Decided by the owner. A menu line such as "fried rice" is mapped in this order:

1. **The item's own name and description.** Menus usually describe the ingredients. If they name or clearly describe one qualified dish, map the line to it.
2. **The restaurant's cuisine.** Otherwise, if the restaurant's cuisine points to exactly one qualified dish ("fried rice" at a Thai restaurant → Thai fried rice), map the line to it, marked as inferred from the restaurant.
3. **Ask the owner once.** Otherwise the line goes to the owner for review, and the answer is remembered for that restaurant.

Also:

- A choice of protein ("chicken fried rice") is the restaurant's version of the dish. It is recorded on the offering, not as a different catalog dish (D040).
- A line that no catalog dish fits counts toward the "not in catalog" tally, kept for reference. Nothing is added to the catalog automatically.
- The owner expects bare generic items with no description to be rare.

### Alternatives rejected

- **A family entry that can't be ordered ("fried rice" above its versions):** the dish would never be suggested.
- **The owner reviews every generic line:** slow, and the work grows with each new area.
- **Skipping generic lines:** loses popular main dishes.

### Consequences

- This answers the remaining part of open question 1.
- D040's "do not guess" principle still holds: step 2 applies only when exactly one dish fits.

## D055 — Personal mode: no dish twice in one lunch, and a week's rest after it is shown

- **Status:** Accepted 2026-12-21 by the owner, for the personal build only (D051). Implemented
- **Date:** 2026-12-21
- **Relates to:** D011, D041, D051, D052; open questions 9 and 21

### Context

With chicken teriyaki as the only dish picked in onboarding, all three picks for a lunch were chicken teriyaki, at three restaurants. The ranking scored each dish at each restaurant separately, gave a liked dish a fixed high score, and Another removed the dish only at the restaurant passed. Nothing carried over from day to day, so the same picks returned daily.

### Decision

- **Within a lunch, each dish is offered once.** Another removes the dish at every restaurant for that lunch.
- **Across days, a dish shown in the past seven days scores half.** Shown means its ticket was on screen, a lunch reminder named it, or the user answered it with Go or Another. It is rested, not removed: it can return when nothing else scores higher.
- **A pick on screen stays for that lunch** until the user passes it, even if the reminder is replanned. The lunch being ranked never rests its own picks, and "See the three again" shows the same dishes in the same order.
- The reminder plan uses the same rule, and each planned pick counts as shown for the lunches after it. A reminder cancelled before it fires counts for nothing, and none is sent once all three picks were passed.

### Scoped to the personal build

This answers open question 21 for the owner's phone only. The product's rule came later, in D064. A pass is still not a dislike.

### Consequences

- The dishes shown are kept on the phone by lunch window for about a week, outside the event log, and Erase removes them.
- Later picks in a week can be looser matches to the user's taste.

**Amended by D062 (2026-12-23):** a dish the user says they ate at a lunch also counts as shown, even when Nosh never showed it, and a pick on screen also leaves once its restaurant is within 30 minutes of closing.

**Amended by D077 (2026-12-26):** dishes much like those of the last lunches, and their restaurants, rest too; and a pick on screen leaves when a food or price limit chosen since leaves it out.

## D056 — Personal mode: the taste map redesign

- **Status:** Accepted 2026-12-22 by the owner, for the personal build only (D051). Partly implemented (2026-12-23) by D065: the three tabs, Today and the daily map; onboarding and the after-lunch screens are not redesigned. Recorded by Claude from the owner's approval of the build plan
- **Date:** 2026-12-22
- **Relates to:** amends D052; keeps D037, D051, D055

### Decision

- **One map replaces the separate screens.** Dishes are towns on a map of five flavor regions. Three views share it: Flavor country, Today and You.
  - Note, 2026-12-22: by the owner's decision, the "Flavor country" tab is now labeled "Map".
- **The map shows 13 towns a day,** 6 tried and 7 not, and about 3 change each day. Tried towns are in color, untried ones in pencil.
- **Parts of D052 that this replaces:** the lunch ticket, swiping left for another pick, and tearing the stub to Go. They become the map's Today view, swiping up for another pick, and sliding to go.
- **What stays:** how lunch is picked, the stored data, Go being final once recorded (D037), everything on the phone (D051), and a dish's week of rest (D055). The old screens keep working until the last step of the plan.
- **New libraries:** `@shopify/react-native-skia` draws the map; `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler` move it. They stay at the versions Expo SDK 58 expects, so that Expo Go can run them.
- **The map is tested on the owner's phone first** (`docs/tastemap/m0-checklist.md`).
  - Note, 2026-12-23: the owner asked for the test to ship in the personal TestFlight build. The `personal` build profile turns it on with `EXPO_PUBLIC_NOSH_MAP_TEST=1`; every other build profile leaves it off.

### If the test fails

Step down in this order and test again: Skia with fewer effects; `react-native-svg` with three fixed views; three still maps.

### Consequences

- The app gets larger, because Skia adds native code to the next TestFlight build.
- Expo SDK 58 stays for the whole redesign.

## D057 — Offerings: cautious defaults for what is not decided

- **Status:** Accepted 2026-12-22 by the owner, except row 10, which stays open. Rows 1 to 7, 9, 11 and 13 are implemented as they were proposed. Row 12 was changed by the owner and the change is implemented. Accepted (not implemented): the cuisine source in row 8, whose loader was deferred on 2026-12-23 by the agent on the owner's delegation, and approving whole-name matches without a review, later, in row 4
- **Date:** 2026-12-22 (proposed and answered the same day)
- **Relates to:** D034, D040, D042, D054, D058; open questions 3, 17 and 25

### Context

Building offerings (Milestone 2) needed answers that no decision gave. Each was built in the most cautious way: when in doubt, nothing is suggested. A review of the code added rows 11 to 13 on the same day. They describe what the code already did, and they were not all the most cautious answer. All thirteen were proposed to the owner, who then answered them.

### Decision

The "Proposed" and "Alternative" columns are kept as they were put to the owner. "Accepted" in the last column means that the proposed answer stands, as built.

| # | Question | Proposed | Alternative | Owner's answer (2026-12-22) |
|---|---|---|---|---|
| 1 | Which sources may be published? MealMe has granted no licence (D042) | None, until the setting `OFFERING_PUBLISHABLE_SOURCES` names one. Taking a source out of it withdraws its offerings at once | Allow MealMe now, on the planning assumption in D042 | Accepted. The default stays empty. See "Testers and MealMe" below |
| 2 | What happens when the menu behind a published offering expires? (question 25) | It leaves the published index at that moment. The review stays. `OFFERING_EXPIRY_GRACE_DAYS` is 0 | Keep it for some days by raising the setting, or until a newer menu says otherwise | Accepted |
| 3 | What happens when a source is purged, and which data class is an offering in? (question 25) | An offering is treated as derived from provider content. Those with no other source are deleted, with their reviews and the owner's answers for that restaurant | Keep Nosh's own reviews and answers, unpublished, and use them if the restaurant is loaded again | Accepted |
| 4 | Must every mapping be reviewed? | Yes, every offering, however it was mapped, and publishing is a separate step after approval | Approve whole-name matches automatically once an evaluation set passes a mark | Accepted, until a menu-mapping pass mark exists (row 10). After that, whole-name matches may be approved automatically. Nothing is built for that |
| 5 | How long does a review last? | A newer menu withdraws an offering until the menus are mapped again. An approval then holds only if at least one menu line the reviewer saw is unchanged (name and description). A rejection holds until a purge | Keep an approval for as long as the dish is still mapped | Accepted. Because row 12 changed, a merge that moves an offering also sends it back for review, a rejected one included |
| 6 | When does a description "clearly describe" a dish (D054, step 1)? | Only when the text has the dish's name, or its distinguishing words followed by "style". Ingredients alone never decide | Also match on the dish's defining ingredients | Accepted |
| 7 | When does a cuisine "point to exactly one dish" (D054, step 2)? | When one dish of that kind has the cuisine's tag, or, among several, one is named after it ("Thai fried rice"). The dish's own name must end in the kind | Only dishes named after the cuisine | Accepted |
| 8 | Where does a restaurant's cuisine come from? | From `place_cuisines`, which nothing fills for loaded restaurants. So step 2 does not apply yet and those lines go to the owner | Fill it from the gathered restaurant lists, or from what most of the menu is | **Decided: from the gathered restaurant lists.** Not implemented, and deferred on 2026-12-23; see below |
| 9 | What counts as a choice of protein? | A fixed list of words at either end of a name (`app/offerings/mapping.py`). It does not apply when the dish is named after another protein (row 13 has an exception), whether that protein is beside the name, in brackets, or in a line that the owner's answer for its kind of dish would cover | Always ask the owner | Accepted |
| 10 | What are the menu-mapping evaluation set and pass mark? (question 17) | Not chosen. The scorer reports and gives no verdict unless a mark is passed to it | For the owner to set | **Still open.** A draft is being prepared for the owner's sign-off |
| 11 | Which other words are ignored at either end of a name? | A fixed list of "decoration" words, such as "special", "house", "side", "half" and "kid" (`_DECORATION` in `app/offerings/mapping.py`). So "Kid's Pad Thai" and "Side Pad Thai" count as Pad thai | Ignore fewer words, for example not "side", "half" and "kid", which are smaller or different servings, or "house" and "special", which can mean the restaurant's own dish | Accepted |
| 12 | What happens to a review when its dish is merged into another? | The offering moves to the dish it became at the next mapping, and keeps its approval and published state, without a new review. If the restaurant already has an offering of that dish, that one's review wins, even a pending one, and the moved one is deleted | Return every moved offering to pending | **Changed: a moved offering goes back to the owner for review.** Implemented; see below |
| 13 | Is another protein ever accepted for a dish named after one? | Yes, if the catalog lists that protein for the dish. "Pork Mapo Tofu" is Mapo tofu, because the catalog says mapo tofu has pork | Never accept one the dish is not named after | Accepted |

**Row 8, the cuisine source.** The gathering skill writes one restaurant list per neighborhood (`.claude/skills/gather-neighborhood`). No code fills `place_cuisines` from it yet, because the repository does not say enough to do that without guessing:

- The list has no cuisine. It has `primary_country`, a country label such as "China", with Hong Kong, Taiwan and Hawaiian as labels of their own. The mapping compares cuisines with the catalog's cuisine tags, such as "Chinese". A table from each label to its tag or tags is needed, and the owner should confirm it.
- The list's file format is defined only by example, in a file that is kept outside the repository. Its exact columns, and whether its restaurant slugs are the ones a menu pull is stored under, must be confirmed.
- The label is generated and unreviewed. How it is marked, and what a later list or a purge does to it, must be settled. Today a cuisine row keeps a restaurant's place through a purge.

Until then, step 2 of D054 does not apply and those lines go to the owner.

**Row 8, deferred. Decided by the agent on the owner's delegation (2026-12-23).** The owner's answer stands: when cuisines are loaded, they come from the gathered restaurant lists. Building that loader is put off, with no date. The owner can revisit this.

- **Reason:** in a trial with a draft label table, the cuisine step would map only on the order of a hundred of roughly seventy thousand menu lines, a sizeable share of them wrongly. Every mapped dish would still need the owner's review.
- **Two defects to fix first, if it is ever built.** Both were found by reading and running the mapper. They have no effect today, because no loaded restaurant has a cuisine.
  - The cuisine is tried before the owner's stored answer is looked up. If a cuisine inference appears after the owner has answered that question, the answer is bypassed.
  - A line mapped by inference no longer asks its question. So a wrong inference also removes the unanswered question that would have put the line to the owner.
- **Purging:** a cuisine row would need a source, so that it can be purged with that source, and it must not keep a place alive through a purge, as any cuisine row does today.

**Row 12, merges.** When the menus are next mapped after a catalog merge:

- An offering that moves to the dish its own dish became goes back to pending, whether it was approved or rejected. Its review is cleared and it is not published. It needs a new review, and then publishing, before it can be suggested. From the merge until that mapping, it is out of the published index as well.
- If the restaurant already has an offering of the dish it became, that offering keeps its own review and published state, and the moved menu lines join it. The moved offering's review is dropped.
- One exception: if that offering was rejected and none of the lines its reviewer saw is still on the menu, it goes back to pending with its review cleared. Otherwise an old rejection of lines that are gone would hide the moved ones from the owner. A rejection with at least one of its reviewed lines still there stands.
- That review covers only the lines the reviewer saw. A joined line publishes nothing by itself until the offering is reviewed again. If all the lines an approval saw later go, the offering returns to pending, although the joined line is still there. A rejection that stood at the merge keeps standing then (row 5). A review sheet written before the lines joined is refused as out of date.

**Testers and MealMe.** Separately, the owner decided on 2026-12-22 that pilot testers may be shown dishes that rest on MealMe-sourced menus before MealMe has confirmed storage rights in writing. This changes no default: `OFFERING_PUBLISHABLE_SOURCES` stays empty, and naming MealMe in it is a deployment setting that the owner turns on. D042's planning assumption is otherwise unchanged: MealMe has not confirmed anything, no licence has been granted, and everything from it can still be purged by source. It is also not a pass on D058's permission mark.

**Known limitation.** Matching on the description ignores negation. A "Pizza" described as "No Hawaiian style here" can be read as Hawaiian pizza. A protein in brackets is read the same way, so "(no shrimp)" counts as shrimp. The owner's review is what catches these.

### Alternatives rejected

- **Keeping the approval through a merge (row 12, as first built):** the owner approved a line as one dish. Nobody has approved it as the other.
- The "Alternative" column, for each row that was accepted.

### Consequences

- Amended by D076 (2026-12-26): row 2 still holds for a menu with an expiry, but menus no longer get one by default.
- Open question 25 is answered by rows 2 and 3: an expired menu withdraws an offering at once, and an offering counts as derived from provider content, so it goes with its source.
- Changing 1 or 2 is a setting. Changing 3, 4, 5 or 12 is a small code change. Changing 6 to 9, 11 or 13 changes which offerings the next mapping finds.
- Each real restaurant menu needs the owner's review before anything from it can be suggested, until row 4's later direction applies. `notes.md` (2026-12-22) has the size of that work.
- Row 10 is the part of question 17 that is left. A draft evaluation set and pass mark is being prepared for the owner's sign-off.

## D058 — Source experiment: the pass marks and the sample

- **Status:** Accepted (not started). No sample has been drawn and no source has been judged
- **Date:** 2026-12-22
- **Relates to:** D034, D043, D057; open question 3. **Amends:** D042 (the sample)

### Context

D042 asked for pass/fail thresholds before any results are looked at. That is no longer fully possible: a first vendor trial, our own crawl and a later menu pull have been seen. Only the coverage mark was written before the trial, and it was never signed. So earlier results count as neither a pass nor a fail, every source is judged on new restaurants, and each mark is tied to what a lunch needs, not to a past score.

### Decision

**The sample.**

- 40 restaurants, drawn at random. 20 in downtown San Mateo decide the result. 20 elsewhere (10 in San Francisco, 5 in San Jose, 5 in New York City) are for information only. This replaces D042's 10 per area, because San Mateo is the pilot.
- Drawn from our own restaurant list, never a source's list. The 40 trial restaurants and the downtown restaurants our crawler has already covered are left out. If downtown runs short, the rest of the city of San Mateo is used.
- Fixed in writing before anyone looks up those restaurants in the menus already pulled.
- The same 40 for every source.

**The marks.** A "usable menu" means the right branch with at least 5 main dishes.

| Measure | Pass | How it is checked |
|---|---|---|
| Restaurant coverage | Main source: usable menu for 12 of 20 in San Mateo. Gap-filler: half of the crawler's misses | Count. If the crawler misses fewer than 10, draw more until there are 10 |
| Menu completeness | 80 of 100 main dishes present | 10 restaurants, 10 mains each, picked from the restaurant's current menu |
| Freshness | 90 of 100 dishes still served; 85 of the same 100 after 30 days | 10 restaurants, 10 mains each, picked from the source |
| Right branch | At most 1 wrong in 50, and a street address for every one used | Compare name, address and phone by hand |
| Dish matches found | 5 or more different mains matched, at 8 of every 10 usable restaurants | Count "strong" and "likely" matches only |
| Dish matches correct | Strong: 95 of 100. Likely: 90 of 100 | Judge 200 random lines by hand |
| Cost | At most $1 per usable restaurant per month | Monthly bill ÷ usable restaurants |
| The owner's time | At most 10 minutes per restaurant to publish | Time the first 10 |
| Permission | Written yes to storing, matching and showing menu items, and what must be deleted if we stop | Read the reply or contract |

- For the crawler, permission means obeying each site's robots file and terms. Its freshness is checked against a menu in the restaurant or a recent photo, not the website it read.
- **Close calls.** If San Mateo coverage lands on 11, 12 or 13, draw 20 more and require 24 of 40.

**What a result leads to.**

| Result | Action |
|---|---|
| Every mark met, with main-source coverage | Can be San Mateo's main source |
| Every mark met, with gap-filler coverage only | Used only where the main source has no usable menu |
| Completeness, freshness, branch or matching missed | One fix, then one retest on new restaurants. A second miss drops it for the pilot |
| Only "likely" matches miss | Use strong matches; review each likely one by hand |
| Cost or the owner's time missed | Not used until the owner changes the ceiling or the process |
| Permission refused | Delete its data |
| No reply on permission | Not a pass. Building may continue on D042's planning assumption |

**Who judges.** Agents gather the evidence. The owner judges the branch and dish matches.

**The cost mark is a ceiling for the pilot.** It is not a quoted price and not a budget. The budget stays open (D043).

### Alternatives rejected

- **Counting the results already seen:** they were known before the marks were signed, and the restaurants were not drawn for this test.
- **10 restaurants per area (D042):** too few in the one area that decides the pilot.

### Consequences

- The threshold part of open question 3 is answered. Which sources are used, and each source's rights, stay open.
- Passing makes a source eligible. It does not select it, and it does not publish anything: each San Mateo dish is still reviewed first (D057, row 4).
- The owner also decided that pilot testers may see MealMe-based dishes before a written yes (D057). That is not a pass on the permission mark.
- 20 restaurants is a small sample, which is why the close-call rule exists.

## D059 — Catalog review by agents: what they check, and what the owner decides

- **Status:** Accepted (not implemented)
- **Date:** 2026-12-22
- **Relates to:** D040, D041, D046, D053; open question 17. **Amends:** D047 (designs its later workflow)

### Decision

**What is checked.** Only dishes that appear on real menus, meaning those with a strong or likely automatic match. Dishes are added as new menus arrive. The facts are checked in this order:

1. Allergens and meats ("typically contains").
2. Home country.
3. Main protein, main starch, role and format.
4. Duplicates and off-putting dishes.

Spice, texture and similar judgement calls are left out. The catalog has no vegetarian or vegan fact, and this does not create one.

**How one pass works.**

1. **Blind check.** An agent sees a dish's name and description, not the catalog's answers. It lists the parts of the usual recipe, then gives its own values, including the home country.
2. **Compare.** A script lists every difference. Where they agree, the fact stays as it is, still marked generated.
3. **Settle.** A second agent sees both values in random order, without knowing whose is whose, and picks one with a reason.
4. **Sort.** Routine differences are held until the pass's sheet, which has the spot checks, is answered. The rest go on the owner's sheet, most-seen dishes first.

**Who decides.**

| Agents may settle | Always goes to the owner |
|---|---|
| Protein, starch, role, format | Any change of home country |
| Adding an allergen | Merging two dishes, or renaming one |
| Ingredients that explain an allergen | Taking a dish out of suggestions |
| | A rule that would change 10 or more dishes |
| | Anything that contradicts an answer the owner gave |

- Agents may not remove an allergen. The flag stays, and the pass report lists it. Questions about one dish's allergens stay off the owner's sheet.
- What agents settle stays marked generated. Only the owner's answer makes a fact reviewed.

**The owner's sheet.** One sheet of at most 40 rows, at most once a week: 30 questions and 10 spot checks of what agents settled. Each row is answered Keep, Change or Skip. A blank or Skip is never read as a yes.

**From the answers to the catalog, in this order.**

1. The sheet is saved as a dated answers file, outside the public repository.
2. The owner's changed values go into the next release, and so do the pass's routine changes if the pass met its marks. The release is loaded.
3. A small script then marks each fact answered Keep or Change as reviewed, with the sheet and row number.

The loader never overwrites a reviewed fact, so marking first would block the correction. The answers file can also restore the marks if the database is rebuilt.

**Off-putting dishes.** The entry stays in the catalog and is never suggested. This needs a small new setting on the dish, which is not built.

**How the reviewers are tested (D041).** Before each pass, agents check 60 answer-key dishes mixed in unmarked, 30 of them with one deliberate error. None of them may appear among the agents' worked examples. If a pass misses any of these marks, none of its changes are used:

- **Catch rate:** at least 27 of the 30 errors.
- **Damage:** at most 3 of the 30 untouched dishes changed wrongly.
- **Agreement with the owner:** at least 9 of the owner's 10 spot checks upheld.

**Order of building.** First a sheet made from questions that already exist, with no agent run; then the script that applies the answers, tested on a disposable database; then the reviewer test and one trial batch of 110 dishes; then a full pass, only if the trial meets the marks.

### Alternatives rejected

- **Reviewing the whole catalog:** most dishes are on no menu Nosh has, so the work would not change a suggestion.
- **Agents settling everything:** home countries will decide rewards (D039), and merges and removals are hard to notice later.
- **Marking what agents settle as reviewed:** the mark would no longer say that a person had looked.

### Consequences

- The workflow part of open question 17 is answered. The evaluation set and pass mark for menu mapping stay open.
- Until this is built, the owner reviews by hand (D047), and marks can be set only in the database.
- The answer key was itself generated, so the owner's answers gradually become the better test.
- The first pass records what it cost. No figure is known yet.
- The workflow runs offline only, never at meal time (D041).

## D060 — Delivery handoff: the app with a direct link first, searches otherwise

- **Status:** Accepted (not implemented). Today personal mode opens a search in each delivery app
- **Date:** 2026-12-22
- **Relates to:** D034, D050, D051; open question 31

### Decision

- When a source gives a restaurant a direct link to its page in a delivery app, the handoff shows that app first. The other apps follow as searches.
- When no direct link is known, it shows the searches it shows today.
- Links are used as the source supplied them. Nosh does not build or alter them.
- Personal mode gets this first, and only after the owner has checked the links on their own phone.
- Nosh still never places, pays for or tracks the order (D050).

### Alternatives rejected

- **Hiding takeout/delivery when no link is known:** a search still gets the user there.
- **Showing only the app with the link:** the user may not use that app.

### Consequences

- Open question 31 is answered on which app comes first and on a missing link. Whether choosing delivery changes which offerings are eligible stays open.
- A link from a source is provider content: it carries its source, retrieval date and, if the source's terms set one, expiry (D076), and it goes when that source is purged (D034).

## D061 — Privacy work required before outside testers

- **Status:** Partially implemented (2026-12-23) — the code for all three is built (migration 0009). Still missing before outside testers: the policy itself and its address, and the server's key for deleting identities. One deletion against a real sign-in project has not been tried either. Of the five choices below, four were settled on 2026-12-23 by the agent on the owner's delegation. The fifth, the exact distances, was settled by D079 (2027-01-02), which awaits the owner
- **Date:** 2026-12-22
- **Relates to:** D009, D035, D048; open questions 11 and 18. **Amended by:** D079 (choice 5). **Amends:** D020 (the saved Home and Work points)

### Decision

All three are required before anyone outside uses the product:

1. **Full account deletion.** Deleting an account also deletes the sign-in identity, not only the product data.
2. **No exact Home or Work points on the server.** The server stops storing them, and the points already stored are removed.
3. **A privacy policy link in the app.**

### Alternatives rejected

- **Leaving these until after the first testers:** testers' own data would be the data at risk.
- **Keeping the exact points because deletion covers them:** the app never uses them, and the planned location basis is a coarse meal area, never a point (D035).

### Consequences

- Open question 18 is answered: the sign-in identity must go too. Deleting a Supabase sign-in needs a credential that only the server may hold (see the implementation below).
- The Home/Work part of open question 11 is answered. The rest of question 11 stays open.
- The saved-anchor endpoints, their table and the `home` and `work` session anchors are removed, with a tested migration.
- The privacy policy itself has to be written and hosted.
- This is part of getting ready for Milestone 6's tester build. The owner's personal build is not affected, except that its settings also show the policy link once an address is set.

### Implementation (2026-12-23)

- **Account deletion.** `DELETE /v1/me/account` first checks, with a read-only lookup of the user, that Supabase accepts the server's key. It then deletes the product data, then the Supabase identity through the Auth admin API. The order is deliberate: someone whose identity is gone could never sign in to remove what was left. If the identity cannot be deleted, the answer is `502 identity_deletion_failed`, the person can still sign in, and repeating the request finishes the job. An identity that is already gone counts as success.
- **It fails closed.** Without a usable `SUPABASE_SERVICE_ROLE_KEY`, when the lookup is refused or fails, and always in local-dev mode, the answer is `503 account_deletion_unavailable` and nothing is deleted.
- **Home and Work.** Migration 0009 drops `saved_anchors` with every stored point. Its downgrade recreates the table empty. The three `/v1/me/anchors` routes and the `anchor` field of a session request are gone, so a session request must carry `location`.
- **Logs.** Database errors no longer include query parameters, which could hold the location sent with a session request.
- **Privacy policy link.** On the sign-in screen and in both settings screens, from `EXPO_PUBLIC_PRIVACY_POLICY_URL`. Without an `https://` address there is no link.

**The five choices. Decided by the agent on the owner's delegation (2026-12-23).** The build needed an answer to each of these. They were listed here as awaiting the owner, who then told the agent to use its best judgement. All five stayed as built, and no code changed then; D079 has since changed the fifth. The owner did not choose them and can revisit any of them.

| # | Question | What the build does now | Outcome (2026-12-23) |
|---|---|---|---|
| 1 | Does "Delete my Nosh data" (keeps the sign-in) stay beside "Delete my account"? | It stays | Stays as built |
| 2 | Is there a grace period in which a deletion can be undone? | No. Deletion is immediate and final, after one confirmation | Stays as built |
| 3 | What replaces the Home and Work spots before the meal area exists? | Nothing. The points were removed, not coarsened, because the cell size is open (question 11) | Stays as built. The cell size is still open |
| 4 | An access token stays valid until it expires (one hour by default in Supabase). In that time another signed-in device could write new data for a deleted account. A request already in progress that commits just after the deletion can also leave rows. Should the server remember deleted user IDs to refuse such writes, or make a user's requests wait for each other with a per-user lock? | Neither is built, so both gaps remain. Remembering means keeping an ID after deletion. A lock alone covers only requests in progress, not later ones with a token that is still valid | Stays as built. The gap is accepted for the private pilot only, and **must be revisited before a wider release** |
| 5 | Each suggestion keeps its exact distance from the location used. Several of them together could reveal that location. Should distances be rounded or dropped? | No distance is stored or returned, and restaurants are ranked from the centre of a coarse grid cell (D079, since 2027-01-02). Until then the exact distance was stored; the app sent only a fixed placeholder location | Left open on 2026-12-23. **Settled by D079 (2027-01-02), awaiting the owner** |

## D062 — Personal mode: what counts as open, and as served at lunch

- **Status:** Proposed 2026-12-23 by the agent, for the personal build only (D051). Implemented in the same change, after the owner asked for wrong lunch picks to be found and fixed; merging it accepts the rules
- **Date:** 2026-12-23
- **Relates to:** D034, D051, D052, D055

### Context

A simulation of 5,040 lunches (120 invented users for six weeks each) through the app's own ranking showed picks at places that had closed, party trays offered as one lunch, dishes found only on dinner menus, and prices a hundred times too high. Most of it came from how the lunch-pick build reads the captured menus and hours; one part was in the app.

### Decision

- **Open means open now.** The lunch time stays as set until it passes. After that it follows the clock, and a place must still be open for 30 minutes from the present. Times already past are not offered.
- **When a restaurant's own pages disagree on hours, only the hours they all agree on count.** A page that lists only evening hours says nothing about lunch. The hours of one service, such as breakfast, are not the restaurant's hours.
- **Party trays, catering, children's menus and happy hour are not lunch offers,** including when only the page's address says so.
- **A dish found only on a dinner or breakfast menu is not suggested for lunch there.** It stays in the data, so it can still be chosen as a taste or as what was eaten. A dish on several menus shows the lunch menu's wording and price.
- **A dish a restaurant lists only as a starter or appetizer is not suggested for lunch there,** even when the catalog calls it a main. The owner has not answered this one; the agent chose it because it is easy to change back. It also removes a few dishes that are filling.
- **A dish eaten at a lunch in the past seven days rests** like one that was shown (amends D055).
- **Prices:** a menu stored in cents is shown in dollars, and a price is never cut in the middle.

### Consequences

- The menu and hours fixes reach the phone only after the private data file is built again and copied in.
- Holiday hours are still not known, and neither is a menu served only on some days (a weekday lunch menu counts every day).
- Being cautious about hours can leave out a place that is in fact open.

## D063 — Onboarding: food limits and loved dishes

- **Status:** Implemented on the server 2026-12-24 (D067); app screens behind a setting that is off by default (D074). Accepted 2026-12-23 by the owner
- **Date:** 2026-12-23
- **Relates to:** D032, D033, D039, D040, D053, D057; open questions 10 and 20. **Amends:** D038 (pins count toward novelty and taste)

### Decision

**Food limits (question 10).** Onboarding asks one skippable question, "Anything you don't eat?", with seven choices: meat and fish (vegetarian), pork, beef, fish, shellfish, dairy, and spicy food.

- A chosen limit is an explicit constraint (D032). The policy never overrides it.
- A dish is hidden if either its catalog facts or that restaurant's menu line shows the item. "Spicy food" hides dishes whose catalog spice level is medium or hot.
- The screen says: "Nosh goes by how a dish is usually made. If you have an allergy, always check with the restaurant."
- **Nosh offers no allergy setting and makes no allergy promise.** Nuts and gluten are not offered, because many people who chose them would mean an allergy. Vegan, halal and kosher are not offered either.

**Loved dishes (question 20).** Onboarding asks the user to pin dishes they love on the map, with search. It asks for about three, accepts one, and can be skipped. It shows well-known dishes from different regions first.

- First suggestions are dishes that eat like the pinned ones. A user who skips gets well-known dishes until they confirm a meal they enjoyed. An enjoyed meal then counts the same as a pin.
- A pinned dish counts as already tried, so it is never personally new and earns no reward. Novelty and taste are therefore worked out from the user's dish experiences and their pins together.
- Onboarding does not ask which dishes or cuisines the user dislikes.

### Alternatives rejected

- **An allergy setting:** catalog 1.1 caught 95% of allergen flags when scored against the answer key. That is not safe enough for an allergy, and the facts describe the usual recipe, not a restaurant's version.
- **Asking about dislikes:** it lengthens onboarding and closes off food the user might enjoy.

### Consequences

- Strict limits leave few dishes in a small pilot area, above all vegetarian. The pilot should not recruit people with a serious food allergy, nor vegetarians until the area has more dishes for them.
- Not decided: whether a pinned dish also makes its home country "tried", so that a later dish from that country unlocks no cosmetic (D039). Settle it before Milestone 5 builds rewards.
- "Vegetarian" is not a catalog fact. It has to be derived from a dish's proteins, contained items and ingredients, and that rule needs tests.
- The approved onboarding design needs a screen for food limits and the price limit (D064).

## D064 — Dish ranking: the starting rules for the pilot

- **Status:** Implemented on the server 2026-12-24 (D067, D068), except notifications (Milestone 6). No app screen yet. Accepted 2026-12-23 by the owner. The familiar/new mix is a starting setting only; question 6 stays open (D044)
- **Date:** 2026-12-23
- **Relates to:** D032, D036, D037, D038, D041, D044, D052, D055, D057, D063; open questions 4, 6, 7, 8, 9, 21, 23 and 24. **Amends:** D026 (the price scale) and D034 (no live check in the pilot)

### Decision

**Opening hours (question 4).** The pilot uses the hours restaurants post on their own websites, rechecked monthly. There is no live check.

- A restaurant is eligible only if it is open at the meal time and for at least 30 more minutes. Unknown hours make it ineligible.
- No picks are sent on major holidays.

**Familiar or new: a starting setting (question 6).** Of every five lunches, the first pick is familiar twice (a loved dish or one very close to it), adjacent twice (a new dish that eats like a loved one), and broader once (from a region the user has not tried).

- A new user's first two lunches have no broader pick.
- If three of the user's last five meals share a cuisine, the broader pick comes from another one.
- Another moves to a different kind of pick.
- Each proposal records its kind, so the pilot can compare them.

**Restaurant quality (question 7).** No rating score is used.

- The owner answers once per pilot restaurant: would you send a friend here? A no keeps its dishes out of suggestions.
- If two people did not enjoy the same dish at the same restaurant, that offering is paused until the owner looks at it.
- The card never claims a dish is the best of its kind.

**Price limit (question 8).** The user picks a limit in dollars: $15, $20, $25 (the starting choice) or any price. It means the menu price, before tax and tip.

- The limit is firm. It is exceeded only when the user agrees, for that day (question 23 below).
- A dish with no listed price is shown only to users who chose any price.
- Prices that look wrong are held back for a check.

**What each response teaches (question 9).**

| Response | Effect |
|---|---|
| Go | Intent only. Nothing about taste until the meal is confirmed |
| Another | That dish is out for this meal, and its restaurant ranks a little lower for the rest of this meal. Not a dislike |
| Another on the same dish on three different days | The dish rests for two months |
| Not today | Timing only. Nothing about the food |
| Enjoyed | More dishes that eat like it |
| Did not enjoy | That dish at that restaurant is not suggested again, and the dish rests elsewhere for three months |

There are at most three picks per meal. "Been here already" leaves the dish card. The history it recorded stays, as D036 says.

**Repetition (question 21).**

- Within a meal: never the same dish twice, and three different restaurants whenever possible.
- A dish shown but not eaten scores half for seven days, as in D055.
- A dish eaten is not suggested for seven days.
- A restaurant eaten at ranks lower for the next two lunches.
- Lunch and dinner on the same day never offer the same dish.

**Nothing eligible (question 23).** Nosh loosens its own rules in this order: bring back dishes shown in the past seven days; allow the same restaurant twice; accept looser taste matches.

- Food limits, the price limit and opening hours are never loosened by the system.
- If nothing is left, no notification is sent and the app says "Nothing nearby fits today", with what got in the way. If that was price, it offers a one-day increase, such as "Look up to $25, just today". It never offers to drop a food limit.

**Schema (rest of question 24).**

- A proposal replaced by the system is marked on the proposal itself, with the time and the reason, apart from `proposal_responses`.
- Dish proposals keep filling `proposals.place_id`. `proposals.cuisine_id` becomes nullable and stays empty for them, because a dish can have several cuisine tags.
- A dish proposal also stores the dish ID, so history survives when a purge deletes the offering (D057).
- Corrections to a dish experience are appended to a separate event table; the original row is not changed (Milestone 5).

### Alternatives rejected

- **A Google check of hours before each pick:** it works at pilot scale, but Google's hours cannot be stored and need attribution where shown. Reconsider if a tester reaches a closed restaurant.
- **Google ratings as the quality signal:** they cannot be stored (D034), and the owner can judge a small pilot area directly.
- **Keeping the 1 to 4 price scale:** it describes a whole restaurant, while menu lines carry a price per dish.

### Consequences

- Nosh will not know about a surprise closure during the pilot.
- `meal_schedules.price_ceiling` (1 to 4) is replaced by a dollar limit, `price_limit_cents` (D067). The app still needs its change.
- The published index needs stored opening hours per branch and the owner's yes or no per restaurant. Tables and a loader for both exist (D067); the facts still have to be gathered.
- The ranking weights that turn these rules into scores are set when the policy is built, and are versioned with it (D041).
- The owner's yes or no and the hand check of hours do not scale to a second area.

## D065 — Personal mode: Today, Map and You in the taste map design

- **Status:** Implemented 2026-12-23, for the personal build only (D051). The owner approved the design (D056) and asked for it in the real build. Every row under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet
- **Date:** 2026-12-23
- **Relates to:** implements the first part of D056; amends D052; keeps D037, D050, D051, D055 and D062

### Decision

- **The home screen has three tabs: Map, Today and You.** One camera moves over one map between them. Today opens first and does not need the map: if the map cannot load, the pick, Go and the settings still work.
- **Today** floods the screen with the dish's region color and shows a cut-out painting, the dish name with its flag, one line about it, the restaurant, its price and closing time. Slide (or tap) to go, swipe up (or tap) for another pick, up to three.
- **The rules behind the pick are unchanged:** ranking, history, the five-second undo, one week of rest and the reminder use the same code and the same stored data as the lunch ticket. Distance is not shown, because the data has none.
- **The map** shows 13 towns a day and turns over at 3 PM with Today. Only the last day's set is stored, under the new key `nosh.personal.map.v1`.
- **The old lunch ticket** stays in the repository, unused (`src/personal/legacy/`), until the new screen has proved itself on the phone.
- **Not redesigned yet** (onboarding and the after-lunch questions followed in D075): onboarding, the after-lunch questions, the full journal and the pick's details keep their old layout, in the new fonts and colors.

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | A dish's region comes from fixed word rules over its name, country and description, plus eight corrections by hand. Nobody has reviewed them |
| 2 | Each dish has a permanent spot, one of 14 laid out in the mockup, worked out from its ID. Dishes share spots, and two on one spot never show together, so today's second or third pick can be missing from the map |
| 3 | When the map's rules clash: today's first pick wins, then 13 towns, then an untried town in each region, then at most three changes a day. In the first days there can be more than one wild card and fewer than six tried towns |
| 4 | Dishes named in onboarding count as tried on the map |
| 5 | A road needs a likeness of at least 0.2, and one that would cross a third town is left out |
| 6 | The line under the name explains the dish until one lunch is logged, then says which enjoyed dish it eats like |
| 7 | Char and grill has its own Today colors, which the mockup did not have |
| 8 | After the third pick: "That's today's three", with See the three again and Not today |
| 9 | The lunch time is a small button beside the restaurant, opening a grid of times |
| 10 | While a pick is face down, the map does not mark today's picks |
| 11 | A painting that is new to the user has a "New to you" sticker; a familiar one has none |
| 12 | You shows the number of lunches, new dishes, countries and restaurants, not a taste title such as "The noodle loyalist". (D073: dishes tried in place of new dishes) |
| 13 | Long names on the map wrap to two lines or are cut; the town's card shows the whole name |
| 14 | On screens that cannot scroll, text grows by at most 15% with the phone's text size |

### Consequences

- 110 cut-out paintings (10.6 MB) and the fonts join the app. The old paintings stay too: the map and journal use them.
- A dish without a painting shows a pencil bowl.
- Changing the region rules or the spots moves towns the user already knows.
- After adding a painting, cut it out with `apps/mobile/scripts/cut_dishes.py`, then run `npm run gen-dish-images`.

## D066 — Personal mode: agent-approved San Mateo dishes in the lunch-pick data

- **Status:** Proposed 2026-12-24 by the agent, for the personal build only (D051). Implemented in the same change, after the owner asked for the approved dishes in the next TestFlight build
- **Date:** 2026-12-24
- **Relates to:** D034, D051, D054, D057, D062

### Decision

- **The lunch-pick build can take decisions** on dishes at restaurants (`--decisions`), made on a pull of delivery menus. An approved dish becomes an offering, a rejected one is left out, and every match nobody decided on stays as it was, with one exception. Without the option the build is unchanged.
- **A menu line is one dish.** Where the review gave a line to another dish, the earlier match of that line is dropped. The earlier dish goes too, unless the restaurant has another line for it. Names are compared by their words, without capitals, punctuation, item codes and, beside Latin words, any other script.
- **The decisions came from agent reviews, not from the owner by hand.** The app says that agents have reviewed only some matches. This publishes nothing: no server offering is approved by it (D057).
- **An approved dish shows the line that was reviewed:** the restaurant's own copy of it first, for wording and price, then the pull's, then the restaurant's other lines for the dish. So where the own menu words the line differently, the delivery price is shown. An own price from a side section counts too, but a side is not a lunch. Delivery prices can be higher than the restaurant's. A price of zero is shown as unknown. A line in the pull that costs over three times another line of the same name is taken for a tray, and shows the price of the cheapest one. A line that says it serves two or more gives no price, unless there is a smaller line.
- **D062's section rules apply only to the restaurant's own menu.** The pull's "section" lists option groups ("Choose a size / Extra sauce"), so those rules would drop real mains. In the pull, trays, half pans and children's portions are recognized by the line's name. An approved dish that the restaurant's own menu has only as a starter, a side or a dinner dish stays in the data but is not suggested for lunch; one found only in the pull is treated as lunch when the catalog says it is a main for lunch.
- **What no rule can find is corrected by hand** in a small private file (`--line-fixes`): another line to show for an approved dish, or that it is not a lunch there. The decisions themselves are not changed.
- **A restaurant keeps the name the phone already knows,** matched by address and name.

### Consequences

- 25 paintings were added, which makes 135. Most new dishes still have none and show the pencil bowl.
- The map's region rules (D065) are unchanged. Most of the new pizzas fall in Curry and comfort, beside Pizza Margherita, which was there already.
- A restaurant without opening hours is in the data but is never suggested.

## D067 — Dish onboarding and suggestions on the server: the choices behind the code

- **Status:** Implemented 2026-12-24; choices by the agent, awaiting the owner. What it lists as waiting for confirmed meals was built the same day (D068)
- **Date:** 2026-12-24
- **Relates to:** D032, D034, D036, D037, D041, D046, D057, D061, D063 and D064

### Decision

D063 and D064 say what to build. These are the choices made while building it. `ARCHITECTURE.md` has the tables and routes; `RECOMMENDATIONS.md` section 3.10 has the numbers.

**Suggestions**

1. **A named area, never a point.** A request with `area` (a pilot area) gives dishes, by `dish_v1`. One with `location` gives restaurants as before. Exactly one of them is sent. This does not settle the meal area (question 11).
2. **The meal moment** is now or the window's start, whichever is later, and never past the window's end. Opening hours, and the closing time on the card, are read in the meal schedule's time zone; the pilot assumes the restaurant's is the same. Question 26 (the scheduled eating time) stays open.
3. **No queue.** Each dish pick is ranked afresh from current data. Only POST replaces a pick that can no longer be eaten; GET never writes. POST also looks again when an earlier look found nothing.
4. **Three answered picks per meal.** A pick the system replaced does not count, but it counts as shown.
5. **Answering a pick that is no longer possible:** Go gets `409 proposal_stale`, and so does any answer to a pick already replaced. Another and Not today still work on one not yet replaced. Repeating an Another gives the pick that is open now, not one replaced since.
6. **Nothing copied from the menu.** Prices and menu wording are read live. After a purge the dish and restaurant stay in the history, without them.
7. **A one-meal price increase** applies to that session only.
8. **A meal removed from the schedule or turned off** picks nothing new, but its session can still be finished. POST returns the session as it is. Another ends it as `exhausted`, and Not today works as always. Go still checks the pick: a meal that is only turned off has the time and price limit to do so, and a removed one does not, so Go gets `409 proposal_stale`, again after a repeated POST. A price increase gets `422`. When the meal is back on, the session goes on.
9. **One dish pick at a time per user.** Lunch and dinner opened at the same moment cannot offer the same dish: every request that may pick first locks the user's profile row, then the meal's schedule row, then the session. Deleting the user's data takes the same lock first.

**Food limits**

10. **When in doubt, hide.** The catalog's facts and the reviewed menu lines are both checked against word lists, with a short list of false friends ("oyster mushroom"). Some harmless dishes are hidden: "vegetarian chicken", and kimchi for people who avoid fish or shellfish. The words are those of the cuisines common on US menus, in Latin letters, with short lists in Chinese and Korean. A burger is beef unless the words before it say otherwise ("turkey burger"). A claim such as "suitable for vegetarians" never lifts a limit. Cheese is not treated as meat, although some is made with animal rennet.
11. **Any line hides the dish.** If one reviewed menu line of an offering shows a limited food, the whole offering is hidden.
12. **Menu sections are not read.** The only current source fills `section` with the names of option groups ("Add extras"), which say nothing about what a dish contains. A source with real sections ("From the sea") would need them read.

**Restaurants and prices**

13. **Pilot facts come from CSV files** (`jobs/load_place_facts`): area, the owner's yes or no, hours, and dishes that are not a meal there. No answer yet does not block a restaurant; publishing is still the gate. Missing hours do block it. Nothing enforces the monthly check of hours; the job prints the dates.
14. **A purge can remove these facts.** They go when the purge removes the place, and are loaded again from the CSV files. Keeping the place for them would keep its provider name and address.
15. **The lowest reviewed price counts,** leaving out lines named as a children's portion, a tray or a pan. A dish with only such lines is not suggested. Below $4 or above $80 looks wrong, and the offering is held back for everyone.
16. **Holidays:** New Year's Day, Memorial Day, Independence Day, Labor Day, Thanksgiving and Christmas Day, on the day itself only.

**Ranking**

17. **Similarity** is the lunch-pick prototype's formula. 0.45 and above is familiar; 0.22 and above is adjacent. A near-copy of a loved dish is never "broader", and neither is a dish that shares a cuisine tag with one the user has tried. That second rule is stricter than D064's "three of the last five meals", and covers it.
18. **"The next two lunches"** after eating at a restaurant is read as the next two meals. Every third day with an Another on a dish starts a new 60-day rest.
19. **`price_ceiling` stays** in the schedule, accepted and unused, so the current app keeps working.

### Alternatives rejected

- **A stored queue, as for restaurants:** it would go stale during a meal, and would have to be rebuilt after a price increase.
- **Loosening all of Nosh's rules at once:** it would drop the taste match when bringing back a shown dish was enough.

### Consequences

- **Not built:** notifications (Milestone 6), and any screen that uses this. Confirmed meals and the pause after two people did not enjoy a dish were added by D068.
- Regions follow home countries, and chicken tikka masala is British. The cuisine rule in choice 17 keeps palak paneer from counting as far afield for someone who loves it.
- Dish frequencies are cached in the process. A fact changed with SQL affects them only after a restart, a new release or a change in the number of dishes.

## D068 — After-meal answers on the server: the choices behind the code

- **Status:** Implemented 2026-12-24; choices by the agent, awaiting the owner
- **Date:** 2026-12-24
- **Relates to:** D033, D036, D037, D038, D039, D044, D046, D048, D057, D061, D063, D064 and D067; open questions 13, 16 and 28

### Decision

D038 and D064 say what to build. These are the choices made while building it. `ARCHITECTURE.md` has the tables and routes.

**Answers**

1. **Three outcomes:** ate the pick, ate something else, did not go. Only a dish pick with a Go can be answered. The app decides when a meal is due; the server does not check the time.
2. **The first answer stays.** A repeat returns the stored meal, even if it says something else, so the app can safely send it again (D048). A change is a correction, with a key the app makes. The same goes for "did you enjoy it?", where skipping is an answer too.
3. **A correction is the whole answer again,** enjoyment included: null there means skipped. Correcting to "did not go" takes the meal back. One that changes nothing is stored too, so that a late repeat of its key cannot undo a newer correction.
4. **Something else** is a catalog dish or typed words. Typed words that are exactly one dish's name, or else exactly one dish's alias, ignoring case, become that dish. Other words stay as typed: spaces and curly apostrophes are tidied, and 120 characters is the most. If the dish turns out to be the pick, the outcome is "ate the pick".
5. **The dish list for "something else"** is what the restaurant has in the published index now, the paused ones included, because someone may have eaten one.
6. **Every meal is at the pick's restaurant,** also when the user ate something else.

**What is worked out from the answers**

7. **New** means: not pinned when the meal was first confirmed, and no meal confirmed earlier was the same dish. "Earlier" is the order of confirming, not of the meals. Dishes are the same by number after any merge, or by name, ignoring case, if one is in the user's own words. It is worked out each time, so a correction can change it for other meals too. Typed words are not matched again when the catalog gains a name for them.
8. **Pins.** The mark is made at the first answer. For a corrected dish it looks for a pin that is at least as old as that answer. A dish named earlier for the same meal keeps the mark it had. The server does not remember removed pins, so a pin that was removed before a correction to that dish does not count. Pin marks and outcomes are as they were when answered: merging two dishes later does not turn "something else" into "the pick".
9. **First pick** means that the user ate the pick, and no other pick of that meal was answered before it. A pick that the system replaced does not count against it. The counting rule for the pilot's measure stays open (question 28).
10. **The journal lists every answer,** "did not go" included, so that the app can offer to correct it. The order is by the day of the meal.

**What suggestions learn**

11. **No answer, or a skipped one, is neither liked nor disliked.** The dish still counts as eaten and tried.
12. **A dish in the user's own words** counts only for its restaurant, which ranks lower for two meals. It teaches nothing about taste.
13. **Two people pause a dish.** If the current answers of two different users say that they did not enjoy the same dish at the same restaurant, nobody gets it. An open pick of it is replaced as `unpublished`. `jobs/review_offerings` lists the paused dishes and how many people, never who, and lets one be suggested again. Only the time of that look is stored; it then takes two people's answers given after it to pause the dish again. A dish that is not paused cannot be resumed, so one person's answer is not wiped out by mistake.
14. **The pause follows the answers.** A changed answer, or a user who deletes their data, can lift it. If a menu change removes the offering and it comes back later, the owner's look is lost and old answers count again.

**Restaurant history**

15. **`POST /v1/visits` refuses a dish pick** (`422 dish_proposal`). Visits and place states are neither read nor written for a meal (D036).

### Alternatives rejected

- **Storing "new" and "first pick" with the meal:** a correction or a merge would leave them wrong.
- **Storing the pause:** it could disagree with the answers after a correction or a deletion.
- **Adding typed dishes to the catalog:** nobody would have checked them.

### Consequences

- **Not built:** rewards, cosmetics and the avatar (question 16, and whether a pin makes its country tried, D063); the change of the older restaurant services to one commit per request; the notice about an accepted dish that is no longer available; storing dine in, takeout or delivery (D050); notifications; and any app change. The app's stored and retried confirmation (D048) was not built either; it is since 2027-01-02 (D078).
- Meals go with product data and with the account. A purge of menus keeps them, because they hold no menu wording or price.
- The journal and every answer load all of the user's meals, because "new" depends on them. That is at most two meals a day.

## D069 — Personal mode: the lunch area, from the phone's location or picked by hand

- **Status:** Implemented 2026-12-25, for the personal build only (D051). Amended by D070: Today also uses the distance to each restaurant, and can pick across the area's border. D071 adds many areas and a search in the list. The owner asked for both ways ("let's do both for location"). Every row under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet
- **Date:** 2026-12-25
- **Relates to:** first use of D035's coarse meal area, as named areas; answers part of open question 11; keeps D010 (no background location) and D061 (no exact points); D068 is used by the server's after-meal answers

### Decision

- **Two ways to set it.** "Use my location" follows the phone while the app is open; or the user picks an area from a list. Refusing location leaves everything working.
- **The position never leaves the phone and is never stored.** The phone compares it with a bundled list of points and keeps only the area's name. (D070: it also works out the distance to each restaurant, in memory only.) No map service is asked. The server's dish suggestions already take an area's name and never a point.
- **Picks, passes and reminders use only the restaurants of the lunch area.** (D070: while the position is known, Today also uses those within 2 km across its border.) A lunch already chosen is not touched when the area changes.
- **Only areas with dishes can be picked.** Elsewhere, the app says that there are no dishes yet and names the area its picks come from.

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | One area per city or a few small neighbors; San Francisco, San Jose and Oakland are split into neighborhoods. Downtown San Mateo stays its own area. `areas.json` has them all, Sonoma, Napa and Solano included |
| 2 | An area is the nearest of a few points inside its real outline. In a check on random places, this names the right area about 96% of the time; mistakes are near borders |
| 3 | When the phone's own area has no dishes, one within 3 km that has some is used without a remark |
| 4 | Onboarding asks where lunch is before the dishes. iOS shows its question only after "Use my location" is tapped |
| 5 | A phone that was already set up stays on Downtown San Mateo, without location, until the user changes it in You |
| 6 | While following, the area is checked at launch and whenever the app comes to the front. A move shows one line under the tabs |
| 7 | If iOS stops allowing location, the last area stays and You says so |
| 8 | Passes count only within an area, so a move starts a fresh three |
| 9 | Reminders are planned for the last area the app knew; it cannot notice a move while closed |

### Consequences

- The app gains `expo-location` and one iOS permission text, so it needs a new build. It asks for location only while the app is in use, never in the background; the iOS prompt lets the user turn Precise off, and then the app asks them to pick an area.
- Restaurants in the bundled data may carry an `area`; one without is in downtown San Mateo. The areas with dishes are those in the data file of the build (D071).
- Area names must match the server's. When the app switches to the server, the list of areas with dishes should come from it.
- The privacy policy must mention location use before outside testers.

## D070 — Personal mode: picks by walking distance, worked out on the phone

- **Status:** Implemented 2026-12-25, for the personal build only (D051). The owner approved the idea: measure on the phone, favor places within a walk, show the walk on the card, and look across area borders. Every number and rule under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet
- **Date:** 2026-12-25
- **Relates to:** amends D069 (which restaurants Today uses, and what is worked out from the position); keeps D010 (no background location), D052 and D055 (a pick shown, or named by a reminder that has come, leads) and D061

### Decision

- **While "Use my location" is on, the phone works out how far each restaurant is.** The position is still never stored and never leaves the phone. The distances exist in memory only: they are not in storage, settings, events, notifications or logs.
- **Today favors a short walk and shows it,** such as "$18 · till 3:00 · 6 min walk". It can also pick a restaurant across the area's border when that is close by.
- **Everything else is as in D069:** an area picked by hand, a lunch that is tomorrow, and location off or refused have no distance, no walking time and the same order as before.
- **Reminders are planned without distance,** because the phone cannot know where the user will be.
- **The pick on screen does not change.** A position that comes later only reorders the picks not shown yet. The exception is a pick shown before the day of its lunch (default 10).

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | A walk is the straight line × 1.3 at 4.8 km an hour, rounded up to a minute |
| 2 | The score is unchanged up to 10 minutes, falls in a straight line to half at 30, and stays there. A place without an exact point gets × 0.8. Equal scores: not shown recently first, then the nearer one |
| 3 | A restaurant in another area counts within 2 km in a straight line. Go saves the city of the restaurant's own area |
| 4 | Of two restaurants with one name, only the nearer counts, except that the branch already on screen, or the one a reminder meant, stays |
| 5 | Over 30 minutes the card says miles; over 5 km, nothing. The pick's details say "About a 6 minute walk", because it is an estimate |
| 6 | Distances need a position that is exact to 200 m and, when it is a stored one, at most 2 minutes old. A worse one still names the area, by D069's limits |
| 7 | Distances are forgotten when location is turned off or refused, when the area is picked by hand, on Erase, when a newer position is too rough for them, and after 30 minutes without a new look |
| 8 | When the app comes to the front and this lunch has no pick yet, Today waits for the position for up to 2.5 seconds ("One moment"). It does not wait when a pick was shown for this lunch on its own day or its reminder has come, or after Go or Not today |
| 9 | A pick already shown at a restaurant just across the border stays available for that lunch without a position, and the lunch's reminder names it. (D071: until the phone knows it is more than 3 km away) |
| 10 | After 3 PM Today shows tomorrow's pick, chosen without distance. While the app follows the phone, that pick may change once the day has come and distances are known: Today then picks by distance, and a reminder still ahead names the new pick. Go, Not today, passes and a reminder that has already come stay as they are. "See the three again" brings back the same three, also those passed the evening before. The app keeps a list of these early picks on the phone until the next evening's list takes its place; it holds dish numbers and restaurant names, never a distance |

### Consequences

- Restaurants in the bundled data may carry `at`, the point of their own street address. `apps/mobile/scripts/add_places.py` writes it from a private file. Until that has run, no walking time shows and the order does not change.
- Reminders name a pick for each coming lunch in advance. Once a reminder has come, its pick leads Today (D052). Before that, with distances known, Today picks by distance, and the reminder then names the pick that was on screen.
- The app remembers which branch was on screen only while it runs. After a restart, a pick at a chain can show another branch of the same name.
- The iOS permission text changed, so it needs a new build.

## D071 — Personal mode: many areas in one data file

- **Status:** Implemented 2026-12-25, for the personal build only (D051). The owner asked for all the Bay Area counties we have, not only downtown San Mateo. Every number and rule under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet, and no build has the larger data yet
- **Date:** 2026-12-25
- **Relates to:** builds on D069 (areas) and D070 (distance), and amends D070's default 9; keeps D010, D052 and D055

### Decision

- **The app takes one data file with many areas.** It is sized for up to 4,000 restaurants in 75 areas with 2,500 dishes. Files made before this still load and behave as before.
- **The data can say which areas are ready.** Only those can be picked. A restaurant in another area can still be picked across a border (D070).
- **Independent places come before chains.** The data marks a chain; without marks nothing changes.
- **A long list of areas can be searched,** by area, city or county.
- **The sources are named in You,** when the data lists them.

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | A chain's dishes count × 0.4, so a chain is picked mostly where no independent place fits reasonably. With equal scores an independent place goes first, also before a nearer chain |
| 2 | With more than 12 areas, the list has a search field and shows the area in use on top. With 12 or fewer it is as before |
| 3 | A search ignores case, accents and punctuation. When it matches a city that neither the area's name nor its heading says, the row shows that city. Areas with the words in their own name come first |
| 4 | A pick or pass made in an area the phone has since left stops counting once the phone knows that the restaurant is more than 3 km away in a straight line. Until then it stays, as in D070. The same goes for a pick that a reminder has named |
| 5 | After a move, the day's map drops untried dishes that the new area does not serve and fills their places. Dishes you have tried stay |
| 6 | Picks and passes are still kept by dish and restaurant name. A dish passed at a chain therefore stays passed at another branch of it, also in another area, for that lunch. Go saves the address of the branch on screen. |

### Consequences

- Some opening hours come from OpenStreetMap, under the Open Database License. You shows its credit with a working link. Before outside testers, check whether the license also requires sharing the table of hours.
- An address in the data names its town when that is not the first one of its area ("…, Millbrae, CA"), so that directions go to the right town.
- The data file's new fields are `ready` (area IDs), `credits` (lines of text) and, on a restaurant, `chain: true`. All are optional.
- Roads between dishes are looked up when needed, not all at launch, and the pick in front is found without sorting every candidate. The picks and the map come out the same.
- The app keeps in memory which restaurants the phone has left behind, until the next exact position, an area picked by hand, or Erase. Like the distances, it is never saved. After a restart, passes from the area just left count again until the phone has said where it is.
- A larger file makes the app larger and its first start slower. How much can only be measured on an iPhone.

## D072 — Picks near the user: the server offers, the phone chooses

- **Status:** Implemented on the server 2026-12-25; choices by the agent, awaiting the owner. The app does not use it yet
- **Date:** 2026-12-25
- **Relates to:** D034, D037, D057, D061, D064, D067 and D068; open questions 11 and 26. D069 and D070 (personal mode) are the same idea on the phone alone

### Decision

**The position never leaves the phone.** The phone sends an area's name. The server answers with a list of dishes, each with its restaurant's point. The phone measures the way to each and sends back the one it wants. The chosen restaurant hints at where the user is, and the server stores it with the pick, as it does for every pick.

**Areas**

1. **The list ships with the server** (`app/places/areas.json`), made from the app's list by `jobs/build_area_list`. Ids are permanent; the job refuses a list that lost one.
2. **Two areas are neighbors** when the center of either is within 7 km of one of the other's points: the app's 5 km around an area, plus 2 km from the phone. From center to center, about a third of the areas would have no neighbor although they touch one. So the list keeps the app's points beside the center.
3. **`GET /v1/areas`** lists areas with a dish for lunch at a place with hours. `ready` means at least 8 such places and 15 different mains.

**Options**

4. **`POST /v1/suggestion-options`** only reads. It returns what the next pick could be: one kind, one loosening step, best first, at most 60. The first is what the server would pick by itself. Both come from one function, `rank()`.
5. **Neighbors add places, they do not steer.** The area itself decides the kind and how far Nosh's rules loosen. Only when it has nothing do the areas around decide.
6. **The area itself keeps up to half of the 60.** Otherwise the many places around could push out all that are close by.
7. **Only places marked `exact_point` get a point,** and only those are offered from a neighboring area.
8. **While a pick is open the list is empty,** unless opening the session again would replace that pick. `after_another` asks for what could follow an Another on the open pick; without it the phone could never know the options for its second and third pick, because Another changes the kind.

**The choice**

9. **`offering_id` is a wish.** It is used if it is among the options at that moment (nearby places included, and also past the 60 listed). If not, the server takes its own first choice in the area itself. Only Another may carry one.
10. **Replays ignore it.** An open pick stays, and a repeated Another gives what is open now, as before.
11. **A pick may be in the session's area or a neighbor of it.** It is checked like any other. Taking the `exact_point` mark away does not replace it.

**Moving**

12. **A POST with another area moves the session,** until Go or Not today. An open pick that is neither in the new area nor in a neighbor is replaced, with the reason `area_changed`. Answered picks still count toward three. While the meal is off, nothing moves. An area without restaurants gets `422`, also when the session exists; before, a repeated POST ignored the area.

**Ranking (`dish_v2`)**

13. **A chain's score counts 0.7.** Independent restaurants come first, and a chain still fills in. The mark comes from the place facts. It does not count against the least score of a kind.

**The next lunch**

14. **Any date is accepted ahead of time** if the meal is on and the date is one of its active days. So the app can open tomorrow's lunch from 3 PM, and Monday's on Friday. Nothing had to change. The pick is checked against the hours of the lunch's own day, at the window's start.

**A higher price** (added after the first review)

15. **A price raise may carry an `offering_id`,** by the same rules as opening a session. With `price_limit_cents`, the options list what a raise to that amount would give, and refuse the amounts that a raise refuses. An open pick stays, so then the list is empty.

**The evening pick** (added after the first review)

16. **A pick made before the day of its meal may give way on that day.** It was chosen without knowing where the user would be. The app sends `repick` with an `offering_id`. It works only on the day of the meal, in the schedule's time zone, for a pick made on an earlier day, while nothing in the session was answered. Without a valid choice the pick stays.
17. **The options with `repick` leave the open pick out of the count.** The list is made afresh, so the pick is in it only while its kind still has its turn. `repick` and `after_another` together get `422`.
18. **The old pick counts as never shown.** Its reason is `closer_pick`. It does not count toward three, does not halve the dish's score for seven days, and does not affect the kind of the next pick. This is an exception to choice 4 of D067. It keeps its sequence number, so the new pick has the next one. The reason is `closer_pick` also when the old pick could no longer be eaten or the session moved, so that the options and the choice agree.
19. **A repeat changes nothing,** because the new pick was made on the day itself. Choosing the same offering changes nothing either.

### Alternatives rejected

- **Sending the position, or distances, to the server:** it would hold where people are.
- **Sending the whole area to the phone to rank there:** two rankings to keep the same, and taste history would have to go along.
- **An error for a choice that is gone:** the user would wait for a second request to get lunch.

### Consequences

- The place facts file gains `exact_point` and `chain`. Without them no place has a point, and nothing from a neighboring area is offered.
- The server's list must be made again when the app's list changes.
- San Francisco with every place around it is the largest list. On invented data of the full size (5,000 places, 75,000 published dishes) it took about 4 seconds and 160 MB, and five at once 270 MB, more than the server's 256 MB. Look at this again before that much is published.

## D073 — Personal mode: small fixes after the review of 25 December

- **Status:** Implemented 2026-12-25, for the personal build only (D051). Every row under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet
- **Date:** 2026-12-25
- **Relates to:** amends D052 (the reminder's last sentence), D065 (its default 12) and D075 (its defaults 1 and 4); keeps D037, D038, D055 and D070

### Decision

- **A lunch can be answered from the start of its own day, not before.** After 3 PM the app shows tomorrow's pick, and "I'm back" let the user log it as eaten the evening before, for good. The button, the pill for an unanswered lunch and links now wait for the day, and the event log itself refuses an answer while the lunch's day is still ahead.
- **You lists every loved dish,** pinned or enjoyed at lunch, and each can be removed. The lunches stay in the journal.
- **"Dishes tried" and countries are counted one way,** by the same code, on the after-lunch map and in You.
- **A question left open closes when its day ends,** and records nothing.
- **A name on the map can be tapped wherever the map puts it.**

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | A lunch can be answered at any time on its own day, by the phone's calendar, and on any later day. The time chosen for the pick does not matter, so someone who eats early need not wait |
| 2 | The evening before, a line stands in place of "I'm back": "Tomorrow, after lunch, tell Nosh how it went." A link to such a lunch opens Today |
| 3 | A lunch already logged too early stays as it was recorded. "Did you enjoy it?" waits for its day too |
| 4 | Removing a dish enjoyed at lunch adds an event (`unlove`) and changes no earlier one. For the ranking the dish then counts as tried, not as loved. Enjoying it at a later lunch puts it back. Removing a pinned dish unpins it, as "Change pinned dishes" does. There is no question before removing |
| 5 | The list is called "Dishes you love", like the line after lunch. Dishes from lunches say "Enjoyed at lunch". The button below it is now "Change pinned dishes", because it opens only the pins |
| 6 | "Dishes tried" counts every dish eaten or loved, once: pinned dishes too, as on the map. You shows it in place of "new dishes". The journal still says how many were new |
| 7 | The reminder ends with "Open Nosh and slide to go." Its title and the rest are unchanged |
| 8 | An open question closes at 3 PM and at midnight, or when the app is next opened after that. The pill then asks about the lunch, and a half-typed dish is kept until the app closes. If only "Did you enjoy it?" was open, the pill asks that, until the app closes |
| 9 | A name's tap area grows to 44 points where no other name or town is in the way |

### Consequences

- `unlove` is a new event type in the existing log (`nosh.personal.events.v1`): the lunch window, the dish and the time. There is no new storage key and nothing to migrate. An older build ignores the event, so there the dish is loved again.
- A dish both pinned and enjoyed at lunch leaves the list only when it is removed there. Unpinning it alone leaves it as enjoyed.

## D074 — The taste map app with an account: picks, history and settings from the server

- **Status:** Implemented 2026-12-25 behind a build setting that is off by default. The owner asked to connect the app to the server. Every choice under "Defaults" was made by the agent and awaits the owner. Checked against the real API on a developer's machine with invented data, in a browser. It has not run on an iPhone, no build has been made, and it has not talked to the deployed server
- **Date:** 2026-12-25
- **Relates to:** gives D051's app the server's dish loop (D063, D064, D067, D068, D072); keeps D037 (what an answer means), D061 (deletion), D065 (the home screen), D069 and D070 (location and walking distance), and D073 except as the table says

### Decision

- **One setting, `EXPO_PUBLIC_NOSH_SOURCE=server`, with `EXPO_PUBLIC_NOSH_MODE=personal`.** Without it, the app works as before: everything on the phone, no account.
- **The same screens for both.** One file, `src/personal/source.ts`, chooses between the phone's hooks and the server's. The screens do not know which one they have.
- **The position never leaves the phone.** The server lists what it could pick in and around the lunch area; the phone chooses by distance and names its choice (D072). The server learns the area and the chosen restaurant, and the chosen restaurant hints at where the user is.
- **A phone already in use moves in.** Its owner signs in and answers two questions, food limits and price. The pinned and enjoyed dishes and the lunch time go to the account. The old journal stays on the phone, readable below the account's, and is not sent.
- **Signing out, erasing the data and deleting the account are in You.** Erasing removes the server's data first, then the phone's. The same account can then start over.

### What differs from the version on the phone

| On the phone | With the server |
|---|---|
| No account | Sign-in with a code by email |
| Three picks are known at once: the next one is named, and passed ones can be seen again | One pick at a time. Another and Not today are final once they are saved |
| Works fully offline | Shows the last pick offline. Go, Another and Not today need a connection. An answer after lunch is kept on the phone and sent later (since D078, 2027-01-02; before, it needed a connection too) |
| The lunch time can be changed for one day | One lunch time for every day, in You |
| Reminders name the pick of each coming day | Only the next lunch's pick can be named, once it exists. Later days get general words |
| No price limit or food limits | Both; when only the price is in the way, one button raises it for one lunch |
| Pins from the dishes of the area | Pins from well-known dishes, and a search in the whole catalog |
| Every loved dish can be removed (D073) | Only pinned ones. The server cannot take back that a dish was enjoyed at lunch, so those have no button |

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | Not today waits five seconds before it is sent, as Go does, so that it can be undone |
| 2 | A pick opened before the day of its lunch gives way to a closer one under D070's rules: position known, not yet on screen that day, reminder not yet come |
| 3 | A pick the server takes back is replaced with the line "That pick is gone. Here's another." |
| 4 | Without a connection the user stays signed in, and the app says that there is no connection. An account that moved in on this phone opens with its last pick |
| 5 | The phone keeps the last lunch, the list of ready areas, the number of the last user and the numbers of the accounts that moved in. Signing out removes the lunch and the reminders. Since D078 it also keeps answers that were not sent yet, for the account they belong to |
| 6 | The old journal on the phone shows only for the account that moved in first. A second account on the same phone starts from nothing |
| 7 | A new phone of an account that is set up asks only where lunch is |
| 8 | Way out after Go (dine in, takeout, delivery) is remembered on the phone only: the server does not keep it |
| 9 | The preview of onboarding under Developer is hidden: it has no account to show |
| 10 | The app itself keeps to D073's rule that no lunch is answered before its own day. The server does not check it |
| 11 | Signing out waits at most four seconds for the network, then removes the sign-in from this phone |

### Consequences

- Before a build for others, the EAS project needs the API address, the Supabase address and publishable key, and the privacy policy address. The build stops when one is missing. Nothing of it is in the repository.
- The question iOS asks about location still says that only the area's name is kept. That stays true on the phone; the owner may want it to mention the server too.
- The server can correct an after-lunch answer, but the app has no screen for it yet.

## D075 — Personal mode: onboarding and after lunch in the taste map design

- **Status:** Implemented 2026-12-24, for the personal build only (D051). The owner approved the design (D056) and asked for these parts in the TestFlight build. Every row under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet
- **Date:** 2026-12-24
- **Relates to:** implements the next part of D056; amends D065 (its "Not redesigned yet" list and the rule that the map stays put within a day); keeps D037, D038, D050, D051, D055, D062 and D066

This was D067 on the app branch until 2026-12-26, when the branch met the server's own D067. Older commit messages and builds call it D067.

### Decision

- **Onboarding** has four steps: welcome, pin the dishes you love, the weekday nudge, and the first pick, reached by a flight over the map. "Change dishes" in You opens the pin step alone.
- **After lunch** happens on the home screen, not on a separate one: "On your way" (dine in, takeout, delivery, and "I'm back"), "Did you eat it?", "Did you enjoy it?", then the map pulls back and the new town turns to color. The reminder pill for an unanswered lunch opens the same questions.
- **What is recorded is unchanged:** the same events with the same IDs, the same settings and the same five-second undo. Tests drive the old and the new screens and compare what they store.
- **Replay onboarding,** in You under Developer, shows the whole flow on storage in memory. It saves nothing and schedules no reminder. It exists only in builds with `EXPO_PUBLIC_NOSH_MAP_TEST=1`.
- **Not redesigned yet:** the full journal and the pick's details.

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | A half-typed answer to "What did you eat?" is kept until the app closes. (D073: the question itself closes when its day ends.) Tapping a reminder while changing pinned dishes drops unsaved changes, as before |
| 2 | Dine in, Takeout and Delivery wait until the five seconds to undo are over, because Go is not saved before that |
| 3 | "On your way" shows the restaurant, time, address and price, and no walking time, because the data has none. A pick for the next day says "Set for tomorrow" |
| 4 | On the after-lunch map, "dishes tried" and countries count pinned dishes as well as eaten ones; You still counts lunches only (D073: You counts the same way). A typed dish that Nosh does not know counts once, with no country and no town |
| 5 | The titles after lunch are "New to you!", "Now you know", "Good lunch" and "Fair enough". "Opens a road" shows only when the likeness data supports it. The first answer is final: there is no "Change answer" |
| 6 | The line about the next pick says it appears after 3 PM, and adds the nudge's day and time when it is on |
| 7 | A dish just eaten joins today's map at once in place of another town, unless today's first pick holds its spot |
| 8 | The reminder pill stays under the tabs; the mockup had it above the sheet |
| 9 | Pinning offers 40 dishes, painted ones first, then the most familiar; search looks at dish names only. At least one pin is needed the first time, none when changing them |
| 10 | The small map while pinning shows 14 towns. A second dish on a taken spot borrows a free one in its region, so its place on the home map can differ |
| 11 | "Not now" keeps the nudge's time and leaves it off. Its days are plain text, Monday to Friday |
| 12 | The first pick lands face up, and says which pinned dish it eats like, even before the first lunch |
| 13 | The back arrow while changing pinned dishes leaves without saving |
| 14 | In the replay the first pick can only be looked at, and "Finish preview" ends it |

### Consequences

- An address that opened the old after-lunch screen (`/personal/confirm`) now opens the questions on the home screen.
- If the map cannot load, the questions and onboarding still work, without it.
- An after-lunch answer is ignored for the first 0.4 seconds after its question appears. Answers are final and each question's buttons take the place of the last one's, so the second half of a double tap could otherwise record an answer nobody gave.

## D076 — Menus have no time limit unless their source sets one

- **Status:** Implemented 2026-12-26 (migration `0013`), and on the live server since 2026-12-26: the owner ran the publish script at 11:33 PM PT
- **Date:** 2026-12-26
- **Relates to:** amends D034 (every provider item had an expiry) and D057, row 2; keeps D042 and the purge by source

### Context

The menu loader gave every menu 30 days, a placeholder until a licence stated a term. No source has stated one. The live server's dishes would have stopped being suggested around 2027-01-21, although nothing had changed at the restaurants. The owner decided to remove the limit.

### Decision

- A stored menu is used until a newer pull of that restaurant replaces it, or until its source or restaurant is purged. Its age never withdraws a dish.
- `menu_items.expires_at` may be empty, which means no limit. Migration `0013` clears the placeholder on every stored line.
- The loader's `--expires-after-days` stays, without a default, for a source whose terms set a limit. Such a menu still leaves the index when it expires (D057, row 2).
- The source and retrieval date are still stored with every line, and one source can still be removed on its own.

### Consequences

A dish that a restaurant has dropped, or a price it has changed, stays in Nosh until the next pull. Nothing asks for that pull: when to pull again is not decided. A restaurant missing from a newer pull keeps its old menu, and the loader lists it.

Server code older than this change treats an empty expiry as expired and suggests no dishes on the new schema. So a rollback of the code alone, past this change, empties the index: fix forward instead.

## D077 — Personal mode: a different direction each day, a question after lunch, and limits

This was D076 on the app branch until 2026-12-27; `main` had given that number to the menu time limit first. Commit messages before that date use the old number.

- **Status:** Implemented 2026-12-26, for the personal build only (D051). The owner asked for picks that go "in a different direction day to day" and approved the afternoon check-in, the holiday note and the two limits. Every number and rule under "Defaults" was chosen by the agent and awaits the owner. It has not run on an iPhone yet
- **Date:** 2026-12-26
- **Relates to:** amends D055 (what rests) and D062 (holiday hours); follows D063 and D064 for the limits and the 2:2:1 mix; keeps D037, D041, D070, D071 and D073

### Context

A dish was scored by its best likeness to any loved dish, so the nearest cousins of one loved dish won every day. With pho, tonkotsu ramen and chicken tikka masala loved, Monday to Thursday brought four versions of one curry, and the three picks of one lunch were versions of it too. Over 20 weekdays in each of the 73 areas (1,460 lunches), 64% of first picks were close cousins of one from the two lunches before, and 57% were at the same restaurant as one of them.

### Decision

- **Each lunch has a kind.** Familiar: a loved dish, or one very much like it. Adjacent: a step away. Broader: like none of them, but well known. Monday to Friday always has two, two and one.
- **Each lunch leans on one loved dish,** the one not leaned on for longest. Dishes near the others are still possible, but come second.
- **What the last lunches had rests:** close cousins of dishes shown or eaten, and the restaurants of first picks, reminders, Go and meals eaten.
- **Another moves on:** to the next kind and the next loved dish, away from cousins of the passed dish, its region on the map and its restaurant.
- **Every rule is a multiplier.** None removes a dish, so a small area still has a pick. Walking distance, chains, opening hours and the lunch-main rules are unchanged. The ranking stays pure, with no model call. It uses the date and the history already kept.
- **The words are true of the dish,** whatever kind the day asked for: "Eats like your pho", "A step from your ramen", "Something further out".
- **An hour after a lunch the user slid to go for, one notification asks whether they ate it.** A tap opens that question. An answer takes the notification away.
- **On major holidays, Today says "Holiday hours may differ. Call first."** The nudge still comes.
- **You has two new settings: "Anything you don't eat?" and "Most a dish may cost".** Both are off until chosen. They are applied before anything is ranked, planned or drawn, so no rule brings a dish back.

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | Likeness of 0.4 and more is familiar, 0.2 to 0.4 adjacent, less is broader. The map draws its roads from 0.2 too. Close cousins are 0.3 and more. In the Bay Area data a well-known dish has about 4 dishes from 0.4 and about 11 from 0.3 (medians) |
| 2 | A two-week plan, so that the broader pick is not always on the same day: familiar, adjacent, broader, familiar, adjacent; then adjacent, familiar, adjacent, broader, familiar. Weekends have adjacent and familiar picks |
| 3 | The very first pick is familiar, and nothing broader comes before the third lunch. With no lunch in the past week and no answers, this starts again |
| 4 | Another kind counts × 0.35, and a dish not near the day's loved dish × 0.5 |
| 5 | Cousins and restaurants count × 0.2 for two lunch days and × 0.6 on the third. Friday to Monday is one lunch day. The same dish counts × 0.4 for five lunch days, on top of the half of D055 |
| 6 | After Another: cousins of the passed dishes × 0.1, their map regions × 0.6, their restaurants × 0.3 (it was × 0.8) |
| 7 | Within a kind, the more alike dish leads a little, a loved dish itself comes after its cousins, and a number from the date changes the order from day to day |
| 8 | A broader pick counts fully at familiarity 1, × 0.8 at 2, × 0.35 at 3, and × 0.15 beyond. "Well known" is the catalog's guess, so the card does not say "popular nearby" |
| 9 | With no loved dishes there are no kinds; the best known dishes take turns under the same rests |
| 10 | The check-in comes 60 minutes after the lunch time chosen for the pick, on that lunch's own day only. It says "How was lunch?" and "Did you eat the lamb tikka masala? Tap to tell Nosh." It is scheduled from the slide on, because the user may leave for a maps app before the five seconds to undo are over; Undo cancels it |
| 11 | It has its own switch in You, "Ask how lunch was", on by default. It works with the nudge off, but only while iOS already allows notifications: Nosh never asks for permission because of it |
| 12 | An unanswered lunch is offered on Today for seven days. After that it stays in the history without an answer |
| 13 | The holidays are New Year's Day, Memorial Day, Independence Day, Labor Day, Thanksgiving, Christmas Eve, Christmas Day and New Year's Eve. Days off moved to a Monday are not included |
| 14 | A price limit is $15, $20, $25 or any price, and goes by the first price on the menu line. A dish without a listed price is left out while a limit is set, as D064 says |
| 15 | The food limits use the server's rule (D063), written into the data file by `prototypes/lunch-pick/add_limits.py`. You offers only limits the file has marks for. If one was chosen and a later file has no marks, there are no picks, and You says why |
| 16 | When limits leave nothing, Today names them and offers no way round. No reminder comes for such a lunch |
| 17 | The limits also apply to the map's dishes to try and to the dishes offered for pinning. What was eaten can still be logged, whatever it was |

### Consequences

- In the same 1,460 simulated lunches, 2 first picks were a cousin of one from the two lunches before, 30 were at the same restaurant, and no lunch had two cousins among its three.
- With one loved dish or few restaurants, the mix has fewer familiar picks than 2:2:1, because cousins rest. In the nine-county data (80 areas, two loved sets, 10 weekdays each), downtown San Mateo and the other large areas kept close to the plan; in areas with under 60 dishes well over half of the first picks were broader.
- Food facts are generated and unreviewed, and the rule hides too much rather than too little: "Pork" also hides cheeseburgers, because a patty does not say its meat. "Meat and fish" leaves 27 lunch dishes in downtown San Mateo out of 287 in the nine-county data. With a $15 limit as well, 30 of the 80 areas have a weekday with fewer than three picks, and 6 have one with none. You says that Nosh guesses, and makes no promise about allergies.
- **The data files made so far have no food marks.** Until `add_limits.py` has run on the file, a build shows only the price limit.
- New in the settings on the phone: `askAfter` and `limits`. There is no new storage key and no new event.
- A slide whose undo ran out while iOS had stopped the app is recorded as Go on return, also when that lunch is over by then.
- With an account (D074), the server's own rules apply. None of this changes them.

## D078 — An after-lunch answer waits on the phone until the server has it

- **Status:** Implemented 2027-01-02, in the app's server source only (D074), which is off by default; choices by the agent, awaiting the owner. Checked with tests, and once in a browser, against a small stand-in server. It has not run on an iPhone or against the real API
- **Date:** 2027-01-02
- **Relates to:** carries out the phone part of D048; amends D074 (the row "Works fully offline"); relies on D068 (the first answer stays); keeps D037, D038, D072 and D073

### Decision

- **"Did you eat it?" and "Did you enjoy it?" are written on the phone before they are sent,** and removed only when the server has taken them. Until then Nosh sends them again. "Did you enjoy it?" is part of the same answer, also when it is skipped.
- **Nothing else is kept.** Go, Another, Not today, settings and corrections still fail visibly, and the user tries again (D048).
- **The screen moves on at once.** It shows the answer, and says that it is saved on this phone, not in the account.
- **Sending twice does no harm.** The server keeps the first answer for each pick (D068). The phone therefore needs no key of its own: the pick's number is the key.

### Defaults (the agent's choices, awaiting the owner)

| # | Choice |
|---|---|
| 1 | One entry for each lunch: the answer, the meal once the server has it, and the enjoyment. The enjoyment is sent only after the answer was taken, because it needs the meal's number |
| 2 | The line "Saved on this phone until Nosh can send it." shows once a try has failed or has taken 1.5 seconds, so that it does not flash when all is well. In the journal the lunch has the mark "Not sent yet" |
| 3 | What only the server knows is not guessed: whether the dish was new, whether it was the first pick, and which dish typed words name. Until then the screen after lunch says "Good lunch" or "Fair enough" and that the dish is in the journal. When the account's lunches are not loaded, nothing is counted |
| 4 | It tries again when the app starts, when it comes back to the front, after a new answer, when a browser says that it is online again, and soon after any other request has worked. Otherwise it waits 15 seconds, 30 seconds, 1, 2, 5 and then always 10 minutes, and only while the app is open. There is no background work and no new package |
| 5 | No connection, no answer in time, an error of the server (5xx), too many requests, or a sign-in that has run out: the answer stays. So does a 4xx without one of Nosh's own error codes, because something between the phone and the server may have sent it |
| 6 | Any other refusal with a code of Nosh's (`not_found`, `forbidden`, `validation_error` and so on) is final. The entry goes, the lists are loaded again, and one message says that the answer was not saved |
| 7 | If another phone answered first, the server's answer shows. An enjoyment that was about another dish is not sent, and "Did you enjoy it?" is open again for the dish that the server has: in the questions, if they are still on screen, and on Today for that day's lunch. An earlier lunch then has no button for it, so its enjoyment stays unanswered. The server says whether this request made the meal (201) or one was there already (200). After 201 the enjoyment is always sent, also when typed words became a catalog dish. After 200 it was another phone, or an earlier try of this one whose reply was lost or was broken off by signing out; then the two are compared, and typed words count as the same dish only when they are its name. So after a lost reply, an enjoyment of a dish typed under another name is not sent. Nor is one after a 200 when the catalog has merged the dish into another since: dishes are compared by number, and the phone does not know the new one |
| 8 | An entry belongs to one account and goes out only with that account's sign-in. Signing out, and the start of "Erase my data" or "Delete my account", break off the request under way and its repeats, and no new one begins. A request that has already left the phone may still arrive; its answer stays on the phone and, after signing in again or an erase that failed, is sent once more, which does no harm. Signing out keeps it, which adds to D074's default 5, and the question before signing out says so. "Erase my data" and "Delete my account" remove that account's entries; another account's stay |
| 9 | If the phone cannot write the answer down, the question stays and a message says that it was not saved |
| 10 | The phone also remembers each Go given on it (the pick's number and what the card showed) until that lunch's day ends (it is used no more after midnight, and removed when the app next runs for that account), so that the lunch can be answered after a start without a connection. This includes the time after 3 PM, when Today already shows tomorrow's lunch. Lists that the server sends later go first. Signing out and erasing remove it |
| 11 | D073's rule is checked when the answer is given: no lunch before its own day. So is a typed dish name that the server never takes (over 120 characters, or with control characters): a message says so, and nothing is kept |

### Alternatives rejected

- **A general queue for every change:** D048 already says no.
- **Waiting for the server before the next question:** in a restaurant without a signal the user would stand still after the first one.
- **A package that reports the connection:** it does not say whether Nosh's server can be reached, and trying does.

### Consequences

- New on the phone: `nosh.server.answers.v1`, by account number. An entry has the dish, the restaurant and what the card showed at Go. It has no position, distance, token or email address. Also new is `nosh.server.goes.v1`, for the last signed-in account: the Go of today and of tomorrow, with the same kind of content.
- The server needed no change: each of its meal requests already commits once. The change of the older services to one commit per request (D038) is still not built, and neither are rewards.
- An answer can wait for a long time if the app is not opened. Until it is sent, the account, other phones and the next picks do not know of it.
- After a start without a connection, only today's lunch can be answered for the first time, until midnight, and only if Go was given on this phone. Earlier lunches come from the server.

## D079 — No exact distances on the server, and pilot data deleted 90 days after the pilot

- **Status:** Proposed by the agent on the owner's delegation and implemented 2027-01-02 (migrations `0014` and `0015`). Every choice under "Choices" is the agent's and awaits the owner. Not on the live server. No end date of the pilot is set, so nothing is scheduled for deletion, and no run has been made against a real sign-in project
- **Date:** 2027-01-02
- **Relates to:** settles D061, choice 5; amends how D022 and D017 treat the location of a restaurant suggestion; keeps D009, D035 (the meal area) and D072 (dishes: no position reaches the server). D078 is the decision of PR 47

### Context

Two gaps were left between what the server does and what Nosh is to promise outside testers.

- **Distances.** A session opened with a `location` suggests restaurants. The point itself was never stored, but the exact distance to each suggested restaurant was, and the stored distance score and total score held the same distance in another form. A few distances to known places give the point.
- **Keeping data.** The draft privacy policy, which is not published, says that data is kept until the person deletes it, or until 90 days after the pilot ends. Nothing did the second half.

### Decision

**Distances.**

- The server replaces the point with the centre of a fixed grid cell before it does anything else. Which restaurants are near, the distances, the scores and the order all come from that centre, so two people in one cell leave the same traces.
- It stores no distance. `distance_meters` stays in the API's answer, always null, so that older apps can read it. The app shows no distance when it is null.
- Migration `0014` removes the stored distances. The stored scores stay: the app has only ever sent its fixed placeholder point.
- **This grid is not the meal area of D035.** The size of that cell is still open (question 11).

**Deletion after the pilot.**

- The owner declares the end by setting `PILOT_END_DATE` on the server. Without it, nothing is ever deleted. Anything that is not a date in the form YYYY-MM-DD stops the server from starting.
- The server deletes when both are true: the date is 90 days past (UTC), and that same date was recorded in the database at least 7 days ago. The second rule is there for a mistyped year, because the deletion cannot be undone. Another date starts the 7 days again. Without the setting, the server removes the record when it starts, and logs that it did.
- The server and the job with `--apply` share that record. So if the job recorded the date, and the server slept or was not restarted for the next 7 days, a server then given the same date can delete 30 seconds after it starts. This is accepted: the job printed the date and when it takes effect, and deletes by it too. The other way round, a server that starts without the date removes the job's record, so the date belongs on the server first.
- The 90 days are counted from the start of the end date in UTC. That is the afternoon before in California, so there the deletion can begin late in the afternoon of day 89 after the last day of the pilot. Early is the safe side of a promise to delete by 90 days.
- Everyone goes: first every user's product data, then the sign-in identities, one user at a time. So a slow or broken Supabase keeps nobody's product data. An error with one user does not stop the others, and the next run finishes what is left. Anyone who signs up later goes with the next run. The catalog, menus, offerings and restaurants stay.
- The server checks 30 seconds after each start and then daily. `jobs/delete_after_pilot` does the same by hand, and only reports unless given `--apply`.
- **Product data goes even when the sign-in cannot be deleted,** for example without `SUPABASE_SERVICE_ROLE_KEY`. "Delete my account" does the opposite and deletes nothing (D061). There a person is waiting who can try again; here nobody is, and keeping the data longer than promised is the worse failure. The identities left are counted in the log and by the job.
- A user whose sign-in is left keeps an empty profile, which holds only their ID and dates. Without it, no later run could find that sign-in.
- **Supabase may not know a sign-in.** An earlier run may have deleted it, or the address and key are another project's, where every sign-in looks gone. So the first sign-in that a project deletes confirms it as the right one: its host is saved with the end date, and from then on, in that run and later ones, a sign-in it does not know counts as gone. As long as nothing confirms the host, the empty profiles stay and the run counts as incomplete: the server logs an error, and the job exits with 1. The owner checks the project and then runs the job with `--identities-already-gone`. That confirms the host too, so the server does not ask again. The server has no such switch. Only the host is saved, without the key or the rest of the address, and it goes when the end date is changed or removed. The job prints the database and the Supabase host it acts on.
- **A phone can write after the deletion.** Its access token stays valid until it expires, normally within an hour, so a tester who uses the app in that time gets a new profile, with no sign-in behind it. The next run removes it without an error, because the host is confirmed.
- At the end of a run everyone is counted again. Whoever signed up meanwhile makes the run incomplete, and goes with the next one.

### Choices (the agent's, awaiting the owner)

| # | Choice | Why |
|---|---|---|
| 1 | Grid cells of 0.005 degrees, about 550 by 440 m in the Bay Area | A few blocks: too coarse for an address, fine enough for a 1.6 km search |
| 2 | The card shows no distance | A distance from the middle of a cell can be off by about 350 m, so it would mislead |
| 3 | 90 days after the end date | The draft policy's promise. A constant in the code, not a setting |
| 4 | 7 days' notice for each new date | Time to see a wrong date in the log or the job's report |
| 5 | Product data goes even without the server's key | See above |
| 6 | The check runs in the API process, daily, and there is a job | No new service or scheduler to run |
| 7 | When Supabase does not know the sign-ins, and that project has not yet deleted one or been confirmed by the owner, the users' IDs stay | With the wrong project's key, they are the only list of who still has one. A project that has deleted one is the right one |

### Alternatives rejected

- **Dropping only `distance_meters`:** the scores would still hold the exact distance.
- **Rounding the distances:** several rounded distances still narrow the point down, and the scores would have to be rounded too.
- **Deleting as soon as the date is 90 days past:** one wrong digit would delete everything at the next start.
- **Failing closed without the key:** data would stay past the promise, perhaps unnoticed.

### Consequences

- The reason "Nearby" is also worked out from the cell's centre, so it can be wrong by up to about 350 m.
- **The check runs only while the server is awake.** The Fly.io machine sleeps when idle, and a free Supabase project pauses after about a week without activity. After the pilot, the owner must wake the server with any request on or after the due date, or run the job, and then check its report.
- **The code finds people by their rows in Nosh's database.** Someone who only signed in, or who used "Delete my Nosh data" and never came back, has a sign-in identity and no rows, so their email address stays in Supabase. After the deletion, the owner must look at the project's list of users and remove who is left.
- Copies in logs, email records and backups are not touched by this code. The draft policy promises those within 30 days; that stays the owner's to do.
- **The date stays in force until it is removed.** Before a second pilot, the owner must unset `PILOT_END_DATE`, or everyone who signs up is deleted at the next daily check.
- After an end date is removed or changed, the record of the last deletion goes too. The log line is then the only trace.

## Open questions

These are not decided. Do not build on an assumed answer; raise the question and record the answer as a decision.

Numbers are stable, because other documents refer to them. When a question is answered, it keeps its number and is marked **Answered by** the deciding entry; any part still open stays as open text.

1. **One home country per dish (D039).** **Answered by D046 (2026-11-17):** each dish has exactly one home country, where the dish as named was created; versions cooked differently are separate, qualified dishes; contested origins are settled by the owner during review (D047). The remaining part, how a menu line that names only a generic dish ("fried rice") is mapped when several qualified entries exist, is **answered by D054 (2026-12-18):** use the item's name and description first, then the restaurant's cuisine if exactly one dish fits, otherwise ask the owner once per restaurant.
2. **Budget (D043).** The monthly figure, pending the source experiment.
3. **Sources (D042).** The experiment's pass/fail thresholds: **answered by D058 (2026-12-22)**. Still open: which source or sources are used, and each source's rights to store, process, and display its content. For MealMe, planning goes ahead on the owner's assumption recorded in D042; the question stays open.
4. **Live place status and opening hours (D034).** **Answered by D064 (2026-12-23):** for the pilot, the hours restaurants post on their own sites, rechecked monthly, with no live check. Which provider supplies a live check later, and what its terms require of the card, stays open.
5. **Map and handoff.** Which map the dish card shows and which maps app Go opens, now that D021 is superseded. The code opens Apple Maps.
6. **Policy weights (D032).** Left open on purpose until the pilot shows what brings people back (D044). The balance between familiar, adjacent, and broader-exploration suggestions; how "recent experience is concentrated" is measured; how fast suggestions widen toward other culinary regions. D064 (2026-12-23) gives a starting setting for the pilot; it does not answer this question.
7. **Restaurant quality.** **Answered by D064 (2026-12-23):** no rating score; the owner's yes or no per pilot restaurant, and a pause after two "did not enjoy" answers. Menu evidence does not establish quality, and Google ratings are not stored.
8. **Price ceiling (D026).** **Answered by D064 (2026-12-23):** a firm limit in dollars on the dish's menu price.
9. **Response meanings for dishes.** **Answered by D064 (2026-12-23):** Another and Not today are not dislikes; only the after-meal answer changes taste. "Been here" leaves the card.
10. **Explicit constraints.** **Answered by D063 (2026-12-23):** seven food limits under "Anything you don't eat?", and no allergy setting. The policy never overrides them.
11. **Meal area (D035).** The size of the coarse cell, how the user confirms or changes the area, and how long it is kept. Whether the saved Home/Work spots remain: **answered by D061 (2026-12-22)** — the server stops storing exact points before outside testers. Whether the exact distance stored with each suggestion is rounded or dropped (D061, choice 5): **answered by D079 (2027-01-02), awaiting the owner** — dropped, and restaurants are ranked from the centre of a 0.005 degree grid cell. That grid does not settle the size of the meal-area cell. **Partly answered for dishes by D072 (2026-12-25):** the app sends a named area, and no position or distance reaches the server. **For the personal build by D069 and D070 (2026-12-25):** named areas, set by location or by hand; distances are worked out on the phone and never stored.
12. **Notifications (D035, D044).** The pilot starts with a nudge about 15 minutes before the scheduled eating time, as a hypothesis to test (D044); the lasting send time is open. Also open: what a dish-naming notification may show, and whether it offers actions.
13. **"I ate something else" (D037).** How the user picks the actual dish at confirmation, and what happens when it is not in the catalog. **Chosen for now by the agent (D068), awaiting the owner:** the app gets the restaurant's other published dishes to choose from, or the user types a name. A typed name that is exactly one catalog dish is stored as that dish; any other stays as the user's own words, and nothing is added to the catalog.
14. **Active user (D033, D044).** The period that defines "active", how "week two" is counted for each participant, and any target values for either measure.
15. **Legacy screens (D036).** What the app shows for frozen restaurant history, and when the visit and place-state write endpoints are retired.
16. **Avatar and journal (D039).** What the avatar and its cosmetics are, and what a journal entry contains.
17. **Catalog process (D040, D041).** Who reviews generated facts: **answered by D047 (2026-11-17)** — the owner, by hand, for now. Catalog generation's evaluation set and pass mark, and how catalog versions are numbered: **answered by D053 (2026-12-18)** — the existing answer key (updated to rules v1.1), a two-level pass mark per batch, and "edition.release" numbers. The design of the later agent review workflow (D047): **answered by D059 (2026-12-22)**. Still open: the evaluation set and pass mark for menu mapping (a scorer and a file format exist, and a draft is being prepared for the owner's sign-off; D057, row 10).
18. **Sign-in identity deletion.** **Answered by D061 (2026-12-22):** deleting an account also deletes the sign-in identity, and this is required before outside testers. Built on 2026-12-23; D061 describes how.
19. **Earlier tester-readiness work.** **Answered by D048 (2026-11-17):** no general offline write queue; Milestone 5 stores and retries an unsent after-meal confirmation (built for the app's server source, D078); Milestone 6 has the EAS/TestFlight build and the Fly.io deployment (D030); the owner makes real icons before the first TestFlight build.
20. **Initial dish preferences (cold start).** **Answered by D063 (2026-12-23):** pin about three loved dishes; first suggestions eat like them.
21. **Repetition.** Whether the same dish, or the same branch, may be proposed again within a session or in back-to-back meal windows. The personal build has its own answer (D055). **Answered by D064 (2026-12-23):** never the same dish twice in a meal or a day, half score for a week for a dish shown, a week out for a dish eaten, and a short rest for a restaurant.
22. **Variants and the North Star (D033, D039).** **Answered by D046 (2026-11-17):** there is no variant level; a newly named version (miso carbonara after carbonara) is its own dish, so it counts as a personally-new dish and gets a journal entry and a discovery moment. It unlocks a cosmetic only if its home country is new to the user.
23. **Nothing eligible.** **Answered by D064 (2026-12-23):** Nosh loosens its own repetition and taste rules first, never the user's limits, price or opening hours; then it says that nothing fits.
24. **Planned schema details.** How variants are represented relative to dishes: **answered by D046 (2026-11-17)** — no variant level; each version is its own dish with an optional link to one base dish. The rest is **answered by D064 (2026-12-23)**, under "Schema". It was: how a system-superseded proposal and its reason are recorded, separate from user responses (D037); whether appended corrections live on the dish experience or in a separate event structure (D038); and whether dish proposals keep filling the existing `proposals.place_id` and `cuisine_id` columns or those columns become nullable (the new offering reference itself is decided, D032).
25. **Offerings and purged content (D034).** What happens to a published offering when the provider content behind it expires or is purged, and which data class an offering belongs to. **Answered by D057 (2026-12-22), rows 2 and 3:** an expired menu withdraws the offering at once, with no days of grace by default; an offering is derived from provider content, so a purge deletes it, with its review, unless another source supports it.
26. **Scheduled eating time (D044).** The meal schedule stores a window with a start and an end. Whether "scheduled eating time" is the window's start, a new single time the user sets, or something else. Until then the server checks opening hours at the window's start, or now if that is later (D067).
27. **Preparing the pick (D044).** How long before the meal the suggestion is prepared, how long a prepared pick stays valid, and what the user sees if they open the app before one exists.
28. **Counting first-pick meals (D044).** The exact rule: which sessions are in the denominator, and how a first suggestion that the system replaced before the user saw it is treated. The server marks a meal as a first pick when no other pick of that meal was answered before it, so a replaced one does not count against it (D068). That is a mark, not the counting rule, which stays open.
29. **Pilot conversations (D044).** Where the answers are recorded, how they are linked to a participant's meals, and what participants are told beforehand.
30. **Text messages (D045).** Whether D045 is accepted; whether SMS is in the San Mateo pilot or later; which provider; registration route (10DLC or toll-free); who pays and the monthly limit (with D043); the default channel for a new user; whether keyword replies are ever offered; and quiet hours.
31. **Dine in or takeout/delivery (D050).** Which delivery app is used when several list the restaurant, and what the card shows when no delivery link is known: **answered by D060 (2026-12-22)** — an app with a direct link comes first, and searches are shown otherwise. Still open: whether choosing takeout/delivery changes which offerings are eligible (delivery range instead of walking distance).
