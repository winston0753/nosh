# Nosh Decision Log

- **Status:** Active
- **Last updated:** 2026-12-22

This file records product and architecture decisions that affect multiple parts of the system. Each entry includes the selected option, rejected alternatives, consequences, and conditions for reconsideration.

**Direction change (2026-11-10): the dish-first pivot.** Nosh now recommends one specific dish at a specific restaurant branch, instead of one nearby unvisited restaurant. Decisions D032–D043 record the pivot, and D044–D055 and D057 (only proposed) add to it. **The server product implements only the dish catalog** (D040, D046 and D053, Milestone 1) **and the first two pieces of Milestone 2**, provider menu items and dish offerings (part of D034, and D054), and no route or ranking uses them yet: the code still does what the older entries describe (restaurant suggestions from fixture places, `policy_v0`). The other exception is the owner-only personal mode (D051, D052, D055), which runs a dish loop on the phone only. Older entries are never deleted; their status lines say what replaced them.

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

- **Status:** Implemented (2026-10-25, migration 0005) — server, schedule survey, and Home/Work API; the app does not request the device location and anchors at a placeholder point. Amended by D035 (2026-11-10, not implemented): the meal schedule and the one-session-per-meal-window key stay; the location basis becomes a user-confirmed coarse meal area per meal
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

- **Status:** Partially implemented (2026-10-25) — the survey collects a 1–4 ceiling per meal and the API stores it; nothing enforces it. `policy_v1` (D024), which was to enforce it, is superseded. The ceiling remains an explicit user constraint; how it is applied to dish offerings is an open question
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

- **Status:** Accepted (not yet deployed). D048 (2026-11-17) places the deployment in Milestone 6, because the notification worker needs a running server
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

- **Status:** Accepted (not implemented). Amended by D044 (2026-11-12) — this stays as the separate discovery measure; for the San Mateo pilot the main behavioural measure is confirmed first-pick meals
- **Date:** 2026-11-10
- **Supersedes:** D002

### Decision

The North Star is confirmed personally-new dishes tried per active user. Enjoyment rate is a guardrail, not part of the count. "Tried" and "enjoyed" are two separate signals and are recorded separately.

### Alternatives rejected

- **Confirmed positively rated new restaurants per monthly active user (D002):** measures restaurants, not dishes, and folds enjoyment into the count.

### Consequences

A dish the user tried and did not enjoy still counts as tried; a falling enjoyment rate is the warning that exploration is producing poor meals. Changing whether a dish was enjoyed never changes whether it was new (D038). The existing progress endpoint still reports the D002 restaurant metric until the dish experience exists.

## D034 — Supply model: a published dish-offering index built offline

- **Status:** Accepted. Partly implemented (2026-12-22, migration 0007): provider menu items with source, retrieval time and expiry, a loader for a MealMe pull, and a purge by source; (migration 0008) mapping to the catalog, the owner's review and publishing, with the choices still proposed in D057. No real offering has been reviewed or published, and ranking does not read any of it
- **Date:** 2026-11-10
- **Supersedes:** D021, D022, and D027 as the supply model

### Decision

Nosh stores its own published index of dish offerings, built offline in this order: sources → adapters → branch match → source-backed menu items → mapping to the dish catalog → review → published offering. Meal-time ranking reads only published offerings.

Live place status and opening hours are a separate eligibility input. They can make an offering ineligible right now; they never establish that a restaurant serves a dish.

Data falls into three classes, kept apart:

1. **Shared catalog** — owned by Nosh (dishes, aliases, and their facts; D040 as amended by D046).
2. **Provider content** — anything obtained from an outside source. Every item is tagged with its source, retrieval date, and expiry, and all content from one source can be purged on its own.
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

- **Status:** Accepted (not implemented)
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

Proposals need a way to be marked superseded by the system, with a reason, distinct from the user's responses. Today, Go closes the session and a repeat request returns the existing session; no system supersession exists.

