# Nosh Product Requirements

- **Status:** Requirements for the dish-first direction. **Almost nothing described here is built yet** (see §2)
- **Version:** 0.2 (replaces 0.1, the restaurant-first baseline of 2026-10-20)
- **Last updated:** 2026-12-22
- **Product name:** Nosh

This document says what Nosh should do. It does not say what the code does today. The decisions it relies on are in `DECISIONS.md`, which is the source of truth; where this document and `DECISIONS.md` disagree, `DECISIONS.md` wins.

Three kinds of statement appear below, and each is labelled:

- **Built** — the code does this today.
- **Accepted, not built** — agreed in `DECISIONS.md` (mostly D032–D064, dated 2026-11-10 to 2026-12-23), but not in the server product's code. Some parts are on the server, but no user sees them: the dish catalog (§9.3), provider menu items and dish offerings (§9.4), dish onboarding and suggestions (D067), and after-meal answers (D068). The other exception is the owner-only personal mode (D051, D052, D055), which runs a dish loop on the owner's phone only.
- **Superseded / historical** — part of the old restaurant-first direction (version 0.1), kept only so readers can see what changed.

Anything not yet decided is listed in §17, "Open questions", which points to the list at the end of `DECISIONS.md`.

## 1. Product summary

Nosh suggests **one specific dish at one specific restaurant branch** (a branch is one physical location of a restaurant). It does this proactively, around the meal times the user has chosen (D032).

**The promise (D044):** "When lunch crosses your mind, Nosh already has one specific dish at a nearby restaurant worth saying yes to." The dish may be familiar or new to the person. Helping them try dishes that are new to them is a second aim, measured separately (D033).

The user can accept the suggestion (Go), ask for a different one (Another), or skip this meal (Not today). After the meal, Nosh asks what the user actually ate and whether they enjoyed it. A confirmed new dish adds to the user's journal and, when the dish comes from a country that is new to them, unlocks a cosmetic for their avatar (D039).

Nosh is not a search box or a list. It turns a recurring decision into one concrete suggestion and learns from what really happened.

**What changed from version 0.1 (superseded):** version 0.1 suggested one nearby restaurant the user had not visited, and counted confirmed, positively rated new restaurants. The unit is now a dish at a branch (D032), and the North Star counts confirmed personally-new dishes (D033).

## 2. What exists today

The server product on `main` is a **restaurant-shaped prototype** from the old direction. No screen in it knows what a dish is. The server can suggest dishes (D067), and downtown San Mateo dishes are published on the live server (2026-12-25), but the app does not ask for them. (The owner-only personal mode, D051 and D052, is separate: it has dishes, ranking and a journal on the owner's phone only, from bundled San Mateo data. It is on TestFlight for the owner since 2026-12-16 and is not the product.) In plain terms, the product today:

- **Sign-in and accounts.** Supabase email one-time-code sign-in works. Each user's data is kept separate. "Delete my Nosh data" removes the user's product data and keeps their sign-in; "Delete my account" removes both, once the server has the key it needs (D061).
- **Meal schedule.** A short survey sets the meal schedule (weekday lunch by default, dinner optional) and a 1–4 price ceiling per meal. The price ceiling is stored but not used anywhere.
- **Suggestions.** The app asks the server for one suggestion per meal window. The server picks from **20 fictional San Francisco restaurants** (test data), within a fixed 1,600 m radius, using the old restaurant policy (`policy_v0`). The app always uses one hard-coded San Francisco point as the user's location; it never asks for the phone's location.
- **The card.** It shows a restaurant: name, cuisine, address. It shows no distance (D079). Actions are Go, Another, Not today, and Been here already. Go opens Apple Maps with a name-and-address search. Go and Not today both end the session.
- **Exclusions.** Any restaurant marked visited or not interested is never suggested again.
- **Confirmation.** The user can confirm a restaurant visit with a positive or negative rating, and correct it later. A correction overwrites the old value; no history is kept. "No, I didn't go" and "Remind me later" are only on the phone; nothing is sent to the server.
- **Progress.** A screen counts confirmed, positively rated new restaurants (the old North Star, D002).
- **Notifications.** Not built. Two empty database tables exist; nothing sends anything.
- **Dish catalog.** The tables and a loader exist (Milestone 1). Nothing a user sees reads them, and no fact has been reviewed.
- **Provider menu items.** A table, a loader for one source's menus (MealMe) and a purge exist (the first piece of Milestone 2). Nothing a user sees reads them. No source is selected.
- **Dish offerings.** Tables and batch jobs map menu items to catalog dishes, take the owner's review and publish what is approved (the second piece of Milestone 2). The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25, but nothing a user sees reads them.
- **Server only.** Dish onboarding, dish suggestions and after-meal answers with their journal (D067, D068). The app uses them only behind a build setting that is off by default (D074).
- **Not built at all in the product:** the meal area, rewards and the avatar. (Personal mode has its own phone-only dish ranking and journal; see above.)

The restaurant prototype is useful as a working base (accounts, schedule, sessions, idempotent writes), but every user-facing feature in §8 must be rebuilt around dishes. For the code's exact shape, see `ARCHITECTURE.md`; for how to check that it works, run the checks in `README.md`.

## 3. Problem

People often eat the same few dishes even when they want variety, because:

- finding something new takes searching at the moment they are already hungry;
- restaurant lists say where to go, not what to order, so the person still falls back on a familiar dish;
- menus are long and hard to compare;
- nothing remembers which dishes the person has actually tried;
- accepting a suggestion does not prove the person ate it.

Nosh must solve two problems: choosing a good dish to suggest, and finding out what the person really ate. A suggestion is not a success until the user confirms what they ate.

## 4. Product vision

Nosh should become a trusted meal-time habit: one small, well-timed suggestion of a worthwhile dish the user has not tried, at a place they can reach.

Over time, the journal and avatar make exploration visible and rewarding. Later extensions may include Nosh Meals and social features (§16); they are not part of this phase.

## 5. Product principles

1. **One concrete choice beats a directory.** Lead with one dish at one branch, not a list.
2. **Ground truth beats intent.** Go is intent, not a meal. Only a confirmed meal counts.
3. **Exploration must still produce worthwhile meals.** The goal is a new dish the user is glad they tried, not novelty alone. Enjoyment rate is the guardrail (D033).
4. **Menu evidence does not establish quality.** A menu shows that a dish is offered, not that it is good (D034). The pilot uses the owner's yes or no per restaurant and testers' after-meal answers, not ratings (D064).
5. **The meal-time path is deterministic.** Ranking at meal time makes no LLM call. LLMs may be used offline, to build the catalog and map menus, with their own evaluation sets (D006, D041).
6. **Explicit constraints are never overridden.** The policy never suggests something that breaks a constraint the user stated. D063 lists the ones onboarding offers.
7. **Interruptions must earn their place.** The user controls meal times and notifications.
8. **Privacy first.** No background location, geofencing, or continuous tracking. Location is a user-confirmed coarse meal area, checked with foreground location when the app is opened (D010, D017, D035). No calendar access.
9. **Keep data classes apart.** Nosh's shared catalog, content from outside sources, and personal data are stored separately; content from one source can be removed on its own (D034).

**Superseded from 0.1:** "Lead with a concrete restaurant" (now a dish at a branch); "Every recommendation must be reconstructable from stored provider IDs, with provider content fetched live" (the D022 supply model is superseded by D034; only the rule "do not store Google content other than place IDs" is kept).

## 6. Target users

### Primary user

The founder, dogfooding at weekday lunch. They want to try more new dishes, accept a scheduled meal-time suggestion, and will say what they actually ate.

### Secondary users

A small private TestFlight cohort of friends (D009). The first hand-verified data covers Downtown San Mateo (D042), so early testers need to eat there.

Not designed for: restaurants, delivery couriers, large groups, trip planners, or a public marketplace.

## 7. Jobs to be done

- **When I need to choose a meal,** suggest one specific dish nearby that I am likely to enjoy, so I do not have to search or read a menu.
- **When the suggestion is wrong,** let me get another one straight away.
- **When I do not want a suggestion,** let me skip without it being read as dislike of the food.
- **When I eat something new,** remember it and show me what I have discovered.
- **When I eat something other than what was suggested,** let me say so easily.
- **When I want control,** let me change my meal times, price ceiling, constraints, meal area, and notifications.

## 8. The target journey

This is the first complete loop to build (none of it is built in dish form):

1. The user signs in with an email code. *(Built.)*
2. Onboarding sets the meal schedule, price ceiling, explicit constraints, and dish preferences.
3. For each meal, the user confirms a coarse meal area (D035).
4. Before the meal, Nosh prepares one dish-at-a-branch suggestion from the published offering index (§10.3). It is ready early: if the user opens Nosh before the notification, the pick is already there (D044).
5. A notification names the dish when a meal area exists; otherwise it is a generic nudge (D035). In the pilot it is sent about 15 minutes before the scheduled eating time; that timing is a hypothesis to test (D044).
6. The app opens, rechecks the meal area with foreground location, and shows the dish card.
7. The user taps Go, Another, or Not today. Go is final for that meal (D037).
8. After the meal, Nosh asks what the user actually ate and whether they enjoyed it (D038).
9. If the dish is new to the user, they get an immediate discovery moment and journal entry; a dish from a country new to them also unlocks an avatar cosmetic (D039).
10. The user's taste profile updates from the confirmed meal.

## 9. Scope areas and requirements

Each area starts with its implementation status.

### 9.1 Account and private access

> **Status:** Built (email-code sign-in, per-user data, product-data deletion, and full account deletion including the sign-in identity). Account deletion works only where the server has its Supabase service-role key, and the privacy policy is not written (D061).

- Passwordless email sign-in (Supabase).
- Every preference, suggestion, response, meal, and reward belongs to one user.
- Sign-out and account deletion. Deletion covers new personal data too (meal area, dish experiences, rewards), and the sign-in identity (D061).
- Required before outside testers (D061): that full deletion, no exact Home or Work point stored on the server, and a privacy policy link in the app. The code for all three is built.
- Private TestFlight distribution (D009).

### 9.2 Onboarding and preferences

> **Status:** Partly built in restaurant form — the meal schedule and price-ceiling survey exist. Food limits, loved dishes and the dollar price limit are built on the server (D067), without app screens.

- Set the meal schedule: weekday lunch by default, dinner optional, active days, local time window, IANA time zone (an internationally standard time-zone name such as `America/Los_Angeles`). Windows end after they start on the same day; no overnight windows (D016, D020).
- Set a per-meal price limit in dollars ($15, $20, $25 or any price), applied to the dish's menu price (D026 as amended by D064). Today's survey still uses a 1 to 4 scale.
- Collect explicit constraints with one skippable question, "Anything you don't eat?": meat and fish (vegetarian), pork, beef, fish, shellfish, dairy, spicy food (D063). Once given, the policy never overrides them. There is no allergy setting, and the screen tells people with an allergy to check with the restaurant.
- Learn initial dish preferences so the first suggestions are sensible. The user pins about three dishes they love; one is enough, and it can be skipped (D063).

### 9.3 Dish catalog

> **Status:** Built as stored data (Milestone 1, 2026-12-21). Nothing a user sees uses it yet, and every fact is still marked generated.

The dish catalog is Nosh's own shared list of dishes (D040, as amended by D046).

- Two kinds of entry: **dish** and **alias**. Only dishes have IDs. An alias is just another name for a dish. There is no separate variant level (D046).
- A version that eats differently is its own dish, told apart by a qualifier in its name ("Thai fried rice", "Yangzhou fried rice") or by its own name ("nasi goreng"). Miso carbonara is its own dish, not a variant of carbonara.
- A dish may link to one base dish (miso carbonara → carbonara). The link is used only for ranking similarity; it never affects novelty or rewards.
- Each dish has exactly one home country for rewards: where the dish, as named, was created. For a fusion dish it is where the fusion was created (miso carbonara → Japan). Contested origins are settled by the owner during review (D046, D047).
- A dish may carry several cuisine tags (miso carbonara: Japanese and Italian). Cuisine tags never unlock anything.
- IDs are permanent. A merge leaves a redirect; a split never moves a user's past meals.
- Every catalog fact is marked as generated, reviewed, or source-backed. The catalog is versioned as "edition.release"; the 5,495-dish catalog of 2 December 2026 is catalog 1.0 (D053).
- How one restaurant prepares a dish belongs to that restaurant's offering, not the catalog.
- A menu item is never guessed into a more specific dish. A menu line that names only a generic dish ("fried rice") is mapped from its own name and description first; then from the restaurant's cuisine, only when exactly one qualified dish fits (marked inferred); otherwise the owner decides once for that restaurant (D054). A choice of protein ("chicken fried rice") is the restaurant's version, recorded on the offering.
- Generated facts stay marked generated until reviewed. For now the owner reviews by hand; a later workflow of offline review agents is designed but not built (D047, D059). The owner still decides home countries, merges, renames and removals.
- An off-putting dish keeps its catalog entry but is never suggested (D059). The setting for this is not built.
- Target size about 10,000 dishes, built deliberately with the founder hands-on. LLMs may help offline, with an evaluation set (D041). For catalog generation that set is the existing answer key, updated to rules v1.1, with a pass mark per batch (D053).
- Cuisine comes from the catalog.

### 9.4 Restaurant and menu acquisition; the published offering index

> **Status:** Started. A table for provider menu items, a loader for a MealMe pull and a purge exist, and so do mapping to the catalog, the owner's review and publishing (2026-12-22). Their rules are in D057. The downtown San Mateo dishes, reviewed by agents on the owner's delegation, were published on the live server on 2026-12-25. No source is selected. The app still asks only for the 20 fictional fixture restaurants.

An **offering** is one dish that one branch serves. The **published offering index** is Nosh's stored list of reviewed offerings (D034).

- The index is built offline, in this order: sources → adapters → branch match → source-backed menu items → mapping to the dish catalog → review → published offering.
- Meal-time ranking reads only published offerings.
- Live place status and opening hours can make an offering ineligible right now. They never prove that a restaurant serves a dish. The pilot uses hours from restaurants' own sites, rechecked monthly, with no live check (D064).
- Content from outside sources is tagged with its source and retrieval date, and an expiry if the source's terms set one, and each source's content can be purged on its own.
- Google content other than place IDs is not stored (kept from D022).
- Whether a source's content may be stored, processed, and displayed is measured by the source experiment (§12), never assumed.

### 9.5 Recommendation

> **Status:** Not started in dish form. Today the server ranks fictional restaurants with `policy_v0`; `policy_v1` (D024) was never built and is superseded.

- Suggest one dish at one branch, chosen from published offerings that are eligible now.
- Never break an explicit constraint.
- A restaurant the user has been to does **not** exclude its dishes; "Been here" is only a familiarity signal (D036). Today's code does the opposite.
- Ranking is deterministic, versioned, and makes no LLM call (D006, D041).
- Save what was proposed, its rank, and the policy version so a suggestion can be explained later.
- Return a clear "nothing available" state instead of repeating an invalid option. Nosh first loosens its own repetition and taste rules, never the user's limits, the price or opening hours; then it says "Nothing nearby fits today" and why, and sends no notification (D064).
- The balance between familiar and exploratory dishes stays open (§17); the pilot starts from D064's setting. D064 also sets the quality checks, the repetition rules and what each response means. `RECOMMENDATIONS.md` describes the policy.

### 9.6 Scheduled delivery and the meal area

> **Status:** Not started. Today there is no notification sender, and the app uses a hard-coded San Francisco point instead of any real location.

The **meal area** is roughly where the user will be for a given meal, confirmed by the user and stored as a coarse cell (an area, never an exact point) (D035).

- The user confirms a meal area for each meal.
- When the app opens, foreground location (only while the app is in use) rechecks the area.
- With a meal area, a notification may name the dish. Without one, it is a generic nudge.
- The pick is prepared ahead of the meal, so it is already waiting if the user opens Nosh before the notification (D044). When and how far ahead is open (question 27).
- **Assumption to test:** the pilot starts with the nudge about 15 minutes before the user's scheduled eating time (D044). The schedule stores a window today, so what "scheduled eating time" means is open (question 26).
- Respect the configured days, window, time zone, and on/off setting. Never send more than one initial notification per user and meal window.
- The app works without notifications.
- No background location, geofencing, or continuous tracking (D010).
- Cell size, how the area is confirmed and changed, how long it is kept, and notification timing and content are open (§17).

**Superseded:** D023's "notifications never name a restaurant" (now: a dish may be named when a meal area exists). D021's Google map and Google Maps handoff were superseded before being built; which map the card shows and which maps app Go opens is open (§17). Today Go opens Apple Maps.

### 9.7 Suggestion sessions and actions

> **Status:** Partly built in restaurant form — one session per user and meal window, Go / Another / Not today / Been here already, idempotent responses. System supersession is built on the server for dishes (D067), without app screens. The stale-offering notice is not started.

- One suggestion session per user and meal window (D037).
- **Go** records intent. Go is final for that window; there is no "change my pick".
- **Dine in or takeout/delivery (D050; built only in the owner's personal mode, D051).** After Go, the app asks "Dine in, or takeout/delivery?" Dine in opens a maps app with directions to the branch. Takeout/delivery opens the restaurant's page in a delivery app (for example Grubhub) by link (Project ADR 0005). An app with a known direct link comes first and the others open as searches (D060, not built). Nosh never places the order. Either way the after-meal confirmation is unchanged.
- **Another** shows the next suggestion in the same session.
- **Not today** ends the session for that meal. It is timing feedback, not dislike of the food.
- The system may replace an unanswered proposal (for example the location changed or the offering went stale). This is recorded separately from user responses, with a reason.
- An accepted proposal is never replaced silently. If it goes stale, the user sees a notice.
- Every write is idempotent: a retry never creates a duplicate.
- Another and Not today are not dislikes; only the after-meal answer changes taste. There are at most three picks per meal, and "Been here already" leaves the dish card (D064).

### 9.8 Actual-meal confirmation and corrections

> **Status:** Built on the server for dishes (D068); app screens behind a setting that is off by default (D074). In the app today the user confirms a restaurant visit with a rating; corrections overwrite it; "No" and "Remind me later" are not sent to the server.

A **dish experience** is the record that the user ate a particular dish at a particular branch (D038).

- After the meal, ask what the user actually ate and whether they enjoyed it. "Tried" and "enjoyed" are recorded separately (D033).
- This confirmation is the only recurring question. No others are added (D044).
- The record must show whether the dish eaten was the first one suggested for that meal (D044).
- If the user ate something other than the suggestion, they say so here. How they pick the dish, and what happens when it is not in the catalog, are open (§17).
- Confirming is one operation: it saves the dish experience, checks whether the dish is new to the user, and adds any rewards, all together. A retry cannot create a second reward.
- Corrections are added as new records; nothing is overwritten.
- Changing whether a dish was enjoyed never changes whether it was new, or any reward.
- Changing which dish was eaten re-checks both the old and the new dish.
- Retracting an experience invalidates its reward.
- The taste profile is derived from dish experiences and the dishes pinned in onboarding (D063).

### 9.9 Rewards, avatar, and journal

> **Status:** Not started.

- A dish new to the user gets a journal entry and an immediate discovery moment (D039). This includes a newly named version of a dish the user already knows, such as miso carbonara after carbonara, which is its own dish and counts toward the North Star (D046).
- An avatar cosmetic unlocks only for a dish from a country new to the user.
- The avatar is always computed from currently valid rewards, so a retraction removes the cosmetic.
- Each dish has exactly one home country for unlocks. Its cuisine tags are secondary associations that never unlock anything (D039, D046).
- What the avatar, its cosmetics, and a journal entry look like is open (§17).

### 9.10 Legacy restaurant data

> **Status:** Not started. Today the restaurant data is live, not frozen.

- Restaurant visits and place states recorded before the pivot become read-only history (D036).
- They are not converted into dish experiences and earn no rewards after the fact.
- "Been here" keeps its meaning (the user had been to the restaurant before Nosh) and becomes a familiarity signal only.
- What the app shows for this history, and when the old write endpoints are retired, are open (§17).

## 10. Core events to record

The server must record these as distinct events:

- meal schedule, constraints, or meal area created or changed;
- suggestion session created;
- dish offering proposed;
- proposal replaced by the system (with a reason), separate from any user response;
- notification sent, when known;
- Go, Another, Not today selected;
- dine-in or takeout/delivery chosen after Go (D050);
- maps handoff attempted;
- delivery-app handoff attempted (D050);
- confirmation requested;
- dish experience confirmed, corrected, or retracted;
- reward granted or invalidated;
- notifications turned off.

Go, a maps or delivery-app handoff, and a confirmed meal are different things and must never be merged.

**Status:** the server records proposals, responses, restaurant visits, and confirmed and corrected dish experiences (D068). The rest is not recorded.

## 11. Success metrics

### Pilot main measure (D044, accepted, not built)

**Confirmed first-pick meals:** how often a user eats the first dish suggested for a meal, and whether they keep doing so in week two.

- The dish counts whether it is familiar or new to the user.
- From the one-time pilot conversation (§12): if the person had already chosen that dish, it is a positive **taste match**. It is kept apart from a meal where Nosh **helped them decide**.
- **Assumption to test:** that this measure shows the promise is being kept. The exact counting rule and any targets are open (§17, questions 14 and 28).

### Discovery measure — the North Star (D033, accepted, not built)

Kept as a separate measure (D044). During the pilot it is read alongside the main measure above.

**Confirmed personally-new dishes tried per active user.**

A dish counts when the user confirmed eating it and had not had it before. Enjoyment is not part of the count; it is a guardrail. A newly named version of a dish already tried (miso carbonara after carbonara) is its own dish, so it counts (D046). The period that defines "active" and any target values are open (§17, question 14).

**Historical (superseded, D002):** "confirmed positively rated new restaurants per monthly active user". Today's progress screen still shows this.

### Funnel

- eligible meal windows;
- notifications sent and opened;
- sessions viewed;
- Go, Another, and Not today rates;
- accepted suggestions with a completed confirmation;
- confirmed dish experiences;
- confirmed first-pick meals, in week one and week two (D044);
- confirmed personally-new dishes.

### Guardrails

Enjoyment rate is the guardrail D033 names. The rest of this list is proposed for measurement and is not a recorded decision.

- enjoyment rate of confirmed new dishes (a falling rate means exploration is producing poor meals);
- Another per engaged session;
- notification turn-off rate;
- suggestions that break a constraint or were invalid (target: zero);
- confirmation completion rate;
- sessions with nothing to suggest;
- accepted offerings that turned out stale;
- API and notification failures.

### Validation targets

**Targets are not yet set (open question 14 in `DECISIONS.md`).**

**Historical (version 0.1, restaurant-based, no longer apply):** at least five testers complete onboarding; a median of two confirmed positive new restaurants per active tester in four weeks; at least 60% of Go actions confirmed; fewer than 20% of testers turn off notifications in four weeks; zero suggestions of a visited or not-interested place.

## 12. San Mateo pilot and source experiment

> **Status:** Accepted (D042). No source is selected. A first vendor trial has run (below).

- **Downtown San Mateo** is the first hand-verified offering index.
- Neighborhoods in San Francisco, San Jose, and New York City are comparison samples only.
- A source-comparison experiment runs the same 40 newly drawn restaurants through each vendor trial and through crawling restaurants' own websites. The 20 in downtown San Mateo decide the result; the 20 elsewhere are for information (D058).
- It measures: correct branch, menu presence, item detail, freshness, mapping accuracy, review minutes, cost per usable offering, and license rights to store, process, and display.
- The pass/fail marks are set in D058. Results seen before that are set aside.
- A first vendor trial (MealMe) ran on 2026-12-13, outside the repository, on the 40 restaurants. It found about 18 of 40 (45%). No source is selected, and MealMe's rights to store its content are not resolved.
- Datafiniti, MealMe, and RelevantData are candidates, not selected. Nothing about their coverage or prices is assumed, and no licence is confirmed. **Planning assumption (owner, 2026-12-21):** plan as if MealMe permits our intended use of its data. MealMe has not confirmed this, and no licence has been granted.
- Until the experiment reports, the only supply is the hand-verified San Mateo index.

**How the pilot is run (D044).** Scope above is unchanged.

- Agreed: participants use Go, Another, Not today, and the after-meal confirmation. Nothing else is asked in the app.
- Agreed: after a few lunches, the owner asks each participant once, in conversation: "Think about the last Nosh dish you ate. How did you decide on it?"
- Agreed: the answers are used to learn when Nosh helped someone decide, and to separate that from a dish they had already chosen (a taste match).
- Agreed: the balance of familiar and new dishes is left open until the pilot shows what brings people back.
- Assumption to test: a nudge about 15 minutes before the scheduled eating time.
- Open: where conversation answers are recorded and what participants are told beforehand (question 29).

## 13. Budget

> **Status:** Open (D043).

D028's target of about $50/month is superseded. The new figure is decided after the source experiment. For planning only: about $50–75/month on hand-verified data, more if a paid feed is used. This is not a quote; no vendor price was confirmed.

## 14. Edge cases

### Supply and eligibility

- No published offerings in the meal area, or none eligible now.
- An offering's menu evidence has passed a time limit set by its source's terms (D076), or the branch closed, moved, or changed its menu.
- Live status says closed while the menu says the dish exists (live status wins for eligibility; it never proves the dish exists).
- One restaurant appears under several source records, or a menu item maps ambiguously.
- A menu item names only a generic dish ("fried rice") when the catalog has several qualified dishes (never guess; mapped by D054's rule, and asked of the owner when neither the description nor the restaurant's cuisine settles it).

Expected: explain the shortage, never reuse an invalid option silently, and replace only unanswered proposals.

### Time and notifications

- The phone changes time zone; daylight-saving time skips or repeats an hour.
- Lunch and dinner windows are close together.
- The meal schedule or meal area changes after a suggestion was prepared.
- A notification is opened after the meal window, delivered twice, or permission is denied or revoked.

Expected: use the schedule's IANA time zone, deduplicate by user and meal window, and keep the app usable without notifications.

### Responses and confirmation

- The user taps Another until nothing is left.
- The user taps Go, then eats elsewhere or eats a different dish.
- The user eats a dish without any suggestion.
- The user confirms the wrong dish, changes enjoyment, or retracts.
- Two devices respond to the same suggestion; a retry arrives after a newer response.

Expected: keep the full event history, make writes idempotent, append corrections, and recompute novelty and rewards from the facts.

### Connectivity

- The device is offline when a notification is opened.
- The server saves a response but times out before replying.
- The maps app cannot find the place.
- App and server versions differ.

Expected: keep session and proposal IDs on the device, make every write idempotent, and reject unsupported app versions gracefully. There is no general offline write queue (D048). An after-meal confirmation that has not reached the server is saved on the phone and retried with the same idempotency key until the server accepts it; other writes fail visibly and the user can retry. (Built for dishes only, in the app's server source, which is off by default (D074, D078). The restaurant screens do not store or queue unsent writes.)

### Privacy and account state

- The user deletes their account while scheduled work is pending.
- Precise coordinates appear in logs.
- Test and real data mix.

Expected: never log precise coordinates, tokens, or email addresses; store only the coarse meal area; cancel pending work on deletion; keep test and production separate.

## 15. Non-goals for this phase

Do not build:

- delivery, pickup, payment, reservations, or order placement inside Nosh (handing off to a delivery app by link is allowed, D050);
- integrations with Grubhub, DoorDash, Uber Eats, or restaurant POS systems;
- automatic meal or visit detection, background location, geofencing, or continuous tracking;
- calendar access or meeting-aware timing;
- public App Store launch or Android launch;
- social feeds, following, shared lists, group voting, or partner profiles;
- restaurant accounts, promoted listings, advertising, or monetization;
- spending tracking or budgeting;
- an LLM call in the meal-time path; LLM-written explanations on the card;
- free-text craving search with RAG (retrieval-augmented generation), menu embeddings, or review summarization;
- a conversational concierge, MCP server, LangGraph workflow, or autonomous agent;
- photo uploads, review hosting, or public user-generated content;
- nationwide ingestion before the San Mateo pilot and source experiment;
- real-time opening-hours guarantees or allergen guarantees;
- microservices, Kafka, Redis, Celery, a graph database, a vector database or vector service, pgvector (D013), or an event platform (D041);
- automatic experimentation or a feature-flag platform;
- Nosh Meals and social features (future extension points only; §16).

**Moved into scope (no longer non-goals):** menu ingestion and offline processing (D034), and offline LLM use for catalog generation and menu mapping, each with an evaluation set (D041).

## 16. Future extension points

Mentioned only so that today's design does not block them. No tables, services, or infrastructure are built for them now (D032).

- **Nosh Meals** — a possible later product extension.
- **Social features** — for example sharing discoveries with friends.

## 17. Open questions

These are not decided. The full, canonical list is "Open questions" at the end of `DECISIONS.md`; numbers below refer to it. Answered questions keep their number and are marked as answered.

1. **Answered by D046 (2026-11-17):** one home country per dish; contested origins settled by the owner in review (D047). How a menu line naming only a generic dish is mapped is **answered by D054 (2026-12-18)** (Q1).
2. The monthly budget (Q2, D043).
3. Which sources, and each source's rights (Q3, D042). The experiment's pass/fail thresholds are **answered by D058 (2026-12-22)**.
4. **Answered for the pilot by D064 (2026-12-23):** hours from restaurants' own sites, no live check. Who supplies a live check later stays open (Q4).
5. Which map the card shows and which maps app Go opens (Q5).
6. Policy balance between familiar and exploratory dishes, left open until the pilot reports (Q6, D044). D064 gives a starting setting.
7. **Answered by D064 (2026-12-23):** no rating score; the owner's yes or no per restaurant, and testers' answers (Q7).
8. **Answered by D064 (2026-12-23):** a firm dollar limit on the dish's menu price (Q8).
9. **Answered by D064 (2026-12-23):** Another and Not today are not dislikes (Q9).
10. **Answered by D063 (2026-12-23):** seven food limits and no allergy setting (Q10).
11. Meal-area cell size, confirmation, and retention (Q11). Home/Work spots are **answered by D061 (2026-12-22)**: no exact points on the server.
12. Notification content and actions; the lasting send time (the pilot's 15-minute nudge is a hypothesis, D044) (Q12).
13. How the user reports "I ate something else", including dishes not in the catalog (Q13).
14. What "active user" and "week two" mean, and any target values (Q14).
15. What the app shows for frozen restaurant history; when old endpoints are retired (Q15).
16. What the avatar, cosmetics, and journal entries are (Q16).
17. Who reviews generated facts is **answered by D047 (2026-11-17)**: the owner, for now. Catalog generation's evaluation set, pass mark and version numbering are **answered by D053 (2026-12-18)**. The agent review workflow is **answered by D059 (2026-12-22)**. Still open: the menu-mapping evaluation set and pass mark (Q17).
18. **Answered by D061 (2026-12-22):** deleting an account also deletes the sign-in identity, before outside testers (Q18).
19. **Answered by D048 (2026-11-17):** an unsent confirmation is stored and retried in Milestone 5 (no general offline queue); the EAS/TestFlight build and the Fly.io deployment are in Milestone 6; the owner makes real icons before the first TestFlight build (Q19).
20. **Answered by D063 (2026-12-23):** pin about three loved dishes (Q20).
21. **Answered by D064 (2026-12-23):** no dish twice in a meal or a day, and rests for dishes and restaurants (Q21).
22. **Answered by D046 (2026-11-17):** there is no variant level; a newly named version is its own dish and counts as personally new (Q22).
23. **Answered by D064 (2026-12-23):** Nosh loosens its own rules first, then says that nothing fits (Q23).
24. Planned schema details. How variants are stored is **answered by D046** (no variant level). System-superseded proposals, correction events and the existing proposal columns are **answered by D064 (2026-12-23)** (Q24).
25. **Answered by D057 (2026-12-22):** an offering leaves the index when the menu behind it expires (since D076 a menu has an expiry only if its source's terms set one), and is deleted when its only source is purged (Q25).
26. What "scheduled eating time" means when the schedule stores a window (Q26).
27. When the pick is prepared, how long it stays valid, and what shows before one exists (Q27).
28. The exact rule for counting first-pick meals (Q28).
29. How pilot conversations are recorded and what participants are told (Q29).
30. Whether text messages become a second delivery channel (D045, proposed), and if so the provider, cost, consent, and reply details (Q30).
31. Dine in or takeout/delivery (D050): whether choosing delivery changes which offerings are eligible. Which delivery app comes first, and what shows without a link, are **answered by D060 (2026-12-22)** (Q31).

## 18. Exit criteria for this phase

These criteria are proposed, not a recorded decision. They extend the "Definition of MVP done" in `IMPLEMENTATION_HANDOFF.md`, which covers the first complete loop. Proposed: this phase is complete when:

- the first complete loop works for the private cohort in Downtown San Mateo: dish onboarding → dish-and-branch suggestion → scheduled delivery → actual-dish confirmation → immediate discovery reward → updated profile with a minimal avatar and journal;
- all core events in §10 are recorded and auditable;
- the rules "never break a constraint", "never silently replace an accepted proposal", and "a retry never creates a second reward" are covered by automated tests;
- the pilot main measure (confirmed first-pick meals, including week two), the discovery measure, and the guardrails can be calculated;
- the source experiment has reported, so supply and budget can be decided.

## 19. Naming decision

The product name is **Nosh** (D001). It is short, food-native, works as an action, and conveys the desired approachable cue.

Rejected candidates were Forage, Tuck, Crumb, Morsel, Savor, and Bite. The name has not yet been checked for trademarks, domains, App Store conflicts, or social handles. That check is required before public launch or investment in brand assets.