## D038 — Confirmation is one transaction; rewards follow the facts

- **Status:** Accepted (not implemented)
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

- **Status:** Accepted (not started). No source is selected. A first vendor trial (MealMe) ran on 2026-12-13, outside the repository, on the 40 restaurants: about 18 of 40 were found (45%). The results are in the git-ignored `data/pilot/` folder; MealMe's storage rights are not resolved. **Planning assumption (owner, 2026-12-21):** plan as if MealMe permits our intended use of its data. MealMe has not confirmed this, and no licence has been granted.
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

- **Status:** Accepted (not implemented). The parts listed under "Assumptions to test" are hypotheses, not agreed facts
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

- **Status:** Partially implemented — every fact carries a mark, and a new release never overwrites a reviewed one (2026-12-21). No fact has been reviewed and there is no review tool. The later workflow is planned, not designed
- **Date:** 2026-11-17
- **Relates to:** D040, D041, D046

### Decision

- **Now:** the owner reviews catalog discrepancies by hand. A generated fact stays marked generated until the owner reviews it (D040). This includes contested-origin home countries (D046).
- **Later:** review moves to a workflow of offline workers (agents), each reviewing one segment of the catalog, each with its own evaluation set (D041). The owner has asked for help setting this up. It is not designed yet.

### Alternatives rejected

- **Trusting generated facts without review:** D040 requires every fact to be marked, and an unreviewed fact must stay marked generated.
- **Designing the agent workflow before the catalog exists:** there is nothing to segment or evaluate yet.

### Consequences

- The "who reviews generated facts" part of open question 17 is answered. Still open: the evaluation sets and pass marks for catalog generation and menu mapping, catalog version numbering, and the design of the agent review workflow. **Answered by D053 (2026-12-18)** for catalog generation's evaluation set and pass mark, and for version numbering; the menu-mapping evaluation set and the agent workflow are still open.
- The agent workflow runs offline only. It never runs at meal time (D041).

## D048 — Earlier tester-readiness work goes into Milestones 5 and 6

- **Status:** Accepted (not implemented). The real-icon part is done (PR #16, 2026-12-14); the personal TestFlight build (D051) is not the Milestone 6 build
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

- **Status:** Accepted; implemented only in personal mode (D051)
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
- New open question 31: whether delivery changes which offerings are eligible, which delivery app is used when several have the restaurant, and what the card shows when no delivery link is known.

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

- **Status:** Accepted 2026-12-16 by the owner, for the personal build only (D051). Merged as PR #19 (2026-12-16)
- **Date:** 2026-12-16
- **Relates to:** D035, D037, D044, D050, D051; open questions 9 and 12

### Decision

- **The Today screen is a lunch ticket that fits one screen on every iPhone, with no scrolling.** The pick is a ticket: the dish picture, the dish name, and four labelled facts (restaurant, open till, price as listed, home country). Journal and Settings move to two icons at the top right.
- **Swipe for the next pick, three per lunch.** Swiping the ticket left (or tapping Another) records the existing Another response. After the third pass an end card offers "See the three again" (the existing reset) or Not today. A swipe right does nothing.
- **Tear the stub to Go, with a five-second undo.** Go is the ticket's stub: pull it down or tap it. The Go response is recorded only after five seconds without Undo, so Go stays final once recorded (D037). After Go the ticket asks "Dine in, takeout or delivery?" as before (D050).
- **Optional daily reveal.** A setting, on by default, shows the ticket face down at lunch until the user turns it over. The pick is already made; the reveal only delays showing it.
- **The weekday reminder invites, then names the pick, with no action buttons:** the title asks a question from the dish's home country ("Feeling Thai today?"), and the body names the dish, restaurant and closing time ("Larb at New Thai Elephant, open till 3 PM. Your ticket is waiting."). Tapping it opens the app on that ticket, and the ticket shows the same dish the reminder named. This replaces D051's "the reminder never names a dish" for the personal build: the fixed downtown San Mateo area stands in for a meal area (D035).

### Scoped to the personal build

- The three-pick limit, the five-second undo, and the rule that a pass does not count against a dish are this build's answers, not the product's (open question 9 stays open).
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
- Still open in question 17: the evaluation set and pass mark for menu mapping, and the design of the agent review workflow (D047).

## D054 — Mapping a menu line that names only a generic dish

- **Status:** Implemented (2026-12-22, migration 0008) as an offline job. How its words are read is proposed in D057. Step 2 never applies yet, because no loaded restaurant has a cuisine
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

This answers open question 21 for the owner's phone only. The product's rule stays open. A pass is still not a dislike.

### Consequences

- The dishes shown are kept on the phone by lunch window for about a week, outside the event log, and Erase removes them.
- Later picks in a week can be looser matches to the user's taste.

## D057 — Offerings: cautious defaults for what is not decided

- **Status:** Proposed, awaiting confirmation. The code follows the "Built" column until the owner decides
- **Date:** 2026-12-22
- **Relates to:** D034, D040, D042, D054; open questions 3, 17 and 25

### Context

Building offerings (Milestone 2) needed answers that no decision gives. Each was built in the most cautious way: when in doubt, nothing is suggested. None of these is an owner decision. A review of the code added rows 11 to 13 on the same day. They describe what the code already did, and they are not all the most cautious answer.

### Proposed

| # | Question | Built | Alternative |
|---|---|---|---|
| 1 | Which sources may be published? MealMe has granted no licence (D042) | None, until the setting `OFFERING_PUBLISHABLE_SOURCES` names one. Taking a source out of it withdraws its offerings at once | Allow MealMe now, on the planning assumption in D042 |
| 2 | What happens when the menu behind a published offering expires? (question 25) | It leaves the published index at that moment. The review stays. `OFFERING_EXPIRY_GRACE_DAYS` is 0 | Keep it for some days by raising the setting, or until a newer menu says otherwise |
| 3 | What happens when a source is purged, and which data class is an offering in? (question 25) | An offering is treated as derived from provider content. Those with no other source are deleted, with their reviews and the owner's answers for that restaurant | Keep Nosh's own reviews and answers, unpublished, and use them if the restaurant is loaded again |
| 4 | Must every mapping be reviewed? | Yes, every offering, however it was mapped, and publishing is a separate step after approval | Approve whole-name matches automatically once an evaluation set passes a mark |
| 5 | How long does a review last? | A newer menu withdraws an offering until the menus are mapped again. An approval then holds only if at least one menu line the reviewer saw is unchanged (name and description). A rejection holds until a purge | Keep an approval for as long as the dish is still mapped |
| 6 | When does a description "clearly describe" a dish (D054, step 1)? | Only when the text has the dish's name, or its distinguishing words followed by "style". Ingredients alone never decide | Also match on the dish's defining ingredients |
| 7 | When does a cuisine "point to exactly one dish" (D054, step 2)? | When one dish of that kind has the cuisine's tag, or, among several, one is named after it ("Thai fried rice"). The dish's own name must end in the kind | Only dishes named after the cuisine |
| 8 | Where does a restaurant's cuisine come from? | From `place_cuisines`, which nothing fills for loaded restaurants. So step 2 does not apply yet and those lines go to the owner | Fill it from the gathered restaurant lists, or from what most of the menu is |
| 9 | What counts as a choice of protein? | A fixed list of words at either end of a name (`app/offerings/mapping.py`). It does not apply when the dish is named after another protein (row 13 has an exception), whether that protein is beside the name, in brackets, or in a line that the owner's answer for its kind of dish would cover | Always ask the owner |
| 10 | What are the menu-mapping evaluation set and pass mark? (question 17) | Not chosen. The scorer reports and gives no verdict unless a mark is passed to it | For the owner to set |
| 11 | Which other words are ignored at either end of a name? | A fixed list of "decoration" words, such as "special", "house", "side", "half" and "kid" (`_DECORATION` in `app/offerings/mapping.py`). So "Kid's Pad Thai" and "Side Pad Thai" count as Pad thai | Ignore fewer words, for example not "side", "half" and "kid", which are smaller or different servings, or "house" and "special", which can mean the restaurant's own dish |
| 12 | What happens to a review when its dish is merged into another? | The offering moves to the dish it became at the next mapping, and keeps its approval and published state, without a new review. If the restaurant already has an offering of that dish, that one's review wins, even a pending one, and the moved one is deleted | Return every moved offering to pending |
| 13 | Is another protein ever accepted for a dish named after one? | Yes, if the catalog lists that protein for the dish. "Pork Mapo Tofu" is Mapo tofu, because the catalog says mapo tofu has pork | Never accept one the dish is not named after |

**Known limitation.** Matching on the description ignores negation. A "Pizza" described as "No Hawaiian style here" can be read as Hawaiian pizza. A protein in brackets is read the same way, so "(no shrimp)" counts as shrimp. The owner's review is what catches these.

The source experiment's thresholds (question 3) and the budget (question 2) were not needed and stay open.

### Consequences

- Changing 1 or 2 is a setting. Changing 3, 4 or 5 is a small code change. Changing 6 to 9, 11 or 13 changes which offerings the next mapping finds. Changing 12 is a small code change.
- Each real restaurant menu now needs the owner's review before anything from it can be suggested. `notes.md` (2026-12-22) has the size of that work.

## Open questions

These are not decided. Do not build on an assumed answer; raise the question and record the answer as a decision.

Numbers are stable, because other documents refer to them. When a question is answered, it keeps its number and is marked **Answered by** the deciding entry; any part still open stays as open text.

1. **One home country per dish (D039).** **Answered by D046 (2026-11-17):** each dish has exactly one home country, where the dish as named was created; versions cooked differently are separate, qualified dishes; contested origins are settled by the owner during review (D047). The remaining part, how a menu line that names only a generic dish ("fried rice") is mapped when several qualified entries exist, is **answered by D054 (2026-12-18):** use the item's name and description first, then the restaurant's cuisine if exactly one dish fits, otherwise ask the owner once per restaurant.
2. **Budget (D043).** The monthly figure, pending the source experiment.
3. **Sources (D042).** Which source or sources are used; the experiment's pass/fail thresholds (to be set before results); each source's rights to store, process, and display its content. For MealMe, planning goes ahead on the owner's assumption recorded in D042; the question stays open.
4. **Live place status and opening hours (D034).** Which provider supplies them, and what its terms require of the card.
5. **Map and handoff.** Which map the dish card shows and which maps app Go opens, now that D021 is superseded. The code opens Apple Maps.
6. **Policy weights (D032).** Left open on purpose until the pilot shows what brings people back (D044). The balance between familiar, adjacent, and broader-exploration suggestions; how "recent experience is concentrated" is measured; how fast suggestions widen toward other culinary regions.
7. **Restaurant quality.** Menu evidence does not establish quality, and Google ratings are not stored. What quality signal, if any, the dish policy uses is undecided.
8. **Price ceiling (D026).** How the per-meal ceiling applies to dish offerings.
9. **Response meanings for dishes.** What Another, Not today, and "Been here" teach the dish policy. D011 was written for restaurants.
10. **Explicit constraints.** Which constraints onboarding collects (for example dietary ones) and how they are worded. The policy never overrides them, whatever they are.
11. **Meal area (D035).** The size of the coarse cell, how the user confirms or changes the area, how long it is kept, and whether the saved Home/Work spots remain.
12. **Notifications (D035, D044).** The pilot starts with a nudge about 15 minutes before the scheduled eating time, as a hypothesis to test (D044); the lasting send time is open. Also open: what a dish-naming notification may show, and whether it offers actions.
13. **"I ate something else" (D037).** How the user picks the actual dish at confirmation, and what happens when it is not in the catalog.
14. **Active user (D033, D044).** The period that defines "active", how "week two" is counted for each participant, and any target values for either measure.
15. **Legacy screens (D036).** What the app shows for frozen restaurant history, and when the visit and place-state write endpoints are retired.
16. **Avatar and journal (D039).** What the avatar and its cosmetics are, and what a journal entry contains.
17. **Catalog process (D040, D041).** Who reviews generated facts: **answered by D047 (2026-11-17)** — the owner, by hand, for now. Catalog generation's evaluation set and pass mark, and how catalog versions are numbered: **answered by D053 (2026-12-18)** — the existing answer key (updated to rules v1.1), a two-level pass mark per batch, and "edition.release" numbers. Still open: the evaluation set and pass mark for menu mapping (a scorer and a file format exist, D057), and the design of the later agent review workflow (D047).
18. **Sign-in identity deletion.** Deleting an account should also delete the sign-in identity; the mechanism is not designed (today only product data is deleted).
19. **Earlier tester-readiness work.** **Answered by D048 (2026-11-17):** no general offline write queue; Milestone 5 stores and retries an unsent after-meal confirmation; Milestone 6 has the EAS/TestFlight build and the Fly.io deployment (D030); the owner makes real icons before the first TestFlight build.
20. **Initial dish preferences (cold start).** What onboarding asks about dishes, and how those answers shape suggestions for a new user who has no dish experiences yet.
21. **Repetition.** Whether the same dish, or the same branch, may be proposed again within a session or in back-to-back meal windows. The personal build has its own answer (D055); the product's stays open.
22. **Variants and the North Star (D033, D039).** **Answered by D046 (2026-11-17):** there is no variant level; a newly named version (miso carbonara after carbonara) is its own dish, so it counts as a personally-new dish and gets a journal entry and a discovery moment. It unlocks a cosmetic only if its home country is new to the user.
23. **Nothing eligible.** What the user sees when no published offering is eligible, and whether any rule may be relaxed. Explicit constraints may not.
24. **Planned schema details.** How variants are represented relative to dishes: **answered by D046 (2026-11-17)** — no variant level; each version is its own dish with an optional link to one base dish. Still open: how a system-superseded proposal and its reason are recorded, separate from user responses (D037); whether appended corrections live on the dish experience or in a separate event structure (D038); and whether dish proposals keep filling the existing `proposals.place_id` and `cuisine_id` columns or those columns become nullable (the new offering reference itself is decided, D032).
25. **Offerings and purged content (D034).** What happens to a published offering when the provider content behind it expires or is purged, and which data class an offering belongs to. D057 proposes an answer, and the code follows it until the owner decides.
26. **Scheduled eating time (D044).** The meal schedule stores a window with a start and an end. Whether "scheduled eating time" is the window's start, a new single time the user sets, or something else.
27. **Preparing the pick (D044).** How long before the meal the suggestion is prepared, how long a prepared pick stays valid, and what the user sees if they open the app before one exists.
28. **Counting first-pick meals (D044).** The exact rule: which sessions are in the denominator, and how a first suggestion that the system replaced before the user saw it is treated.
29. **Pilot conversations (D044).** Where the answers are recorded, how they are linked to a participant's meals, and what participants are told beforehand.
30. **Text messages (D045).** Whether D045 is accepted; whether SMS is in the San Mateo pilot or later; which provider; registration route (10DLC or toll-free); who pays and the monthly limit (with D043); the default channel for a new user; whether keyword replies are ever offered; and quiet hours.
31. **Dine in or takeout/delivery (D050).** Whether choosing takeout/delivery changes which offerings are eligible (delivery range instead of walking distance); which delivery app is used when several list the restaurant; and what the card shows when no delivery link is known (fall back to the restaurant's site, or hide the option).
