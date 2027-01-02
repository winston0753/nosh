# Project Notes

## 2027-01-02 — No exact distances, and deletion after the pilot (D079)

Branch `privacy/distances-and-retention`, from `main` at `0e581a8`. Server, plus one line on the restaurant card. **Not deployed. No pilot end date is set, so nothing will be deleted.** D079's choices are the agent's and await the owner.

- `app/places/coarsen.py` turns the point of a restaurant session into the centre of a 0.005 degree grid cell, in the first lines of `get_or_create_session`. Dropping `distance_meters` alone would not have been enough: the stored distance score and total score held the same distance.
- Migration `0014` removes `distance_meters` from stored proposals and queues. The API still has the field, always null. The card shows the cuisine alone.
- Migration `0015` adds `pilot_retention` (one row). `app/retention/` checks 30 seconds after each start and daily; `jobs/delete_after_pilot` does the same by hand.
- `delete_product_data` is now `_delete_rows` and a commit, so that the deletion after the pilot can leave an empty profile in the same transaction. Without that, a user whose sign-in could not be deleted would be unknown to the next run.
- The log lines use Uvicorn's logger. The app sets up no logging of its own, so an INFO line from any other logger is never printed.
- Changed after an independent review: product data goes for everyone before any sign-in does; sign-ins that Supabase does not know are counted apart, and while nothing shows that it is the right project the users' IDs are kept until the owner runs the job with `--identities-already-gone`; what is left is counted at the end; the job refuses an address without TLS; the job names the database and Supabase host it acts on; removing the setting removes the record at once; an interrupted run leaves a trace; the host of a Supabase project that has deleted a sign-in, or that the owner vouched for with the flag, is saved with the end date, so that a phone writing with a token that outlived its sign-in does not cause an error at every check; the job exits with 1 when another run is at it; and a distance that an old server wrote during the deploy is dropped from the queue.
- `PILOT_END_DATE` takes only YYYY-MM-DD. Pydantic alone would read `1767225600` as a date.
- Existing test changed: the one that compares the queue with one-at-a-time ranking now ranks from the cell's centre too.
- **Known limits:** the check needs the server awake, and the Supabase project not paused. People with a sign-in and no rows are not found. Logs, email records and backups are not touched. The identities have only been deleted from a fake in tests.
- **Known issue, not fixed here:** a session request whose coordinate is NaN or Infinity gets a 500 instead of a 422. Found in the review; older than this change.

## 2027-01-02 — After-lunch answers wait on the phone until the server has them (D078)

Branch `server-source/keep-lunch-answers`, from `main` at `0e581a8`. App only, and only with `EXPO_PUBLIC_NOSH_SOURCE=server`; no API, migration or dependency change. **Not built or uploaded, and not yet run on an iPhone.**

- `src/server/answers.ts` has the entries (`nosh.server.answers.v1`, by account number) and `AnswerSender`, which sends them one at a time. `useAnswers.ts` ties it to the signed-in account, the query cache and `AppState`.
- `useServerMeals` now only writes an answer down. Corrections still go straight to the server. `showMeal` in `queries.ts` is what both use to show the server's meal; it no longer makes a list of one when the journal is not loaded.
- Confirm and enjoy events can carry `unsent` (`sending` or `kept`). Only the server source sets it, so the phone's own event log and screens are as before.
- The saved lunch has a new optional field, `goId`, the number of the accepted pick.
- A start without a connection used to offer "I'm back" for today's lunch and then could not save the answer. It can now, also after 3 PM, when Today has moved on to tomorrow: each Go is kept until its day ends (`nosh.server.goes.v1`, in `cache.ts`).
- The line about a waiting answer stands above the buttons, so that they do not move when it comes (measured in Chrome for "Did you enjoy it?"), and the app asks for it to be read out once. VoiceOver itself has not been tried.
- On the server, `app/meals/` already commits once for each request and repeats are safe; only a test that sends both answers twice was added.
- Existing tests changed: one in `hooks.test.tsx` expected the question to stay when there is no connection, and one expected a first try to fail when the lunches were not loaded. Both are the point of this change.
- Looked at once in Chrome at 375 × 667, in a copy of the app with the tests' stand-in server and stand-ins for the keychain and notifications: both answers given offline, a reload, and both sent once when the server was back. The real API was not part of that.
- React Native's `Alert` shows nothing in a browser, so the message about a refused answer can only be seen on a phone.

## 2026-12-26 — A different direction each day, a question after lunch, and limits (D077)

Branch `tastemap/variety-and-settings`, from `main` at `d5a8269`. Personal build only; no API, migration, event, storage-key or dependency change. **Not built or uploaded, and not yet run on an iPhone.**

- `src/personal/variety.ts` has the new ranking rules; `rank.ts` uses them when it gets a `turn` (the date and the last lunches, from `pastPicks` in `recent.ts`). Today and the reminders always pass one. The old ticket does not, and ranks as before.
- `__tests__/variety.test.ts` plays 20 weekdays on invented dishes, and on the private data file when there is one: `NOSH_PILOT_DATA=/path/to/data.json npx jest variety`. The old rule passed its own tests and still gave four curries in a row, so look at whole weeks when changing a number.
- The likeness lists are cut to the nearest dishes, so one of two dishes can list the other but not the reverse (6,863 times from 0.2 up in the Bay Area file). `likeness` looks both ways; the caption does too now.
- Median time for the three picks of a lunch, in node inside Jest, before and after: 2 and 3 ms in the largest real area (85 restaurants, 25 loved dishes); 4 and 15 ms in the invented one with 257 restaurants. A week of reminders takes 11 and 44 ms. How each dish stands to the loved ones is kept with the `turn`, because the three picks ask for it three times.
- `checkIn.ts` and `useCheckInSync.ts` schedule the question after lunch, with their own IDs (`nosh-ate-…`), from the slide on (`onWay` in `PersonalProvider`): the user often leaves for a maps app, and iOS may then stop this one.
- A review on the same day fixed three things: the question was not scheduled when the user left within the five seconds to undo; a tapped check-in that woke the app could open only Today, or a question that closed at once, because the app still had the time at which it fell asleep (`catchUp`); and saving today's first pick could change the second and third, when it dropped a pick shown more than a week ago.
- `limits.ts` filters the data in `PersonalProvider`, so ranking, reminders, map and pinning needed no rule of their own. `everywhere` keeps all dishes, for the after-lunch answers. The limits make new restaurant objects, so branches are now compared by name and address.
- `prototypes/lunch-pick/add_limits.py` marks a finished data file, with the server's `food_limits.py`. Its tests are in `services/api/tests/test_add_limits.py`. Run it last.
- Existing tests changed: `repeats.test.tsx` and `homeScreen.test.tsx` had invented dishes that are cousins or equally well known, which the new rules treat differently.

## 2026-12-26 — Menus no longer expire (D076)

Branch `menus/no-expiry`, from `main` at `d5a8269`. The owner asked for it. Server only. **Not deployed:** until it is, the live server still has the old dates (around 2027-01-21).

- Migration `0013` makes `menu_items.expires_at` optional and empties it. It drops the column and adds it again: an update would rewrite every row, and the live database is small.
- The loader sets an expiry only with `--expires-after-days`. The purge by source is unchanged.
- Loading a pull again that was stored before the migration changes nothing.
- After the deploy, the server cannot be rolled back to older code without losing every dish suggestion (D076). During the deploy itself this lasts only until the new machine starts.

## 2026-12-26 — The app branch joined to the server's area work

`server-switch/app` now contains `server-switch/nearby-options` (D072), so that both can go into `main`. Two decisions were called D067: the server's, already on `main`, keeps the number, and personal mode's onboarding and after lunch is now D075. Only the number changed.

## 2026-12-25 — The app joined to the server, behind a setting (D074)

Branch `server-switch/app`, on top of D071. App only; no API, migration or dependency change. Off by default. **Not built or uploaded, not run on an iPhone, and not connected to the deployed server.**

- `src/personal/source.ts` is the one place that chooses. `src/server/ServerRoot.tsx` asks for the sign-in, `Account.tsx` decides what an account still has to be asked and then gives the screens its history and settings through `PersonalContext`, and `MoveIn.tsx` has the questions. `screenToday.ts` turns the server's Today into the words and buttons the screens draw.
- New build profile `server` in `eas.json`; new setting in `.env.example`.
- `AuthProvider` now sends a token only for its own user. With `keepOffline` (server source only) it also keeps the user signed in without a connection: Supabase reports no session when an old one cannot be renewed, which would have shown the sign-in.
- The older schedule screen reset the price limit, because it left it out. It now sends the stored one back.
- Checked in a browser against the real API with invented data, at two phone sizes: every step from sign-in to the journal, no connection, a pick that is gone, a price raise, a holiday, a closer pick the next morning, erase and start over. Fixed after looking: the words under "Where's lunch?" were too long for their space, the slow start claimed to know that the server had been asleep, and a holiday told the user to change their limits.
- Tests stand where `fetch` is (`src/server/__fixtures__/fakeServer.ts`), so the real client is under test. `src/server/__tests__/app.test.tsx` drives the whole app.
- After joining the small fixes (D073): the questions wait for the lunch's day and close with it, also when a link comes before the server's lunches are loaded. You lists loved dishes from the account; no `unlove` is sent or saved.
- Fixed in review: signing out without a connection could leave an old Supabase session on the phone, so the next start signed the user back in; two settings changed at once could lose one; an answer to a lunch that was not loaded yet could never be saved; the first account could see another account's pins while its own were loading; a sign-out that failed left "One moment" on screen for good.
- Signing out uses a private function of `@supabase/auth-js` (`_removeSession`), because there is no public one. `authProvider.test.tsx` runs Supabase's own code, so an update that changes it fails there.
- Still open: an iPhone run, real email codes, real notifications, and a slide and swipe by hand.

## 2026-12-25 — Small fixes after the review (D073)

Branch `tastemap/small-fixes`, with `personal/walking-distance` (`0ec1cc2`, D071) merged in. Personal build only; no API, migration, ranking, storage-key or dependency change; one new event type, `unlove`. **Not built or uploaded, and not yet run on an iPhone.**

- Names on the map no longer cover pins, towns or each other. `placeLabels` in `map/labels.ts` tries places under, above and beside each town, on one line or two, and cuts a name only when nothing else fits. Region names step aside too.
- After Not today, the road no longer shows through the faded dish: the painting has a backing in the background's color.
- The kung pao cut-out has its whole plate again.
- Tomorrow's lunch can no longer be logged tonight. `canAnswer` in `events.ts` is the one rule: from the start of the lunch's own day, by local date, whatever time was chosen. The event store throws `LunchNotYetError` for an earlier answer, whatever the screen does. A false lunch already on the phone stays there: nothing removes single lunches.
- `lovedDishes` in `events.ts` is the one list of loved dishes, for You, the ranking, reminders and the map. `tally` in `afterLunch/logic.ts` is the one count, for the payoff and You.
- The canvas tells the screen where it put the names (`onNames`), and `map/targets.ts` works out the tap areas, also while pinning in onboarding. Until the names are placed, or without a map, the old areas under the bowls stay.
- A question still open at 3 PM or on a later day closes. "Did you enjoy it?" moves to the reminder pill, in memory only, because the pill otherwise covers only lunches with no answer at all.
- The map keeps its last four sets of name places (`placeLabelsOnce`), because every saved event makes a new, equal list of towns. Without a JIT, as on the phone, one set takes about 40 ms in Node on a computer, and up to 160 ms; it runs only when the map changes.
- Existing tests changed: those that answered a lunch before its day now run on that day or later; the one that kept a question open past 3 PM now expects it to close. The tests that compare the old and new after-lunch screens pass unchanged.
- `npx expo install --check` and `expo-doctor` were not run: this network refuses Expo's servers, and no dependency changed.

## 2026-12-25 — Many areas in one data file (D071)

Branch `personal/walking-distance`, on top of D070. Personal build only; no API, migration, event, storage-key or dependency change. **Not built or uploaded, and not yet run on an iPhone.** The larger data file is made elsewhere and is not in a build yet.

- New optional data fields: `ready`, `credits` and, on a restaurant, `chain`. Old files load unchanged.
- The list of areas is one component (`AreaPicker`) for You and onboarding. Its search field is the one onboarding used for dishes, now `components/SearchField.tsx`. `Sheet` now stays above the keyboard.
- A list a sheet is opened from also gets the first tap in that sheet, so the You tab and the settings screen need `keyboardShouldPersistTaps="handled"` too.
- `__fixtures__/manyAreas.ts` makes invented data at the top of the expected size. Median times in node, inside Jest, for the largest area (246 restaurants, 25 liked dishes), before and after: `buildAtlas` 89 and 6 ms; `lunchPicks` 42 and 8 ms; `planReminders` 85 and 7 ms; the next day's map 99 and 9 ms. A first map took 225 and now 26 ms with a long history, which only happens when the saved map is lost.
- Old and new code were compared on some 500 maps and 120 rankings of invented data without chains: the same answers.
- Found while checking moves between areas: a pick made at home stayed in front at work, because D070 keeps picks across a border up to 7 km from the area; and the map kept untried dishes the new area does not serve. Both are fixed (D071, defaults 4 and 5).
- Found in review, with the larger data: `areas.json` had Mountain View near Martinez and no points in El Cerrito, because the source of the outlines has only other places of those names. Someone in Mountain View was taken to be in Los Altos or Palo Alto. Both now have points placed by hand (`gen_areas.py`).
- `add_areas.py` now writes the town in an address when it is not the area's first one ("…, Millbrae, CA"). Without it, directions went to that street in Burlingame.
- Not measured: how long an iPhone needs to load a file this size. Hermes compiles invented data of the full size (8 MB) to 5 MB. The keyboard over the list can only be judged on a phone.

## 2026-12-25 — Picks by walking distance (D070)

Branch `personal/walking-distance`, from `personal/location` (`e1eb3e2`). Personal build only; no API, migration, event or dependency change. **Not built or uploaded, and not yet run on an iPhone.**

- New code: `src/personal/area/nearby.ts` (pure) and `scripts/add_places.py`, which writes each restaurant's point into the private data. Without points the order and the card stay as they were.
- One new storage key, `nosh.personal.early.v1`: picks shown before the day of their lunch, which may still give way to a closer place on the day (D070, default 10). Erase removes it.
- `usePersonal()` now has two lists: `data`, the lunch area's restaurants, for reminders, the map and onboarding; and `nearby`, for Today, which can reach across the border. `phone.ts` is still the only file that asks for a position.
- Today waits up to 2.5 seconds for the position before the first pick of a lunch, because a pick on screen stays. This also applies when the app comes back to the front, not only at launch.
- A reminder's pick leads from the second the reminder is due, while the app is open too, not at the next half-minute tick.
- “Picks are from …” is not shown over a pick from across the border.
- The permission text in `app.json` now mentions the walk. `npx expo install --check` and `expo-doctor` did not run, because the network refused Expo's server.
- Fixed from D069: 7 points in `areas.json` lay outside the Bay Area, because their towns share a name with places elsewhere in California. Someone there would have been told they were in a Bay Area area.

## 2026-12-25 — Lunch area from the phone's location or picked by hand (D069)

Branch `personal/location`, from `tastemap/onboarding-afterlunch` (`99f3c3d`). Personal build only; no API, migration, ranking or event-ID change. **Not built or uploaded, and not yet run on an iPhone.**

- New code: `src/personal/area/` and `src/personal/onboarding/AreaStep.tsx`. `scripts/gen_areas.py` builds `areas.json` from public outlines; it needs shapely, scipy and numpy.
- `PersonalProvider` hands every screen only the restaurants of the lunch area, so ranking and reminders are unchanged code. A Go now also saves the area's city, for the map and delivery links.
- `expo-location` `~58.0.24` is new (the version SDK 58 names), so this needs a new native build. `npx expo install --check` and `expo-doctor` did not run, because the network refused Expo's server.
- To add an area's dishes, give its restaurants an `area` in the bundled data. `build_data.py` does not write one yet.

## 2026-12-25 — Picks near the user, on the server (D072)

Branch `server-switch/nearby-options`, from `main` at `1e79d3e`. Migration `0012`. Server only: no app change, nothing deployed, and no real offering published.

- **The idea:** the position never leaves the phone. The server lists what the next pick could be, and the phone picks the one that is close. The chosen restaurant hints at where the user is.
- **New routes:** `GET /v1/areas` and `POST /v1/suggestion-options`. `offering_id` when opening a session and with Another. A session can move to another area.
- **Ranking:** `dish_v2`. A chain counts 0.7. The options and the server's own pick come from one function.
- **Place facts:** `exact_point` and `chain`, optional in `places.csv`. An unknown area id is refused. The job now writes in a few large statements: 5,000 restaurants with 35,000 hours took 4 seconds on a local database.
- **Next lunch:** opening it early already worked for any active day; there are tests for it now.
- **Also fixed:** a query with more than 32,767 dishes or offerings would have failed, because PostgreSQL limits the values in one statement.
- **Added after the first review:** `after_another` lists what could follow an Another. A price raise takes an `offering_id`, and the options take `price_limit_cents`. With `repick`, a pick made the evening before gives way on the day itself to a closer one, with the reason `closer_pick`; it then counts as never shown. Pending meals carry the restaurant's address.
- **Awaiting the owner:** the choices in D072.

## 2026-12-25 — The live server updated, and the first real dishes published

The owner approved and ran it.

- The live server runs PRs #38 and #39, at migration `0011`.
- The areas and opening hours of the downtown San Mateo restaurants are loaded. Those without known hours are never suggested.
- The approved downtown San Mateo dishes are published, and `OFFERING_PUBLISHABLE_SOURCES` is `mealme` there. Agents reviewed them on the owner's delegation, from menu text only. MealMe has still not confirmed that its data may be used (D042, D057).
- Checked from outside: healthy, the new routes are there, and requests without a valid sign-in are refused. Not tested: a real sign-in, a real suggestion, or an account deletion.
- **The menus expire around 2027-01-21** (the loader's placeholder of 30 days). The dishes then leave the index until a new pull is loaded and mapped.
- The app does not use the live server yet.

## 2026-12-24 — Onboarding and after lunch in the taste map design (D075)

Branch `tastemap/onboarding-afterlunch`, from `personal/san-mateo-approved` (`55e8fa7`). Personal build only; no API, migration, ranking, storage-key or event change. **Not built or uploaded, and not yet run on an iPhone.**

- New code: `src/personal/onboarding/` and `src/personal/afterLunch/`, with the after-lunch sheets in `src/personal/home/`. `app/personal/confirm.tsx` only sends the user to the home screen's questions.
- The old onboarding, "On your way" and after-lunch screens are kept as test fixtures (`src/personal/__fixtures__/`). `afterLunch.test.tsx` and `onboarding.test.tsx` drive old and new against the same storage and compare what is recorded.
- You → Developer → Replay onboarding shows the flow without saving anything (builds with `EXPO_PUBLIC_NOSH_MAP_TEST=1`).
- Checked as web screenshots at two phone sizes. The keyboard, gestures, map memory and animation speed can only be judged on a phone. `npx expo install --check` and `expo-doctor` did not run, because the network refused Expo's server; no dependency changed.
- An independent review then fixed: a double tap that answered the next question; a double tap on Done or Back while changing dishes, which went back twice; tomorrow's pick counting as shown while a question covered it at 3 PM; the replay's home screen being open to VoiceOver, whose switches would have reached the real reminders; and a flight to Today that ignored a tab chosen just before it.

## 2026-12-24 — Lunch-pick data takes the approved San Mateo dishes (D066)

Branch `personal/san-mateo-approved`, from `tastemap/today`. Personal build only; no API, migration or ranking change. **Not built or uploaded, and not yet run on an iPhone.**

- `build_data.py` has new options: `--decisions` with `--pull`, `--line-fixes`, `--catalog` and `--hours`. `decisions_csv.py` makes the decisions file from the workbook. Commands are in `prototypes/README.md`.
- The decisions are 490 approvals and 66 rejections made by agents; every approval has an offering. The data goes from 32 to 51 restaurants, 507 to 874 offerings and 384 to 621 dishes. No dish record is lost.
- Four earlier matches are dropped because the review gave their menu line to another dish; the build prints them.
- After a review of the first version, menu lines are compared by their words, without item codes, punctuation or a second language. That gave 21 more approved dishes the restaurant's own price and wording. An approved dish now shows the reviewed line before the restaurant's other lines for it, and a line that serves two or more gives no price. 98 offerings changed; every change was read.
- Showing the reviewed line first has a cost: 22 approved dishes changed from an own price to a delivery price, because the own menu has no line with the reviewed words. For some it has the same dish in slightly other words (as "Moon-pie" for "Moonpie").
- Two approved dishes at one restaurant were children's meals that no rule could tell from the adult ones. They are corrected in a private file, read with `--line-fixes`.
- At the 43 restaurants with hours there are 345 dishes to suggest for lunch (mains, 277 different ones); 187 of them have a painting.
- **Pictures:** 25 new paintings and cut-outs, 135 in all; the cut-outs are now 12.9 MB. Five pale plates and bowls needed a hand-fitted rim (`RIMS` in `cut_dishes.py`), and the plate of 2012 runs off its painting's left edge.
- **Hours are missing** for 8 of the 51 restaurants even with the hours gathered on 2026-12-24, so the app never suggests those.
- The app's notes on where menus come from and what was reviewed were corrected.

## 2026-12-24 — Taste map: swipes between tabs work on Today's card

Branch `tastemap/today`. Found by the owner on the TestFlight build of `c581bee`. **Not yet run on an iPhone.**

- Only the words of an unanswered pick could be swiped; after Go, face down, skipped, "today's three" and "nothing open" could not. One swipe area now covers Today's whole card in every state, and the "did you eat it?" pill. The slide bar keeps its own drag: the tab swipe waits for it.
- `homeScreen.test.tsx` checks each state, with stand-ins for the gesture library.

## 2026-12-24 — After-meal answers on the server, part of Milestone 5 (D068)

Branch `milestone-5/after-meal-answers`, on top of `milestone-3-4/dish-suggestions`. Migration `0011`. Server only: no app change, nothing deployed, and no real offering published.

- **Answers (`app/meals/`):** ate the pick, ate something else (a catalog dish or typed words) or did not go; then enjoyed, not enjoyed or skipped. The first answers stay, and corrections are appended. Lists: the journal, picks still waiting for an answer, and the restaurant's other dishes.
- **Worked out, never stored:** whether a dish was new, whether it was the first pick, and which dishes are paused.
- **Suggestions** now use what the user ate and enjoyed. A dish that two people did not enjoy at one restaurant is paused until the owner resumes it with `jobs/review_offerings`.
- **API contract:** `POST /v1/visits` refuses a dish pick (`422 dish_proposal`).
- **Deletion** of product data or the account removes the answers. A menu purge keeps them.
- **Not built:** rewards, cosmetics and the avatar; the change of the older services to one commit per request; storing dine in, takeout or delivery; notifications; app changes.
- **Awaiting the owner:** the choices in D068, among them how "I ate something else" works for now (question 13). The counting rule for first-pick meals stays open (question 28).

## 2026-12-24 — Milestones 3 and 4 on the server: dish onboarding and suggestions (D067)

Branch `milestone-3-4/dish-suggestions`, from `main` at `7d54bce`. Migration `0010`. Server only: no app change, nothing deployed, and no real offering published.

- **Onboarding (D063):** seven food limits, loved dishes, well-known dishes to pin, and dish search. Both kinds of deletion remove the answers.
- **Price:** `price_limit_cents` in the meal schedule, $25 by default. The old `price_ceiling` stays, accepted and unused.
- **Suggestions (D064):** a session opened with a pilot `area` suggests dishes with `dish_v1`. A dish that can no longer be eaten is replaced when the app asks again. When nothing fits, the answer says why and may offer a higher price for that meal. Sessions opened with a `location` still suggest restaurants.
- **New job:** `jobs/load_place_facts` loads each pilot restaurant's area, hours, the owner's yes or no, and dishes that are not a meal there.
- **Checked against the real catalog**, outside the repository: the similarity matches the lunch-pick prototype's. A full trial through the API on real data is still to do.
- **Not built:** confirmed meals and what they teach, the pause after two people did not enjoy a dish (both Milestone 5), notifications, and app screens.
- **Awaiting the owner:** the choices in D067. Question 26 (the scheduled eating time) stays open.

## 2026-12-24 — The API is deployed (D030)

Branch `deploy/fly-api`, from `main` at `48010fa`. No migration, route or ranking change. Deployed by the owner to Fly.io (`nosh-api-winston`, San Jose) with the existing Supabase project, through the session pooler. The catalog, restaurants, menus and offerings were copied from the owner's development database; all row counts matched (376 MB of the Free plan's 500 MB). Nothing is published, and no app build uses the server.

- **Added:** `services/api/Dockerfile`, `.dockerignore` and `fly.toml`, and "Deploy the API" in `README.md`. The image leaves out `jobs/`, which the owner runs from their own machine.
- **Size:** the API used about 80 MB at rest and 110 MB after 800 requests, 40 users at a time, in a container limited to 256 MB; the migration step peaked at 65 MB. So `fly.toml` asks for 256 MB.
- **Fixed for Supabase:** one `DATABASE_URL` now works for both database drivers, which name the TLS option differently; a `%` in the password no longer breaks Alembic; the API opens at most 5 connections (it was 15, about the whole session pooler).
- **PostGIS must be in the `extensions` schema.** Left alone, migration 0001 puts it in `public`, where the `anon` role can then write to `spatial_ref_sys`. `alembic/env.py` now stops with an explanation instead. No merged migration was changed.
- **Checked** on Supabase's own Postgres image (17.6), as its `postgres` role and over TLS: migrations up, down and up, `alembic check`, and the integration tests. On the live server: both health checks pass, requests without a valid token get 401, and Supabase's Data API refuses the product tables. **Not checked:** a real sign-in, account deletion, and the wait when the machine wakes.
- **Open:** the interactive API docs (`/docs`, `/redoc`, `/openapi.json`) are public in production. A database function added to `public` later would be callable through Supabase's Data API, because 0002's default revoke does not cover PUBLIC there; none exists today.

## 2026-12-23 — Taste map: Map, Today and You are the personal home (D065)

Branch `tastemap/today`, from `tastemap/m0-map-risk-test`. Personal mode only; no API, migration or ranking change. **Not built or uploaded, and not yet run on an iPhone.**

- **New:** `src/personal/map/` (regions, permanent spots, the day's 13 towns, roads, camera, Skia drawing), `src/personal/home/` (the screens), `src/personal/taste/` (colors, fonts, words), `useToday.ts` (the old ticket's behavior without its look) and `lunchPicks.ts` (the next picks, by replaying the same ranking).
- **Pictures:** 110 cut-outs, 10.6 MB of WebP, made on a computer by `scripts/cut_dishes.py`.
- **Checked:** Jest mounts the home screen in every state, with stand-ins for the native libraries. The iPhone bundle exports in both modes and `expo prebuild` runs. Today and Map were rendered in Chrome with the real data at iPhone SE, standard and Pro Max sizes; that showed names overlapping on the map (now `map/labels.ts`) and the sticker touching Not today, both fixed.
- **Not checked:** anything on iOS, including WebP pictures, gestures and the Dynamic Island.
- **Fixed after an independent review:** the home screen's swipe callbacks were not compiled for the UI thread (`workletBuild.test.ts` now compiles every file that moves things and checks), and a reminder tapped over another personal screen opened a second home; it now goes back to the open one.
- **Real data:** 178 lunch dishes; the largest region has 27% of them.
- The old ticket is in `src/personal/legacy/`, still tested, not used. The developer's "Map test" row still works.

## 2026-12-23 — Taste map: the map test goes into the personal TestFlight build (D056)

Branch `tastemap/m0-map-risk-test`, with `main` at `48010fa` merged in. **Not built or uploaded yet, and Skia has not run in a native build of this app.**

- The owner asked for the map test to ship in the personal TestFlight build. Until now it showed only in Expo Go and development bundles.
- New build-time switch `EXPO_PUBLIC_NOSH_MAP_TEST=1`, set only in the `personal` profile of `eas.json` and read in `src/personal/mapTest/enabled.ts`.
- The build also needs fresh pilot data (D062): build the data again and copy it in first (README).

## 2026-12-23 — Milestone 3 and 4 questions answered by the owner (D063, D064)

Branch `docs/milestone-3-4-answers`, from `main` at `b19ff1f`. `main` is merged in, and the two decisions were renumbered because PR #36 took D062. **Docs only: no code changed, and neither milestone has started.**

- **D063 (owner):** what onboarding asks. Seven food limits, no allergy setting, and about three loved dishes. Answers questions 10 and 20.
- **D064 (owner):** the pilot's starting rules for ranking. Answers questions 7, 8, 9, 21, 23 and the rest of 24, and question 4 for the pilot. Question 6 gets a starting setting and stays open.
- **Changes to earlier decisions:** the price limit becomes dollars (D026), and the pilot has no live check of opening hours (D034).
- **Needed before Milestone 4:** stored opening hours per branch, the owner's yes or no for each pilot restaurant, and a migration of the price limit.

## 2026-12-23 — Lunch picks: closed places, dishes not served at lunch, wrong prices (D062)

Branch `personal/lunch-pick-bugs`, from `main` at `b19ff1f`. Personal mode and the lunch-pick data build only. No API, migration or product ranking change.

- **How they were found:** a throwaway script ran 5,040 lunches through the real ranking, reminder and event code with the private data, then checked each pick against the captured menus and hours.
- **App:** an app left open since the morning kept ranking for the lunch time set then, so it could offer a place that had closed. The time now follows the clock once it has passed, and past times are no longer listed. A dish eaten at a recent lunch rests like one that was shown. Prices lose stray marks, and "MP" reads "Market price".
- **Data build:** conflicting hours keep only what every page agrees on; trays, children's menus and happy hour are left out by page address too; dinner-only and breakfast-only dishes are marked `lunch: false`; the lunch menu's wording and price come first; prices in cents are converted; long price lists are no longer cut off. The build also takes an output path and writes its date.
- **Tests:** `tests/test_lunch_pick_build.py` runs the build on an invented folder; new Jest tests cover the app changes.
- **Needed for a phone to benefit:** build the data again and copy it in before the next personal build (README).
- **Starters:** a dish listed only under appetizers or starters is marked `lunch: false` too. This was the agent's choice, not yet the owner's.
- **Not changed:** holiday hours are not known, and a menu served only on some days counts every day.
- **Fixed after an independent review:** the top bar kept moving after Go, a page saying "closed" was ignored, and a stub torn just before 3 PM blocked the next lunch's Go (an older bug).

## 2026-12-23 — Open items settled by the agent on the owner's delegation

Branch `docs/2026-12-23-judgement-calls`, from `main` at `79f72c2`. **Docs only: no code changed.** Files: `DECISIONS.md`, `catalog/README.md`, `AGENTS.md`, `IMPLEMENTATION_HANDOFF.md`, `ARCHITECTURE.md` and notes.md.

The owner told the agent to use its best judgement on the items then open, and to merge the privacy work (PR #33, now on `main`). **The agent made the choices below, not the owner, who can revisit any of them.**

- **D061's five choices stay as built.** The data-only delete stays; deletion is immediate and final; nothing replaces Home and Work before the meal area exists; the server neither remembers deleted user IDs nor takes a per-user lock. That last gap is accepted for the private pilot and must be revisited before a wider release.
- **Still open, as a precondition:** the exact distance stored with each suggestion is unchanged, and must be settled before the app sends a real location.
- **D061 stays partially implemented.** Missing: the policy and its address, the server key, and one deletion against a real sign-in project.
- **D057, row 8:** the cuisine source stands, but its loader is deferred. It would map very few lines, a sizeable share of them wrongly. The row now names two defects in the mapper and a purge rule to deal with first.
- **Catalog 1.2, 1.3 and 1.4** are described in `catalog/README.md`. 1.4 adds 50 dishes, not scored against D053's hidden answer key. The agent also settled two of its questions, Guiso carrero and Balandėliai.

## 2026-12-23 — Privacy work before outside testers (D061)

Branch `privacy/before-testers`, from `decisions/2026-12-22-owner-answers` (PR #32, since merged; `main` is merged in). Migration `0009`; API and mobile changes. No ranking change.

- **Account deletion:** new `DELETE /v1/me/account` deletes product data, then the Supabase identity (`app/auth/admin.py`). A retry finishes a half-done deletion. Without `SUPABASE_SERVICE_ROLE_KEY` it answers 503 and deletes nothing. Settings has "Delete my account" with a confirmation, then signs out. "Delete my Nosh data" stays.
- **Fixed after an independent review:** a wrong key, or one with characters that cannot be sent, deleted product data and then failed on every retry. The server now looks the user up with the key first; if that fails, it answers 503 and deletes nothing. D061's question 4 now also names requests in progress during a deletion.
- **Home and Work points:** migration 0009 drops `saved_anchors` and every point in it. **API contract:** the `/v1/me/anchors` routes and the session request's `anchor` are gone; `location` is required. The app never used either.
- **Logs:** no code logs a coordinate. Database errors could have carried one in their query parameters, so parameters are now hidden.
- **Privacy policy link:** sign-in and both settings screens, from `EXPO_PUBLIC_PRIVACY_POLICY_URL`; hidden while unset.
- **Not done:** the policy and its address, the service-role key, and a deletion against a real Supabase project (tests use a fake). D061 lists five choices awaiting the owner; the one to settle before the app sends a real location is the exact distances kept with each suggestion.

## 2026-12-23 — The owner's answers of 2026-12-22 recorded; a merge sends an offering back to review

Branch `decisions/2026-12-22-owner-answers`, from `main` at `0a1c39d`. No migration, API route, ranking or mobile change.

- **D057 is accepted,** except its row 10 (the menu-mapping evaluation set and pass mark), which stays open while a draft is prepared. The owner changed row 12 (merges) and chose the gathered restaurant lists as the source of cuisines (row 8).
- **Code (D057, row 12):** after a catalog merge, an offering that moves to another dish returns to pending, with its review cleared, and is not published. Before, it kept its approval and stayed published. If the restaurant already offers that dish, that offering's own review stands and covers only the lines it saw; the lines that join it publish nothing until it is reviewed again.
- **Fixed after a review:** an old rejection could hide a moved offering. If the offering already there was rejected and none of the lines its reviewer saw is still on the menu, it now returns to pending too. D059 now says that a pass's routine changes wait until its sheet is answered.
- **Not built: cuisines from the gathered lists.** The list holds a country label, not a cuisine, and its format is defined only by a file outside the repository. D057 says what is needed.
- **MealMe:** the owner lets pilot testers see dishes from its menus before it confirms in writing. The default is unchanged (no source may be published), no licence has been granted, and its rows can still be purged.
- **New decisions, none built:** D058 (the source experiment's pass marks and new sample), D059 (the agent catalog-review workflow), D060 (delivery links) and D061 (privacy work before outside testers).
- **Open questions:** 18 and 25 are answered. 3, 11, 17 and 31 are answered in part.

## 2026-12-23 — D053's pass-mark readings confirmed

Branch `docs/d053-pass-marks`, from `main`. **Docs only: no code changed.** Files: `DECISIONS.md`, `IMPLEMENTATION_HANDOFF.md` and notes.md.

- **Owner (2026-12-22):** "95 should be one score. fine as built." The 95% for the six judgement fields is one pooled score; the scorer also reports each field. The 90% exact-match marks apply to each must-be-right fact in each batch, as D053 is written: with 8 or 9 key dishes no miss is allowed, with 10 one is. No change to the scorer.
- `CLAUDE.md` and `AGENTS.md` still list these two points as awaiting the owner; they are left for the session editing those files.

## 2026-12-22 — Taste map, step 0: the map risk test (D056)

Branch `tastemap/m0-map-risk-test`, from `main` at `adaf9ee`. **Not yet run on a phone.** The owner runs it with `docs/tastemap/m0-checklist.md`.

- New hidden screen `/personal/map-test`, opened from a Developer row in Settings. The row and the screen exist only in Expo Go or a development bundle. Code: `apps/mobile/src/personal/mapTest/`. It reads the pilot data and stores nothing. It is throwaway.
- The map and Skia load only when the screen opens.
- Reanimated, Gesture Handler and Worklets came in through Expo Router at newer versions than SDK 58 expects (4.8.1, 3.5.1, 0.14.1). They are now direct dependencies at 4.7.1, ~3.3.0 and 0.13.3. Skia 2.14.0 is new.
- No existing screen, storage key, reminder or ranking code changed, apart from the Settings row.

## 2026-12-22 — Milestone 2, second slice: offerings, review and mapping

Branch `milestone-2/offerings`, from `main` at `85e3af3`. **No API route, ranking or mobile code changed.** Nothing has run against the owner's development database, and no real offering has been reviewed or published.

- **Migration `0008` (additive):** `dish_offerings`, `offering_evidence`, `menu_questions`. `places` stays the branch registry.
- **Mapping (`app/offerings/`, `jobs/map_menus`):** D054's order, whole names only, no model. It does not use the pull's own matches (`menu_items.dish_id`): among those, "likely" has bare "Fried Rice" as Fujian fried rice.
- **Review and publishing (`jobs/review_offerings`):** CSV sheets, then a separate publish step.
- **Scorer (`jobs/evaluate_menu_mapping`):** with an invented example. The real set and pass mark stay open (question 17).
- **Awaiting the owner: D057,** thirteen choices made where nothing is decided. By default no source may be published.
- **Purge** now also removes offerings, reviews and answers built only from that source.
- **Real scale,** in a disposable database (catalog 1.3; 794 restaurants, 71,600 lines): the job takes about 6 seconds. 11,977 lines map (8,456 by name, 3,452 by alias, 69 by description) to 10,850 offerings at 763 restaurants, 464 of them in downtown San Mateo. 3,287 lines raise 2,671 questions, against D054's expectation that bare generic lines are rare. 56,336 are not in the catalog, drinks and sides included.
- **Against the pull's 14,841 strong matches:** 8,817 map to the same dish, 39 to another, and 5,985 are not mapped, mostly because the line has words the dish's name lacks. Of its 7,429 likely ones, 395 map to the same dish.
- **How good it looks:** one reading of random samples by the agent that built it, not an evaluation. About 5 of 100 name and alias offerings looked wrong or doubtful, mostly aliases ("Veggie Patty" as Jamaican vegetable patty). About 9 of 30 description ones did.
- **The cuisine step is weak.** Tried with a cuisine for 255 restaurants, it mapped 90 lines, and many were poor ("Sausage" as Texas smoked sausage). It never applies today, because no loaded restaurant has a cuisine.
- **Fixed after an independent review:** an old sheet can no longer approve a merged dish or undo a newer decision or answer; answered questions can be listed and corrected; an answer or a bracket no longer hides a contradicting protein; spreadsheets cannot rewrite `seen`; a mapping waits for a catalog merge. The counts and samples above are from before these fixes.
- **Not built:** the San Mateo hand-verified index itself, adapters for other sources, the source comparison, and removal of expired rows. Two known gaps: an extra word stops a match ("Super Burrito"), and combo meals named only "Combo" match a South Sudanese dish.
- **Docs:** `CLAUDE.md`, `AGENTS.md`, `IMPLEMENTATION_HANDOFF.md`, `PRODUCT.md`, `ARCHITECTURE.md` and the introduction of `DECISIONS.md` now describe `main` with this slice merged.

## 2026-12-22 — Public repository clean-up, two rounds

**No behaviour change.** No migration, API contract or ranking change.

- **Round 1 (PR #29):** removed unused code and dependencies, the learning map and the empty decision template; made CI's whitespace step check every committed file (it compared a clean checkout with itself, so it never failed); added signing and credential files to the ignore files; made the setup notes neutral and fixed broken links.
- **Round 2 (branch `chore/public-repo-cleanup-2`, from `main` at `c809aca`):**
  - `AGENTS.md` is now the single full brief. `CLAUDE.md` imports it and keeps only the Claude Code orchestration section, so the two are no longer identical copies.
  - The root `.env.example` is gone; its comments and `CORS_ORIGINS` are in `services/api/.env.example`. `LOG_LEVEL` and the unused settings `log_level` and `sync_database_url` are removed. An existing `.env` that sets `LOG_LEVEL` still loads.
  - The handoff's list of pull requests is replaced by a pointer to Git, GitHub and this file. The layout in `ARCHITECTURE.md` lists the missing files, and `PRODUCT.md` §2 no longer says that the backend knows nothing of dishes.

## 2026-12-22 — Docs brought up to date after PRs #22 to #25

Branch `docs/sync-2026-12-22`, from `main` at `85e3af3`. **Docs only: no code changed.** Files: `CLAUDE.md` and `AGENTS.md` (kept identical), `IMPLEMENTATION_HANDOFF.md`, `PRODUCT.md`, `README.md`, `ARCHITECTURE.md` and notes.md.

- Merged since the last sync: Milestone 1 (PR #22), personal mode's no-repeat rule (PR #23, D055), catalog 1.1's country names (PR #24) and the `menu_items` table with its loader and purge (PR #25). The entries below that say "awaiting the owner's review" were written before those merges.
- **PR #24 (2026-12-21), not recorded here until now:** `app/catalog/vocab.py` gained the 35 country names that catalog 1.1 needs; the loader refused that release without them. `catalog/README.md` describes the release and its known gap against D053's pass mark.
- Milestone 2 has only `menu_items` on `main`. The offering tables, review and the San Mateo index are not built.
- D053's two pass-mark readings still await the owner.

## 2026-12-22 — Expo 58.1.5 and three related patches (D049)

Branch `chore/expo-58.1.5`, from `main` at `85e3af3`. **Only `apps/mobile/package.json`, `package-lock.json`, the version strings in CLAUDE.md and AGENTS.md, DECISIONS.md and notes.md changed.**

- CI's Mobile job failed on `main` at `npx expo install --check`. Updated under D049's rule: `expo` 58.1.4 → 58.1.5, `expo-linking` 58.0.17 → 58.0.18, `expo-router` 58.1.1 → 58.1.2, `jest-expo` 58.0.17 → 58.0.18. No other direct dependency changed; the lockfile also moves packages these depend on.
- Verified here (Node 22.24.0, npm 10.9.9): `npm ci`, `npm run typecheck`, `npm run lint`, and `npm test -- --runInBand` (14 suites, 173 tests) pass.
- **Not verified here, because the sandbox blocks Expo's servers:** `npx expo install --check` ran only in offline mode, against the version list bundled with `expo` 58.1.5 (up to date). `npx expo-doctor` passed 18 of 20 checks; the app config schema and React Native Directory checks could not reach the network. CI must confirm both commands.

## 2026-12-22 — Milestone 2, first slice: provider menu items

Branch `milestone-2/menu-items`, from `main` at `adaf9ee`. Uncommitted, awaiting the owner's review. **No API route, ranking or mobile code changed.** MealMe has not confirmed that its content may be stored (D042). The loader has run only against a disposable test database.

- **Migration `0007` (additive):** `menu_items`, tied to a branch through `place_sources`, with source, retrieval time and expiry, and an unreviewed catalog match (`dish_id`, `match_tier`). No `dish_offering`.
- **Loader and purge (`jobs/load_menus`):** both only report unless given `--apply`. Rules are in `ARCHITECTURE.md` §6; commands are in `README.md`.
- **Suggestions stay on fixture places.** `policy_v0` already drops places without a cuisine, and the loader writes none. That is a side effect, not a rule, so registered branches also get status `unpublished`, which the ranking's `active` filter excludes. A test covers a branch with a cuisine.
- **Expiry of 30 days is a placeholder.** Nothing removes expired rows yet.
- **Dates have no time.** A different menu from the day already stored is left out unless `--replace-same-day`.
- **A purge can leave a place behind** if something refers to it. Its metadata then says its facts came from the purged source.
- **pytest refuses a database whose name lacks the word `test`,** because the integration tests empty tables.
- **Coordinates are ours, geocoded.** In the real pull, each of the 272 stores returned so far has a `location` identical to the search centre, so it is the street address we searched with, not an independent store coordinate.
- **Seen in a real pull:** MealMe gives no menu sections, so `section` holds option-group names. Items priced by option come with a price of 0 and are stored without a price.
- `tests/test_catalog_integration.py` now empties `menu_items` with the catalog tables, because it refers to `dishes`.

## 2026-12-21 — Personal mode: stop repeated picks (D055)

Branch `personal/no-repeat-picks`, rebased on `main` at `46125ec`. **Only `apps/mobile` personal mode, DECISIONS.md (D055, open question 21) and notes.md changed; no dependency changed.**

- `rankLunch` drops a passed dish at every restaurant for that lunch, and halves the score of a dish shown in the past seven days (`RECENT_FACTOR`).
- New `src/personal/recent.ts`: the shown-dish list (`nosh.personal.shown.v1`, by lunch window) and `recentDishes`, which also counts reminders that named a dish and Go / Another answers. Today records a dish once its ticket is on screen; a face-down pick does not count.
- The reminder plan rests dishes the same way, so the week's reminders name different dishes. Picks named by a reminder that fired are now kept for seven days; those still ahead are replaced by each plan.
- An independent review found five issues, all fixed with tests: a cancelled reminder's pick counted as shown, turning the reminder off lost the week's history, a replan could swap the pick on screen, a reminder could name a fourth dish, and zero-score ties always returned the same dish.
- New Jest suite `repeats.test.tsx`; the `mergeAnnounced` test changed to match the seven-day rule.

## 2026-12-21 — Milestone 1: dish catalog schema, loader and evaluation

Branch `milestone-1/dish-catalog`, from `main` at `bf6563c`. Awaiting the owner's review. **No API route, ranking or mobile code changed.** No fact has been reviewed. Catalog 1.0 is loaded only in a disposable test database, not in the owner's development database or Supabase.

- **Tables (migration `0006`, additive):** `catalog_releases`, `dishes`, `dish_aliases`, `dish_ingredients`, `dish_fact_marks`. A dish's ID is its catalog number. Every dish has a mark for each of its 24 facts; all of 1.0 is marked generated. The downgrade drops the five tables and is tested with rows present.
- **Identity (`app/catalog/service.py`):** redirects and merges. A split is just a new dish.
- **Loader (`jobs/load_catalog`):** checks everything first, one transaction, no-op on a repeat, never overwrites a reviewed or source-backed fact, never deletes a dish.
- **Fixed after an independent review (same day):**
  - A load could overwrite facts being reviewed at the same moment. Loads and merges now lock the dish tables before reading, and a load writes only the facts that changed.
  - Which base link a merge or load drops to break a loop is now fixed, and a load repeats what the merges decided. An unprotected link goes before a reviewed one.
  - A new name for a loaded number needs `--rename <number>`; a reviewed name is kept and reported; a merged dish's name is ignored.
  - Names are compared in one way everywhere, never more loosely than PostgreSQL's `lower()` ("İskender" and "iskender" are the same). NUL characters are refused.
  - The order of a list is not a change. Database errors are short messages, without SQL or credentials.
  - The scorer accepts a release that already has a corrected value, and exits with 2 for a batch without a filled `dishes` list.
  - A merge keeps a reviewed aliases mark on the target (intended; now documented).
- **Scorer (`jobs/evaluate_catalog`):** D053's pass mark. The key's v1.1 changes are in `catalog/answer-key-v1.1.json` (22 changes on 20 dishes, generated, unreviewed).
- **For the owner (D053, "Implementation notes"):** confirm that the 95% is pooled across judgement fields; say whether 90% per field per batch is too strict, since with 8 or 9 key dishes it allows no miss.
- **Found in catalog 1.0:** two countries are written in two ways (`catalog/README.md`). Fix in a later release before rewards are built.
- The allowed values were rebuilt from the rules and catalog 1.0, then matched the original `vocab_v1.json` exactly when it was found the same day. A made-up release of 10,095 dishes loaded over 1.0 in about 7 seconds and left the existing dishes unchanged.
- **MealMe:** the owner said on 2026-12-21 to plan as if MealMe permits our intended use of its data. MealMe has not confirmed it and no licence has been granted. Recorded in D042 as a planning assumption; no source is selected.
- The `engine` and `db` test fixtures moved from `tests/test_integration.py` to `tests/conftest.py` so both integration files use them.
- Verified here (disposable PostgreSQL 16 with PostGIS on port 5433): every API check CI runs, the root spike tests and `git diff --check` pass. The mobile checks were not run; `apps/mobile` is unchanged.
- The full catalog 1.0 loaded in about 5 seconds: 5,495 dishes, 330 base links, 43,532 ingredients, 9,714 aliases (9,730 in the file, less 11 that repeat the dish's name and 5 repeated ones) and 131,880 marks. Every field of every record was compared with the file and matched. A second run changed nothing.

## 2026-12-18 — Docs brought up to date; catalog decisions D053 and D054

Branch `docs/sync-2026-12-18`, from `main` at `972d873`. **Docs only: no code changed.** Files: `CLAUDE.md` and `AGENTS.md` (kept identical), `DECISIONS.md`, `IMPLEMENTATION_HANDOFF.md`, `README.md`, `PRODUCT.md`, `ARCHITECTURE.md`, `RECOMMENDATIONS.md`, `catalog/README.md`, `catalog/rules-v1.md`, `catalog/run-report-2026-12.md`, `prototypes/README.md` and notes.md. Files under `docs/` are untouched.

- **D053 (owner):** generated dishes are measured against the existing answer key (the 208 seed dishes, updated to rules v1.1), 8 to 10 key dishes hidden per batch. Must-be-right facts need 90% exact match, judgement fields 95% within one step, automatic checks 100%; a failing batch is redone. Catalog versions are "edition.release"; the 5,495-dish catalog of 2 December 2026 (rules v1.1) is catalog 1.0. Answers the catalog-generation part of open question 17.
- **D054 (owner):** a menu line that names only a generic dish is mapped from its own name and description first, then from the restaurant's cuisine only when exactly one dish fits, otherwise the owner decides once per restaurant. Answers the rest of open question 1.
- Still open in question 17: the menu-mapping evaluation set and pass mark, and the design of the agent review workflow (D047).
- Status lines brought up to date: D050 is built only in personal mode; D051's build is on TestFlight; the real icon landed before the first upload; D052 merged as PR #19; D042 notes the first vendor trial.
- Every root document now says the server product implements none of D032–D054, with the owner-only personal mode (D051, D052) as the one phone-only exception, and that Milestone 6 is still the product's tester build.
- Facts not recorded in the docs until now:
  - PR #9 (2026-12-03): catalog rules and the 500-dish sample in `catalog/`. PR #10 (2026-12-05): `README.md` rewritten. PR #13 (2026-12-06): web prototypes in `prototypes/`.
  - Apple Developer Program approved on 2026-12-13; the app exists in App Store Connect.
  - A first MealMe vendor trial ran on 2026-12-13, outside the repository, on the 40 restaurants: about 18 of 40 found (45%; San Mateo 5/10, North Beach SF 8/10, San Jose 5/10, SoHo NYC 1/10). Results are in the git-ignored `data/pilot/`. No source is selected; MealMe's storage rights are not resolved.
  - The first personal-mode build was uploaded to TestFlight on 2026-12-16 with `npx eas-cli build -p ios --profile personal --auto-submit`, run from `apps/mobile`.
  - PR #20 (2026-12-17) linked the app to its EAS project.

## 2026-12-16 — Personal mode: lunch ticket Today screen and a reminder that names the pick (D052)

Branch `claude/project-thread-a48b8q`, from `main` at `dd1d23c`. Uncommitted. **Only `apps/mobile` personal mode, DECISIONS.md (D052, D051 status line) and notes.md changed.** New dependency: `@expo-google-fonts/young-serif` (dish names).

- Today (`app/personal/index.tsx`, components in `src/personal/components/`) is a no-scroll ticket on a navy ground: dish picture, name, restaurant / open till / price as listed / from. Swipe left or Another records the existing `another` event; three picks per lunch, then an end card (see again = `reset_passes`, or Not today). Go is the red stub: tap or pull to tear; `go` is appended only after a 5-second undo. Post-Go hand-off, confirmation and pending banner keep their event IDs. Journal and Settings are icons; the footer disclaimer moved to Settings.
- Optional face-down reveal (`revealPick`, default on, also for existing installs) with the revealed window remembered.
- The weekday reminder is now one-off notifications for the next 5 weekday lunches (`nosh-lunch-YYYY-MM-DD`): title "Feeling Thai today?" from the pick's home country (`countryAdjective` in `countries.ts`; "Hungry for something good?" when unmapped), body naming the dish, restaurant and closing time; no action buttons. The named pick is saved per window before scheduling and put first on Today. All scheduling goes through one serial queue (`reminderQueue.ts`); Erase wins over an in-flight run.
- An independent review found no high-severity issues; its six smaller findings (after-3 PM reminders on the wrong days, save-before-schedule, stale stored picks, tear during fly-off, Go commit vs busy guard, overlapping schedules) are fixed with tests.
- D049 follow-up (owner-approved): `expo` ~58.1.4, `expo-notifications` ~58.1.12, `expo-router` ~58.1.1, `jest-expo` ~58.0.17.
- Verified here: `npm run typecheck`, `npm run lint`, `npm test` (13 suites, 152 tests), `npx expo install --check` (up to date), `npx expo-doctor` (20/20), `git diff --check`. Looked at in a web preview at SE, 16 and Pro Max sizes (Xcode is not installed, so no iOS Simulator run).

## 2026-12-16 — Dish pictures in personal mode

Branch `personal/dish-pictures`. **Only `apps/mobile` (assets, the personal-mode `DishVisual`, a generated map, a script, a test, `package.json` scripts) and notes.md changed; no dependency changed.**

- 110 pen-and-watercolor dish pictures, generated with Higgsfield, are bundled at `apps/mobile/assets/dishes/{catalogDishId}.jpg` (square, 600–800 px, white watercolor-paper background).
- `src/personal/dishImages.ts` is generated: one static `require` per picture (Metro bundles only static requires) plus `dishImage(id)`. Regenerate it with `npm run gen-dish-images` (`scripts/gen-dish-images.js`) after adding or removing a picture.
- `DishVisual` shows the picture when one exists: full width, 320 high, for the pick and Go cards; a 44×44 thumbnail in the journal, confirmation and onboarding lists. Dishes without a picture keep the flag placeholder. Uses React Native `Image` (expo-image is not installed).
- New Jest suite `src/personal/__tests__/dishVisual.test.tsx`: picture vs. fallback, and the map's keys match the files in `assets/dishes/`.
- Verified here: `npm run typecheck`, `npm run lint`, `npm test` (10 suites, 115 tests). `npx expo install --check` cannot reach api.expo.dev here; with `EXPO_OFFLINE=1` it reports dependencies up to date (offline check; CI runs the online one).

## 2026-12-13 — Expo 58.1.3 and Expo Router 58.1.0 (D049)

Branch `chore/expo-58.1.3`, from `main` at `f621116`. **Only `apps/mobile/package.json`, `package-lock.json`, DECISIONS.md and notes.md changed.**

- CI's Mobile job failed on `main` and on PR 16 at `npx expo install --check`: Expo now expects `expo` ~58.1.3 and `expo-router` ~58.1.0. All 111 Jest tests passed in that job. Updated both under D049's rule; no other package or code changed.
- Verified here (Node 22.23.5, npm 10.9.9): `npm ci`, `npm run typecheck`, `npm run lint`, and `npm test -- --runInBand` (9 suites, 111 tests) pass. `npx expo install --check` could not run here (the sandbox blocks api.expo.dev); CI runs it.

## 2026-12-13 — Real app icon

Branch `personal/app-icon`, from `main` at `3937e2b`. **Only image assets, `app.json`, README.md and notes.md changed; no code or test changed.**

- `apps/mobile/assets/icon.png` is now the owner's Nosh logo (the one used on Nosh socials): 1024×1024 RGB with no transparency, as App Store Connect requires. It replaces the 1×1 placeholder (D048: the owner makes real icons before the first TestFlight build).
- `apps/mobile/assets/notification-icon.png` is a 96×96 white silhouette of the logo on transparent, which is what Android expects; iOS uses the app icon for notifications. The notification accent colour is the logo orange `#ff5a1f`.
- Android `adaptiveIcon.foregroundImage` uses the same icon; the logo's padding keeps it inside the adaptive-icon safe zone.
- Not run: an EAS build. No splash screen change.

## 2026-12-11 — Personal on-device build for the owner (D051)

Branch `personal/on-device-dish-app`, from `main`. Not committed. **The default app is unchanged; the new experience runs only with `EXPO_PUBLIC_NOSH_MODE=personal`.**

- **D051 (Accepted 2026-12-11 by owner):** an owner-only build for the owner's iPhone that runs entirely on the phone: bundled San Mateo lunch-pick data, on-device storage, a local weekday reminder; no server, no sign-in, no push server. The server-backed pilot (D030) and the seven milestones stay as planned. Scoped exceptions (no published index, personal data on the phone, no meal area) apply to this build only.
- **Mobile, personal mode (`app/personal/`, `src/personal/`):** onboarding with dishes you enjoy; Today with one dish at one restaurant and a placeholder `DishVisual` (country flag or initials, colored card); Go / Another / Not today, with Go final for the meal window (D037); "Dine in, takeout or delivery?" (Apple Maps directions, the restaurant's website, or a DoorDash / Uber Eats / Grubhub search as a stand-in, D050); "Did you eat it?" (ate it / something else / didn't go), "Did you enjoy it?", and a "New to you!" moment; journal of dishes and restaurants with visit counts; Settings with tastes, reminder on/off and time, and erase.
- **Ranking:** `src/personal/rank.ts` is a pure port of the prototype's `rank()`. Checked once against the prototype code on the real data: 630 scenarios (every day, every lunch slot, six taste profiles, with tried dishes and an Another) gave identical orderings, scores and reasons. History feeds it: enjoyed dishes join the seeds; eaten dishes count ×0.7.
- **Storage:** an append-only event log in AsyncStorage with deterministic event IDs and serialised writes, so double taps and retries record once; confirmation and novelty run in the same serialised write.
- **Data privacy:** the data file is git-ignored at `apps/mobile/assets/pilot/data.json` (`npm run copy-pilot-data`). `metro.config.js` bundles it only in personal mode (else an empty stub, which shows a "No dish data" screen). A repository-root `.easignore` lets EAS upload that one file while keeping `/data/pilot/` and the other private folders out (eas-cli reads `.easignore` only from the Git root). Tests use an invented fixture.
- **Build config:** `app.json` iOS bundle ID `com.winstontang.nosh` (D029; was `com.nosh.app`), build number, `ITSAppUsesNonExemptEncryption: false`; Android package aligned to `com.winstontang.nosh`. New `eas.json` with `personal` (store/TestFlight, remote auto-incremented build numbers) and `development` (simulator) profiles, both setting `EXPO_PUBLIC_NOSH_MODE=personal`.
- **Dependency:** `@react-native-async-storage/async-storage` 2.2.0, the version in SDK 58's `bundledNativeModules.json`. No Expo, React Native or Expo Router version changed (D049).

### Verification (actual results, Node 22.23.5, npm 10.9.9)
- `npm ci`, `npm run typecheck`, `npm run lint`: pass.
- `npm test -- --runInBand`: 9 suites, 111 tests pass (4 new suites: ranking, event log, reminder, window/links/visual/data/mode).
- `npx expo export --platform ios` (offline) in both modes: bundles build; the default bundle does not contain the pilot data, the personal one does.
- `npx expo install --check` and `npx expo-doctor`: **not run to completion**, as before: the sandbox blocks the Expo API and React Native Directory hosts. Offline, `expo install --check` says "Dependencies are up to date"; expo-doctor passed 18 of 20, and the 2 failures are the checks that need those hosts.
- Not tried on a device or simulator: no macOS or iPhone in this environment. No EAS build was run.

## 2026-12-10 — Go asks "Dine in, or takeout/delivery?" (D050, docs only)

Branch `docs/go-dine-in-or-delivery`, from `main` at `54c22b4`. **Only PRODUCT.md, DECISIONS.md, CLAUDE.md, AGENTS.md, and notes.md changed; no application code, migration, or test changed.**

- **D050 (Accepted, not implemented):** after Go, the app asks "Dine in, or takeout/delivery?" Dine in opens directions in a maps app; takeout/delivery opens the restaurant's page in a delivery app (for example Grubhub) by link, per Project ADR 0005. Nosh never places the order.
- PRODUCT.md §9.7, §10, §15 and §17 updated. New open question 31.

## 2026-12-05 — Expo SDK 58 patch and minor updates (D049)

Branch `deps/expo-58-patch`, from `main` at `e6dae0e` (PR #10). Not pushed. **Only `apps/mobile/package.json`, `apps/mobile/package-lock.json`, DECISIONS.md, and notes.md changed; no application code, migration, or test changed.**

- **Why:** the Mobile CI job's "Expo dependency check" (`npx expo install --check`) had failed on `main` since mid-November, after Expo published more SDK 58 releases.
- **Updated (installed → new):** expo 58.0.19 → 58.1.1, expo-constants 58.0.13 → 58.0.16, expo-font 58.0.10 → 58.0.12, expo-linking 58.0.14 → 58.0.17, expo-notifications 58.1.6 → 58.1.11, expo-router 58.0.26 → 58.0.34, expo-secure-store 58.0.2 → 58.0.3, expo-status-bar 58.0.4 → 58.0.5, react-native 0.88.0 → 0.88.1, react-native-safe-area-context 5.10.1 → 5.11.1, react-native-screens 4.30.0 → 4.30.1, jest-expo 58.0.12 → 58.0.16. No other direct dependency changed version.
- **Left out:** `expo install` also added `expo-font` and `expo-secure-store` as config plugins in `app.json`. That was removed again, so `app.json` is unchanged.
- **`npm audit`:** 33 → 30 findings (28 moderate, 1 high, 1 critical); `--omit=dev` 10 → 6 (4 moderate, 1 high, 1 critical). `npm audit fix` not run.

### Verification (actual results, Node 22.23.5, npm 10.9.9)
- `npm ci`, `npm run typecheck`, `npm run lint`: pass.
- `npm test -- --runInBand`: 5 suites, 70 tests pass.
- `npx expo install --check` and `npx expo-doctor`: **not run to completion.** The sandbox's network proxy blocks the Expo API and React Native Directory hosts. Offline (`EXPO_OFFLINE=1`), `expo install --check` reports "Dependencies are up to date", which Expo itself calls unreliable; expo-doctor passed 18 of 20 checks, and the 2 failures were the two checks that need those hosts. CI is the real test.

## 2026-11-17 — Catalog shape, review, and tester-readiness placement (D046–D048, docs only)

Branch `docs/dish-first-pivot`, after PR #7 (the pivot documents) merged into `main` at `ec69a9e`. This follow-up goes to `main` as a new PR. **No application code, migration, test, or mobile file changed.**

- **D046 (Accepted, not implemented):** each dish has exactly one home country (confirms D039's proposed rule): where the dish, as named, was created; for a fusion dish, where the fusion was created (miso carbonara → Japan). Versions cooked differently are separate dishes with qualified names ("Thai fried rice", "Yangzhou fried rice", "nasi goreng"). Several cuisine tags per dish, which never unlock anything. No separate variant level: what D040 called a variant is its own dish with its own permanent ID, with an optional link to one base dish used only for ranking similarity. Amends D040.
- **D047 (Accepted, not implemented):** the owner reviews catalog discrepancies by hand for now; a later workflow of offline review agents, each with its own evaluation set, is planned but not designed.
- **D048 (Accepted, not implemented):** no general offline write queue. Milestone 5 saves an unsent after-meal confirmation on the phone and retries it with the same idempotency key. Milestone 6 has the EAS/TestFlight build and the Fly.io deployment. The owner makes real icons before the first TestFlight build.
- **Open questions answered:** 19 and 22 in full; 1 (one home country), 17 (who reviews), and 24 (how variants are stored) in part. Still open: how a menu line naming only a generic dish is mapped (rest of 1); evaluation sets, pass marks, version numbering, and the agent workflow design (rest of 17). Question 3's thresholds must be written down before the pilot crawl is analysed as experiment evidence.
- **Pilot data:** gathered locally under `data/pilot/` and gitignored, so it is not in the repository. The gathering skills are committed in `.claude/skills/` (`gather-neighborhood`, `gather-all`). 14 areas, 500 restaurants with menus, about 50,600 menu lines; all generated, unreviewed crawl data from restaurants' own sites, not the hand-verified index. About 120 restaurants needing manual capture, and 9 areas below their 40 target, are deferred by the owner.
- **D045** (text messages) stays proposed and set aside.
- **Files:** DECISIONS.md (D046–D048; D029, D030, D034, D039, D040 status or wording; questions 1, 17, 19, 22, 24), PRODUCT.md, ARCHITECTURE.md, RECOMMENDATIONS.md, IMPLEMENTATION_HANDOFF.md, AGENTS.md, CLAUDE.md, notes.md.

## 2026-11-16 — Text messages proposed as a delivery channel (D045, docs only)

Not committed. **No application code, migration, test, or mobile file changed.**

- **D045 (Proposed, awaiting confirmation):** SMS as a second delivery channel of the planned notification worker, not a separate feature. Push comes first in milestone 6, with a channel field designed in from the start; SMS starts one-way with a link into the app; keyword replies, if ever added, follow D037, D038 and D041; the phone number is personal data (verified, never logged, deleted with product data); explicit opt-in with STOP/HELP.
- **Not checked:** SMS provider prices and registration timelines. No cost figure is assumed (D043 is still open).
- **New open question:** 30 (SMS details).
- **Files:** DECISIONS.md (D045, question 30, last-updated date), PRODUCT.md (question 30), notes.md.

## 2026-11-12 — Pilot promise and measures (D044, docs only)

Not committed. **No application code, migration, test, or mobile file changed.**

- **Promise:** "When lunch crosses your mind, Nosh already has one specific dish at a nearby restaurant worth saying yes to."
- **Agreed:** the pick is ready before the notification; Go, Another, Not today, and the after-meal confirmation stay, with no recurring questions added; one pilot conversation question per participant; the main behavioural measure is confirmed first-pick meals, including week two; a dish the person had already chosen is a taste match, kept apart from a decision Nosh helped make; D033 stays as the separate discovery measure; the familiar/new balance stays open.
- **Assumptions to test:** the nudge about 15 minutes before the scheduled eating time; that first-pick meals are the right measure; that one conversation is enough.
- **New open questions:** 26 (what "scheduled eating time" means), 27 (when the pick is prepared), 28 (how first-pick meals are counted), 29 (how pilot conversations are recorded).
- **Unchanged:** pilot area and scope (D042) and everything deferred.
- **Files:** DECISIONS.md (D044; D033 and D035 status lines; questions 6, 12, 14, 26–29), PRODUCT.md, RECOMMENDATIONS.md, ARCHITECTURE.md, IMPLEMENTATION_HANDOFF.md, AGENTS.md, CLAUDE.md.

## 2026-11-10 — Dish-first pivot recorded (docs only, branch `docs/dish-first-pivot`)

Started from `main` at `8422298` (PR #6, meal schedule, merged). Not committed. **No application code, migration, test, or mobile file changed.** Everything below is a decision or a plan; none of it is implemented.

### The pivot
Nosh changes from "one nearby unvisited restaurant" to "one specific dish at a specific restaurant branch", proactively suggested on the user's meal schedule. Nosh Meals and social features are later extension points only.

### Decisions recorded (DECISIONS.md)
- **D031** — cuisine labels from Google place types plus a user-confirmed guess. Accepted 2026-10-26 but never written down or built; now recorded and marked superseded before implementation by D032/D034.
- **D032** — the recommendation unit is a dish at a restaurant branch; it also records the three kinds of suggestion and the seven-milestone order. Supersedes D024 (`policy_v1`, never built).
- **D033** — North Star: confirmed personally-new dishes tried per active user; enjoyment rate is a guardrail; tried and enjoyed are separate. Supersedes D002.
- **D034** — supply is a published dish-offering index built offline; live status and hours are a separate eligibility input; three data classes. Supersedes D021, D022, and D027 as the supply model. Google content other than place IDs is still not stored.
- **D035** — location basis is a user-confirmed coarse meal area (a cell, never a point); a notification names a dish only when one exists. Supersedes D023; amends D017 and D020.
- **D036** — restaurant visits and place states are frozen, read-only history; no dish backfill, no retrospective rewards; a visited restaurant no longer excludes its dishes. Amends D018 and D025.
- **D037** — one session per user and meal window; Go is final; the system may replace only unanswered proposals, recorded separately from user responses.
- **D038** — one commit per request; confirmation writes the dish experience, checks novelty under a per-user lock, and inserts rewards idempotently; corrections are appended events.
- **D039** — a cosmetic unlocks only for a new country; the avatar is computed from valid rewards. The one-home-country-per-dish rule is **proposed, awaiting confirmation**.
- **D040** — catalog identity: dish, variant, alias; permanent IDs; about 10,000 dishes as a founder-hands-on workstream.
- **D041** — LLMs allowed offline only, with their own evaluation sets; meal-time ranking stays deterministic. Amends D006.
- **D042** — downtown San Mateo is the first hand-verified index; a source-comparison experiment of about 40 restaurants; Datafiniti, MealMe, and RelevantData are candidates, not selected.
- **D043** — the ~$50/month budget (D028) is superseded and the new figure is open. Vendor pricing and menu coverage were not confirmed from vendor documentation.

### Documents changed
- `DECISIONS.md`: older entries keep their text with updated status lines; D031–D043 and an "Open questions" list added.
- `PRODUCT.md` (version 0.2), `RECOMMENDATIONS.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_HANDOFF.md`, `AGENTS.md`, and `CLAUDE.md` rewritten to separate what is implemented, what is accepted but not built, and what is historical. `policy_v0` is kept as a labelled appendix in `RECOMMENDATIONS.md`.
- `README.md`: only statements the pivot made false (the product summary, the milestone status table, "Next", the "What is not yet complete" list, and the next-milestone list), plus a heading for a stray leftover audit table.
- Not changed (code is out of scope): a comment in `apps/mobile/app/(app)/index.tsx` still mentions "Milestone 3 step 5".
- `IMPLEMENTATION_HANDOFF.md` no longer says `main` is at `8bf96ff` with the meal-schedule PR open.

### Facts about the code checked for this change (read-only)
- Proposals, the candidate queue, the API schema, the card, and visits are place-shaped; `proposals.place_id` and `cuisine_id` are NOT NULL.
- `build_candidates` excludes places in state `visited` or `not_interested`.
- Go closes the session and empties the queue; a repeat session request returns the existing session whatever anchor it carries.
- Service functions that write commit internally; `confirm_visit` does a full rollback on a uniqueness race; `update_visit` overwrites the rating with no event.
- Notifications are two tables only. No Google provider and no `policy_v1` exist. The app uses a hard-coded SF point and opens Apple Maps.
- "No, I didn't go" and "Remind me later" are client-only. Deletion removes product data but not the sign-in identity.

### Verification
- No tests were run: nothing executable changed. `git diff --check` passes and only Markdown files differ from `main`.

### Open items
- See "Open questions" in `DECISIONS.md`. Milestones 1–7 of the new plan are not started.

## 2026-10-25 — Meal schedule replaces dining contexts (Milestone 3 item 3, branch `meal-schedule`)

Started from `supabase-auth` at `f920d71` (PR #4, open), so this branch stacks on the sign-in work. Not committed.

### Changes
- **Migration 0005:**
  - New tables:
    - `meal_schedules`: one row per user and meal (lunch or dinner) with enabled, window, time zone, active days, a 1–4 price ceiling or NULL, and version.
    - `saved_anchors`: optional Home/Work points.
  - Sessions are unique on `(user_id, meal_window_key)` and gain `schedule_version`, `anchor_source`, and `candidate_queue`.
  - `dining_contexts` is dropped.
  - **Data:**
    - Each user's newest enabled lunch or dinner context becomes that meal's schedule row; brunch contexts are dropped.
    - Duplicate sessions for one window keep only the earliest.
    - Existing sessions get `anchor_source = 'legacy_context'`.
    - Downgrade rebuilds one context per user and meal type.
  - Both directions were exercised with sample rows on the test database.
- **API:**
  - Replaced:
    - `/v1/contexts` → `GET`/`PUT /v1/me/meal-schedule`, a full replacement in which an identical PUT changes nothing, including the version.
    - Onboarding endpoints → `GET /v1/me/anchors`, `PUT /v1/me/anchors/{home|work}`, and `DELETE /v1/me/anchors/{home|work}`.
    - Route count 16 → 15.
  - Enabled meals that share a day may not overlap (`422`, field `meals`), so at most one window is open at a time.
  - `app/contexts/validation.py` moved to `app/schedules/validation.py` and lost `brunch`.
- **Sessions:**
  - `POST /v1/suggestion-sessions` takes `meal_window_key` plus exactly one of:
    - `location`: transient, never logged or stored;
    - `anchor`: `home` or `work`. An unset spot returns `422 anchor_not_set`.
  - Creation locks the user's `meal_schedules` row instead of the context row.
  - Candidates are ranked once at creation within a fixed 1,600 m walking radius (`WALKING_RADIUS_METERS`; `policy_v1` replaces it) and kept in `candidate_queue`. Another advances through the queue, so the anchor point is not needed again (D022).
  - A test checks the queue order equals generating one Another at a time.
  - The queue holds distances, so it is emptied when the session closes and when the user opens a newer meal window.
- **Been here already (D025):**
  - Pulled forward from item 4, because the context-scoped onboarding classification went with contexts.
  - It is a `been_here` proposal response. It upserts the place as visited with `source = been_here` and `was_visited_before_nosh = TRUE`, then advances like Another.
  - It is stored as its own response and replays like Another.
- **Mobile:**
  - New `app/(app)/schedule.tsx` survey:
    - lunch on, weekdays, 11:30–13:30, `$$`;
    - dinner off, 17:30–20:30, `$$$`;
    - day chips;
    - a `$`–`$$$$`/Any ceiling;
    - also reached from Settings.
  - Pure form logic with tests lives in `src/utils/scheduleForm.ts`.
  - The home screen picks the open enabled meal with `openMealWindow` and shows a Been here already link under the actions.
  - The context and onboarding screens were removed.
  - Sessions are anchored at `PLACEHOLDER_LOCATION` (SF Mission, where the fixtures are) until step 5 adds `expo-location`.
- **Expo patch updates:** `npx expo install --check` started failing after Expo published SDK 58 patch releases (expo 58.0.19, expo-router 58.0.26, and six others). These are within SDK 58 (D019) and were applied with `expo install --fix`. `npm audit` fell from 53 to 5 findings, all high, in `@expo/cli` → `node-forge` and `zod`.

### Verification (actual results)
- **API:**
  - ruff lint and format are clean; strict mypy is clean (43 files).
  - 163 unit tests pass.
  - 51 integration tests pass on port 5433, including the migration round trip and 6 concurrency tests.
  - `alembic check` reports no drift.
  - Root spike: 12 passed.
- **Development database:** upgraded 0004 → 0005. It had 1 context, which became 1 schedule row, and no sessions.
- **Mobile:**
  - `npm ci`, typecheck, and ESLint are clean.
  - Jest: 70 passed in 5 suites.
  - `expo install --check` is up to date; Expo Doctor passes 20/20.
- **Not verified:** a walkthrough on a simulator or device.

### Open items
- The price ceiling is stored but not applied; fixtures have no price level. `policy_v1` (item 4) enforces it.
- There is no Home/Work setup screen yet; the API is ready, and the screen arrives with location in item 5.
- Legacy sessions that were still active have an empty queue, so their next Another ends as `exhausted`.

## 2026-10-21 — Supabase passwordless sign-in (Milestone 3 item 2, branch `supabase-auth`)

Started from `main` at `e1d16ca` (PR #3, Expo SDK 58, merged).

### Changes
- **One session owner:** `src/auth/AuthProvider.tsx` replaces the old `useAuth` hook, which created separate auth state in every screen that called it. `src/hooks/useAuth.ts` re-exports `useAuth`, so screen imports are unchanged.
- **Sign-in:** an email one-time code (`signInWithOtp` then `verifyOtp` type `email`). A code works when the email is opened on another device (a PRODUCT.md edge case); a magic link would also have needed deep-link handling. Local-dev UUID mode remains when no Supabase URL and key are configured (`src/auth/config.ts` rejects a half-set configuration or a non-https URL).
- **Session storage:** `src/auth/secureStorage.ts` stores the session in the Keychain, split into 1,800-character chunks (`<key>.0…`, count under `<key>.n`), because SecureStore warns above 2 KB per value. Supabase's own guide uses AES plus AsyncStorage instead; chunking keeps tokens in the Keychain with no extra dependencies. Tokens auto-refresh only while the app is in the foreground.
- **API client:** `NoshClient` takes a token provider and reads the current access token on every request. With no token it fails with `unauthenticated` and sends nothing.
- **Account isolation:** all query keys go through `userKey(userId, …)` (`src/auth/queryKeys.ts`). On any user change, in-flight queries are cancelled and the cache is cleared. Sign-out uses `scope: 'local'` so it works offline.
- **Dependencies:** `@supabase/supabase-js` and `react-native-url-polyfill` (installed via `npx expo install`); a strict `npm ci` still works.
- **Configuration:** new `apps/mobile/.env.example`. Local `apps/mobile/.env.local` and `services/api/.env` (`AUTH_LOCAL_DEV=false`, `SUPABASE_URL`, empty JWT secret) are git-ignored and were not committed. No API code changes.

### Verification (actual results)
- Supabase project: the publishable key returns 200 from `/auth/v1/settings` (a bogus key returns 401); email sign-in is enabled with confirmation required; JWKS publishes an ES256 key.
- API booted with the new `.env`: `/health/live` returned ok; a UUID bearer token and a forged ES256 token both returned 401.
- Mobile: typecheck and ESLint clean; Jest 58 passed (4 suites; +6 storage, +9 provider/client). Removing `queryClient.clear()` makes exactly the 2 cache-isolation tests fail.
- 2026-10-25: a real email-code round trip succeeded on a physical iPhone in Expo Go (API reached over the LAN with `--host 0.0.0.0`).

### Dashboard setup (done 2026-10-25)
- Supabase only allows editing email templates once custom SMTP is configured. Interim sender: a personal SMTP account. Before external testers, move to a domain sender (e.g. Resend).
- **Magic Link** and **Confirm signup** templates now include `{{ .Token }}`.
- The sign-in screen now distinguishes a network failure (supabase-js status 0) from a provider-side send failure and shows the provider message. Previously every non-429 failure said "check your connection", which hid an SMTP misconfiguration.

### Open items
- Replace the personal SMTP sender with a domain sender before testers arrive.
- Pre-existing: API auth errors return FastAPI's `{"detail": …}` body rather than the documented `{"code", "message"}` envelope.

## 2026-10-21 — Expo SDK 53 → 58 (D019, branch `expo-sdk-58`)

Started from `main` at `72bb0fb` (PR #2 merged, CI green including the new `alembic check` step). Not committed.

### Correction
D019 recorded SDK 57 as the latest release. The npm registry shows SDK 58.0.0 shipped on 2026-09-29 (`latest` = 58.0.16), so the upgrade continued to 58 and D019 now says so.

### Steps
Each step pinned `expo`, applied every version from `npx expo install --check`, and reran typecheck, ESLint, Jest, and Expo Doctor.
- **54** — all green (Doctor 18/18). A partial `expo install --fix` failed with an `@types/react` peer conflict and was resolved by setting all expected versions at once.
- **55** — all green (Doctor 20/20).
- **56** — Doctor flagged the known Hermes V1 memory regression (fixed in SDK 57). The updated `eslint-config-expo` added React Compiler `react-hooks/refs` rules: 4 errors in `useVisitConfirmation.ts`, which read `requestRef.current` during render.
- **57** — Doctor 21/21. Fixed the lint errors: the displayed rating now falls back to `mutation.variables?.rating` (the frozen request last sent) instead of the ref, and refs are only read in handlers. A clean `npm ci` then failed: Expo's optional `react-dom` peer resolved to 19.3.1, which conflicts with React 19.2.3. `react-dom` is now pinned to the React version, and the lockfile was regenerated with a strict install.
- **58** — expo 58.0.16, React Native 0.88.0, Expo Router 58.0.24, React 19.3.0, TypeScript 6.0. `jest-expo` 58 no longer installs `react-test-renderer`, so the confirmation-screen suite failed to load. It is now an explicit exact dev dependency (19.3.0). Migrating to `@testing-library/react-native` 14 is a possible follow-up.

### Verification (actual results, SDK 58)
| Check | Result |
|---|---|
| `rm -rf node_modules && npm ci` | ✅ (no `--legacy-peer-deps`) |
| `npm run typecheck`, `npm run lint` | ✅ |
| Jest | ✅ 43 passed (2 suites) |
| `npx expo install --check` | ✅ Dependencies are up to date |
| `npx expo-doctor` | ✅ 20/20 |
| `npm audit` | 53 (25 moderate, 28 high, 0 critical) |
| `npm audit --omit=dev` | 26 (7 moderate, 19 high, 0 critical) |

SDK 58 requires Node `^22.13.0` or `^24.3.0`; CI's `node-version: "22"` resolves to the latest 22.x. No backend, migration, or `app.json` changes.

## 2026-10-20 — Audit, architecture review, and direction change (docs only)

Started from branch `milestone-0.1-correctness-hardening` with the 2026-10-16 hardening pass still uncommitted (31 modified files, root `jobs/` deleted, new tests and modules untracked). No application code, dependencies, or migrations were changed; the development database was not touched. The hardening pass was then committed alone as `109b124` (staged from reconstructed pre-edit document versions so these document changes stay separate); these document changes are not committed.

### Audit findings
- **Expo SDK 53 cannot ship to TestFlight as is:** App Store Connect has required Xcode 26 / iOS 26 SDK builds since 2026-04-28; Expo recommends SDK 54+. Latest is SDK 57 (React Native 0.86).
- **Stale documents (fixed here):** ARCHITECTURE listed `DELETE /v1/me` (actual `DELETE /v1/me/product-data`) and unbuilt device routes without marking them; README said 13 endpoints (16 routes exist), described auth as HS256 only (JWKS is implemented), and required Node 20 (end of life); ARCHITECTURE claimed an OpenAPI-generated client (`packages/api-client/` is empty) and Python 3.12+ (`requires-python` is 3.11+); CI lacked `alembic check`.
- **Code issues confirmed (not fixed; addressed by the planned work):** `highly_rated` comes from fictional `quality_score`; cuisine sampling depends on candidate order and the radius query sorts only by distance; `exclusion_counts` is always empty; `context_fit` ignores meal type; TanStack query keys are not scoped per user; `mutations: { retry: 1 }` applies to non-idempotent context creation; Another reads current context settings; disabled contexts can open sessions.

### Decisions (D019–D028)
- **D019** upgrade Expo SDK 53 → 57.
- **D020** current location first; a meal schedule (weekday lunch default, dinner opt-in) and optional Home/Work fallback spots replace dining contexts.
- **D021** Google Places end to end: live candidates and signals, Google map and attribution, Go opens Google Maps (supersedes D007's Apple Maps handoff and D008's curated catalog).
- **D022** persist only provider IDs and Nosh-owned data.
- **D023** notifications are location-free nudges.
- **D024** `policy_v1`: quality floor, hidden-gem boost, price fit, national-chain penalty, deterministic ordering.
- **D025** Been here already on the card replaces bulk onboarding classification.
- **D026** per-meal price ceiling, no spend tracking.
- **D027** curated-catalog plan retired.
- **D028** ~$50/month budget.

Evidence and quotations are in `docs/research/2026-10-20-place-data-and-map-terms.md`. In short, Apple MapKit and the Apple Maps Server API have no ratings, hours, or price. Google forbids using Places content with a non-Google map (Service Specific Terms §14.2). Foursquare forbids co-mingling its ranking signals with Nosh's own (Master Terms §7.5.7). Yelp starts at $229/month. Overture has no ratings or hours.

### Documents changed
DECISIONS (D007, D008, D017, and D018 statuses; D019–D028), PRODUCT (summary, principle 6, journey, F2–F8, F11, edge cases, non-goals), ARCHITECTURE (stack, layout, components, planned schema, endpoints, notifications, new §17 provider terms), RECOMMENDATIONS (`policy_v1` notice and known `policy_v0` defects), IMPLEMENTATION_HANDOFF and CLAUDE/AGENTS (kept identical; direction change and the new Milestone 3 order), README, and CI (`alembic check` step; Node 22). The 2026-10-19 report moved from `reports/` to `docs/research/` and is marked superseded.

### Open questions
- How a visit's cuisine label is captured for cuisine learning without storing Google-derived data. Recommended: the rating step asks the user to confirm a pre-filled cuisine.
- The real iOS bundle identifier (`com.nosh.app` is a placeholder).
- Whether Google's "modify search results" clause (ToS §3.2.3(g)) covers filtering and re-ranking. Clarify with Google before any public launch.
- Untracked `.agents/`, `skills-lock.json`, `research_notes/`, and two unrelated files in `reports/` are not project material and remain uncommitted.

## 2026-10-16 — Correctness hardening (branch `milestone-0.1-correctness-hardening`)

Started from `main` at `de67821` (PR #1 merged), clean tree, synchronized with `origin/main`. Every finding below was reproduced before it was changed. Not committed.

### Reproduced findings
- Onboarding called `PUT /v1/places/{id}/state`, which always wrote `source=manual`, so `was_visited_before_nosh` stayed FALSE; a later Nosh visit to the same restaurant counted as a North Star "new" visit.
- Confirmation set its rating state before `createVisit` resolved and `onSuccess` navigated away, so "Thanks" never reflected the server; each attempt built a new `visited_at`.
- A user with no onboarding history got `Beta(1, 5)` (default `history_frequency=0.0`), not the documented `Beta(1, 1)`; history was built from every `state='visited'` row, double-counting post-Nosh visits as history and as outcomes, and manual visits updated cuisine preference contrary to D015.
- Contexts accepted `25:99`, unknown zones, `[0, 0, 9]`, overnight and empty windows; sessions accepted `2026-02-30#lunch` for a dinner context.
- `python -m jobs.ingest_places.importer` failed: `ModuleNotFoundError: No module named 'app'` (mixed `services.api.app` and `app` imports).
- Unknown place IDs raised an FK `IntegrityError` (500). First-time place-state writes were SELECT-then-INSERT: 29 of 30 concurrent rounds failed with a primary-key `IntegrityError`. Visit pagination used `visited_at <` only, skipping timestamp ties. Replaying Another returned `next_proposal: null`.

### Changes
- **Onboarding provenance (D018):** new `PUT /v1/contexts/{context_id}/onboarding-places/{place_id}/state` records `source=onboarding`; Been sets `was_visited_before_nosh` permanently; place must be active and within the context radius (`422 place_not_in_context`). The manual endpoint never sets the flag. Responses now include `was_visited_before_nosh`. Mobile onboarding uses the new endpoint.
- **Atomic place states:** `upsert_user_place_state` is one `INSERT … ON CONFLICT DO UPDATE` that ORs the provenance flag; used by onboarding, manual edits, and visit confirmation (duplicate helper in visits removed).
- **Stable errors:** unknown places → `404 not_found` (place-state and visit endpoints). Schema validation now returns `{"code": "validation_error", "message", "field", "detail": [...]}` (FastAPI's list kept under `detail`); `NoshError` carries an optional `field`.
- **Context validation (D016):** `app/contexts/validation.py` (pure). Create and update validate strict `HH:MM`, loadable IANA zones, unique `StrictInt` days 0–6, end strictly after start (overnight still rejected); PATCH re-checks against the stored bound. Session creation checks key date, meal type, active weekday, and the stored schedule.
- **Priors:** `app/recommendations/priors.build_cuisine_stats` (pure). `history_frequency=None` means no history → `Beta(1, 1)`; history only from `was_visited_before_nosh`; outcomes only from proposal-backed visits. Kept as `policy_v0` because this restores the documented policy; earlier sessions created with the buggy prior are not replayable bit-for-bit (dev data only).
- **Responses:** `record_response` returns `RecordedResponse`; replays reconstruct the original result (Another → the proposal it generated at sequence + 1, or `exhausted`).
- **Pagination:** `(visited_at DESC, id DESC)` with a tuple keyset cursor.
- **Importer:** moved from root `jobs/` to `services/api/jobs/` (same uv project and `app` package); supported invocation documented in README; CI ruff/mypy now cover `jobs/`.
- **Confirmation screen:** `useVisitConfirmation` freezes the request on first tap; phases choosing → saving → saved/failed; "Thanks" only on server success (showing the stored rating); retry re-sends the identical body; double taps send once; a link without `proposalId` refuses to write.
- **Docs:** ARCHITECTURE (contracts, auth, pgvector, layout), DECISIONS (D005 wording, D016–D018), PRODUCT (F2/F3), RECOMMENDATIONS (prior provenance), IMPLEMENTATION_HANDOFF (merged status), AGENTS/CLAUDE (kept identical), README, root `.env.example`. Supabase: mobile uses project URL + publishable key; API verifies via JWKS with no shared secret; HS256 secret is legacy-only.

### Tests added or changed
- API unit: `test_context_validation.py` (70), `test_priors.py` (7), `test_job_imports.py` (3).
- Integration (+17): same-restaurant onboarding → Nosh visit excluded from progress; provenance survives reclassification/manual edits; manual edit never sets the flag; onboarding negative paths (404/403/422); unknown place 404; stats with no history / onboarding history / later positive, negative, and manual visits; PATCH window merge; session key consistency; legacy invalid contexts; pagination ties; cursor ownership; Another replay (immediate, other event ID, after the session moved on, after exhaustion, other user); two 10-round concurrency tests for first-time place-state writes.
- Changed: `test_session_key_format_accepted` now uses matching meal types (mismatches are rejected by design); `test_progress_excludes_pre_nosh_onboarding_place` uses the onboarding endpoint; concurrency tests use `RecordedResponse`.
- Mobile: `src/__tests__/confirmationScreen.test.tsx` (7) with local `react-test-renderer` typings. Against the original code, 11 of 12 targeted integration tests and 6 of 7 mobile tests fail.

### Verification (actual results)
| Check | Result |
|---|---|
| Root `uv lock --check`; spike tests | ✅ 12 passed |
| API `uv lock --check` | ✅ |
| `ruff check app/ jobs/ tests/`; `ruff format --check` | ✅ All checks passed; 58 files formatted |
| `mypy app/ jobs/ --strict` | ✅ 46 source files, no issues |
| API unit tests | ✅ 148 passed, 46 deselected |
| `alembic downgrade base` → `upgrade head` → `check` (5433 only) | ✅ "No new upgrade operations detected"; head 0004 |
| Integration + concurrency (5433) | ✅ 46 passed |
| Importer via documented invocation (5433) | ✅ "Fixture data loaded." |
| Mobile `npm ci`, typecheck, ESLint | ✅ |
| Jest | ✅ 43 passed (2 suites) |
| `npx expo install --check` | ✅ Dependencies are up to date |
| `npx expo-doctor` | ✅ 18/18 |
| `git diff --check` | ✅ |

No migrations were added. The development database (5432) was not modified.

### Open questions
- Should session keys be bounded to a window around "today" in the context zone? Not enforced (D016).
- Onboarding Been is irreversible by design (D018); a mistaken tap needs an audited admin correction path.
- A place classified Been after it was already confirmed through Nosh also becomes pre-Nosh, removing that North Star credit.
- An untracked `research_notes/` directory appeared during the session; it was not created or modified by this work.

## 2026-10-13 — Milestone status correction

The earlier corrective pass overstated progress by naming Milestone 4 as next. Corrected status: Milestones 1–2 complete; Milestone 3 partially complete (local vertical slice implemented; Supabase passwordless auth, location/radius/day selection, offline suggestion persistence, queued idempotent writes, EAS/TestFlight build, and real icons remain); Milestone 4 not started and not next. The checkpoint stays **Milestone 0.1 — Working Local Foundation**: suitable for source control, not for TestFlight or external testers. Mobile `npm audit`: 60 findings (16 moderate, 44 high); `--omit=dev`: 37 (16 moderate, 21 high); no critical; `npm audit fix` not run. Documentation only; no runtime or dependency changes.

## 2026-10-13 — Corrective pass: agent handoff, docs, and conflict contract

An earlier session stopped mid-task when its context ran out. Its last edits (API `pyproject.toml` pytest loop scope, `alembic/env.py` include filter, the response service, integration tests, README, notes) were intact and consistent; the corrective items below had not been started.

### Agent handoff repaired
- `CLAUDE.md` and `AGENTS.md` (kept identical) told agents to begin Milestone 1 and claimed pgvector was enabled. They now describe the implemented state, name Milestone 4 as next and not started, require inspecting Git state before editing, and forbid recreating the foundation.
- `IMPLEMENTATION_HANDOFF.md` gained a status table; the original milestone plan is kept, and the "first pull request" section is marked historical. pgvector item annotated as superseded by D013.

### Conflicting-response contract made deterministic
- `record_response` now takes `SELECT … FOR UPDATE` on the suggestion-session row before reading the stored response or session state. A concurrent loser blocks until the winner commits, then sees the winner's row and receives `ConflictError` (409) — never `InvalidStateError` (422).
- The `IntegrityError` handler only interprets `proposal_responses_client_event_id_key` and `uq_proposal_responses_proposal_id`; any other integrity error is re-raised. Previously, an unmatched integrity error was converted to a generic 409 "Concurrent response conflict".
- The separate Another-path lock was removed; the earlier session lock covers it.
- `test_concurrent_conflicting_responses_one_wins` now accepts only `ConflictError` (status 409, code `conflict`) for the loser.
- Added `test_conflicting_response_after_answer_returns_409` and `test_unrelated_integrity_error_not_converted_to_conflict`.
- Contract recorded in `ARCHITECTURE.md` under `proposal_responses`.

### Concurrent-test fixture leak fixed
- Repeated runs exposed that `concurrent_setup` cleanup did not delete `user_place_states`; each visit-confirmation run marked one of the 20 fixture places visited, so setup failed after ~18 runs. The fixture now purges all rows for the concurrent-test user before setup and after teardown.

### Current counts
- 12 spike, 68 API unit, 29 integration (27 + 2 new negative tests), 36 mobile Jest.
- Mobile: Expo SDK 53, Expo Router `~5.1.11`.

### Deferred
- `apps/mobile/assets/icon.png` and `notification-icon.png` are 1×1 placeholders.
- Milestone 3 offline queue/cached suggestion and EAS development build.

## 2026-10-12 — Milestone 0.1 complete verification

### Infrastructure
- Docker Desktop installed and running.
- `docker compose up -d db` → `nosh-db-1` healthy on `127.0.0.1:5432/nosh_dev`
- `docker compose --profile test up -d db_test` → `nosh-db_test-1` healthy on `127.0.0.1:5433/nosh_test`
- PostgreSQL 16.4, PostGIS 3.4
- pgvector: intentionally absent (deferred per D013)

### Event-loop / pytest-asyncio fix
- Added `asyncio_default_test_loop_scope = "session"` and `asyncio_default_fixture_loop_scope = "session"` to `[tool.pytest.ini_options]` in `services/api/pyproject.toml`.
- Root cause: the session-scoped `engine` fixture was created with one event loop, but function-scoped tests created new loops. asyncpg connections are bound to their creation loop — using them from a different loop raises "Event loop is closed".
- Fix: all tests share a single session-wide event loop (the default changed from "session" to "function" in pytest-asyncio 0.21+).

### Alembic check fix
- Added `include_object` filter to `services/api/alembic/env.py`.
- Excludes tiger, tiger_data, topology schemas (PostGIS Tiger Geocoder extension).
- Excludes `spatial_ref_sys` and other non-application public tables.
- Applied to both `run_migrations_offline()` and `run_migrations_online()`.
- `alembic check` now prints "No new upgrade operations detected."

### Concurrent response semantics fixes
- `proposal.response is not None` check moved BEFORE `session.state != "active"` check.
  - Reason: a concurrent winner changes session state, so the loser would incorrectly get InvalidStateError instead of returning the winner's response.
- After IntegrityError and savepoint rollback: query `ProposalResponse` directly (not via `Proposal.response` relationship which may cache None from the identity map).
- Both callers now return the same response ID for identical concurrent attempts.
- Conflicting-action race: one wins, loser gets ConflictError (not InvalidStateError).

### Session creation serialization
- `get_or_create_session` now takes `SELECT ... FOR UPDATE` on the `DiningContext` row before checking/creating the session.
- Double-checked locking: fast unlocked read → lock acquisition → re-read → create if still absent.
- Guarantees both concurrent callers receive the same session ID.

### Concurrency test improvements
- All 4 concurrent tests use `asyncio.Barrier(2)` to maximise overlap.
- `test_concurrent_identical_response_idempotent`: BOTH callers must succeed, BOTH must return same response ID.
- `test_concurrent_conflicting_responses_one_wins`: exactly 1 winner, exactly 1 ConflictError/InvalidStateError loser, session state matches winner.
- `test_concurrent_visit_confirmation_idempotent`: BOTH callers must succeed, BOTH must return same visit ID.
- `test_concurrent_session_creation_idempotent`: BOTH callers must succeed, BOTH must return same session ID.
- All assertions are exact — no "≥ 1 success" weak checks.

### Verified results
All checks pass. See §8 command-by-command results below.

| Check | Result |
|---|---|
| Root lockfile + 12 spike tests | ✅ |
| API lockfile, ruff, format, mypy 0 errors | ✅ |
| 68 API unit tests | ✅ |
| Alembic downgrade base → upgrade head (5433) | ✅ |
| `alembic check` | ✅ "No new upgrade operations detected" |
| 27 integration tests (incl. 4 concurrent) | ✅ **27/27 passed in 6.94s** |
| API smoke test (/live, /ready, /openapi.json) | ✅ |
| Mobile: TypeScript, ESLint, 36 Jest, Expo Doctor 18/18 | ✅ |
| `git diff --check` | ✅ |
| npm audit --omit=dev | ⚠️ 37 vulns in Expo's own deps (see advisory section) |

## 2026-10-12 — Milestone 0.1 preparation: transaction, test-contract, and concurrency fixes

### What was changed

**Transaction correctness in record_response**
- `db.add(resp)` and `await db.flush()` moved INSIDE the `begin_nested()` block so that autoflush cannot fire during SAVEPOINT creation and escape the IntegrityError handler.

**Integration test contract fixes**
- `test_visit_idempotent_same_proposal`: added Go response before confirming visit.
- `test_visit_correction`: added Go response before confirming visit.
- `test_visited_place_excluded_from_next_session`: added Go response before confirming visit.
- `test_account_deletion_removes_all_data`: endpoint changed from `DELETE /v1/me` to `DELETE /v1/me/product-data`.
- Added negative test `test_visit_requires_go_response_first`: proposal-backed visit without Go → 422 `proposal_not_accepted`.
- Default integration test port changed from 5432 to 5433 (matches the `db_test` Compose service).

**Real concurrency tests added (separate DB connections)**
- `test_concurrent_identical_response_idempotent`: two sessions racing to insert the same Go response — exactly one row persists.
- `test_concurrent_conflicting_responses_one_wins`: Go vs Not-today race — one wins, exactly one row.
- `test_concurrent_visit_confirmation_idempotent`: two sessions racing to confirm the same proposal visit — exactly one visit row.
- `test_concurrent_session_creation_idempotent`: two sessions creating the same window session — exactly one session row.
- All use `committing_factory` with real commit/rollback semantics, not the rollback isolation fixture.

**ORM model drift fixed**
- `Visit.__table_args__` now includes the `uq_visits_user_proposal` partial unique index with `postgresql_where=text("proposal_id IS NOT NULL")`, matching migration 0003.

**Progress metric extracted as testable pure function**
- `compute_progress_months(visits, pre_nosh_places)` extracted from `get_progress()` in `visits/service.py`.
- `test_progress_metric.py` now imports and calls the real production function — not a duplicate algorithm.
- 8 unit tests covering: first visit, pre-Nosh exclusion, re-visit same place, negative rating, multi-place, month ordering, empty input, provenance permanence.

**Progress integration tests added**
- `test_progress_counts_new_positive_visits`: end-to-end Go → confirm → progress count.
- `test_progress_excludes_pre_nosh_onboarding_place`: onboarding 'Been' mark → visit confirmed → not counted as new.

### Verification status (this session)
- Root lockfile + 12 spike tests: ✅
- API ruff lint, format, mypy 0 errors, 68 unit tests: ✅
- Mobile TypeScript, ESLint, 36 Jest tests: ✅
- `git diff --check`: ✅
- `git status --short`: 15 lines

**Docker/PostgreSQL**: NOT INSTALLED at time of writing. Brew cask install fails without sudo for a symlink. User must run `brew install --cask docker` in a terminal with password. Integration tests and migrations cannot be verified until Docker is running.

## 2026-10-12 — Pre-milestone repair and hardening (round 2)

### Accidental node artifacts removed
- `services/api/node_modules/` (223 MB), `services/api/package.json`, `services/api/package-lock.json` removed.
- `.gitignore` updated: `node_modules/` ignored globally, Python caches covered, `memory/` excluded (agent-local).

### Jest boundary test corrected
- `2026-10-13T07:00:00Z` is midnight in LA (UTC-7) = Oct 13, not Oct 12. Test was asserting the wrong expected value.
- `mealWindowKey.ts` rewritten: `activeMealType()` now respects minutes, active_days (0=Mon…6=Sun), half-open interval, invalid TZ (returns null not fallback), overnight window rejection.
- `mealWindowKey()` returns `string | null`; mobile screen shows "No active meal window" when null.
- 36 Jest tests; all pass.

### Production auth hardened
- `SUPABASE_URL` required in all production modes (issuer verification requires it).
- URL normalized (trailing slashes stripped). Loopback check: only localhost/127.0.0.1/[::1].
- `AppEnvironment` StrEnum: `local | test | production`. `AUTH_LOCAL_DEV=true` rejected in `production`.
- JWKS: `cache_keys=False` (no stale revoked-key cache), JWK set cached 1 h, async via `anyio.to_thread.run_sync`, supports RS256+ES256.

### Migration 0002 completed
- Added `REVOKE ALL ON ALL ROUTINES` from `PUBLIC`, `anon`, `authenticated` + default privilege revocation for routines.

### Migration 0004 added: `was_visited_before_nosh`
- `user_place_states.was_visited_before_nosh BOOLEAN NOT NULL DEFAULT FALSE`.
- Set on onboarding; never reset; backfilled. Progress metric uses this flag.

### ORM models synced
- `ProposalResponse` UniqueConstraint on `proposal_id`. `Visit.proposal_id` FK `ON DELETE SET NULL`. `UserPlaceState.was_visited_before_nosh` column.

### Visit integrity: require exact Go response
- `confirm_visit()` now verifies `ProposalResponse(response='go')` for the specific proposal.

### Response idempotency: savepoints
- Competing response race handled via savepoint; verifies winning response belongs to same user/action.

### Deletion endpoint renamed
- `DELETE /v1/me/product-data` (was `/v1/me`). Honest about scope: removes product data, not Supabase Auth identity.

### Verification status
- Root: lockfile ✓, 12 spike tests ✓
- API: ruff ✓, format ✓, mypy 0 errors ✓, 65 unit tests ✓
- Mobile: TypeScript ✓, ESLint ✓, 36 Jest tests ✓, expo install --check ✓, expo-doctor 18/18 ✓
- git diff --check ✓, git status: 14 lines
- Integration tests: NOT RUN (PostgreSQL/Docker unavailable)
- npm audit (--omit=dev --audit-level=high): 37 vulnerabilities in Expo SDK 53 own deps (see below)

## 2026-10-12 — Phase-one product and architecture baseline

### Naming considered first and selected

The product and repository are named **Nosh**. Other candidates considered were Forage, Tuck, Crumb, Morsel, Savor, and Bite.

Nosh was selected because it is the closest conceptual match to the desired Toast-like feeling: short, food-native, and usable as an action. The name has not been checked for trademarks, domains, App Store conflicts, or social handles.

### Product requirements written

Created `PRODUCT.md` as the canonical phase-one PRD. It now defines:

- the problem and product vision;
- primary and secondary users;
- product principles and jobs to be done;
- the end-to-end MVP journey;
- eleven core feature groups and their requirements;
- required product events;
- the North Star, funnel metrics, guardrails, and initial validation targets;
- candidate, timing, response, connectivity, and privacy edge cases;
- explicit phase-one non-goals;
- MVP exit criteria;
- the naming shortlist.

The selected North Star is confirmed positively rated new restaurants per monthly active user.

### Architecture written

Created `ARCHITECTURE.md` with a modular-monolith design:

- Expo React Native and TypeScript mobile client;
- FastAPI and Python backend;
- Supabase Auth and hosted PostgreSQL;
- PostGIS for distance queries;
- pgvector installed but unused in phase one;
- a lightweight scheduler/worker from the same codebase;
- deterministic, versioned recommendation logic;
- OpenAPI-generated TypeScript client;
- proposed repository layout, database tables, API endpoints, state machine, testing, environments, observability, and security expectations.

The API hosting vendor remains deliberately undecided until a deployable vertical slice exists.

### Recommendation methodology written

Created `RECOMMENDATIONS.md` with:

- phase-one eligibility filters;
- a Thompson-sampling cuisine policy with remaining-pool value;
- a deterministic restaurant scoring model;
- conservative feedback semantics;
- cold-start and diversity behavior;
- decision logging and policy versioning requirements;
- offline, online, and invariant-based evaluation plans;
- capabilities explicitly deferred beyond phase one.

The production design intentionally treats Another more conservatively than the existing toy simulator because a place-first rejection does not identify whether the user disliked the restaurant, cuisine, distance, or moment.

### Decisions recorded

Created `DECISIONS.md` and recorded the accepted baseline decisions:

- name the product and repository Nosh;
- use confirmed positive new visits as the North Star;
- build an Expo iOS-first client;
- use a FastAPI modular monolith;
- use Supabase PostgreSQL with PostGIS;
- keep meal-time recommendations deterministic;
- use directions-only handoff;
- start with curated place data;
- build for the founder and a small private cohort;
- avoid background location and calendar permissions;
- interpret Another conservatively;
- defer the API hosting vendor.

### Repository preparation

The original directory was already a Git repository on branch `main`, with one existing commit and no configured remote. Product content, package metadata, and the local repository directory were renamed from Forage to Nosh. The new root documents make the product and technical baseline explicit and were committed before connecting the repository to GitHub.

The repository can be linked after an empty GitHub repository is created by adding its URL as `origin` and pushing `main`. No remote URL or GitHub credentials were available during this work, so no external repository was created or linked automatically.

### Claude implementation handoff

Created `IMPLEMENTATION_HANDOFF.md` with a concise implementation brief for Claude. It establishes the canonical document order, non-negotiable constraints, four implementation milestones, first-pull-request scope, engineering expectations, and the MVP definition of done.

The handoff directs Claude to begin with a reviewable backend-foundation pull request, preserve the existing simulator, keep the recommendation path deterministic, and surface product ambiguities through `DECISIONS.md` rather than silently expanding scope.

### GitHub readiness

Added a minimal GitHub Actions workflow that verifies the lockfile, installs the locked development dependencies, and runs the Python test suite on pushes to `main` and pull requests. Added a pull-request template that requires verification, privacy checks, canonical-document consistency, and phase-one scope discipline.

## 2026-10-12 — Security, correctness, and contract hardening

### What was fixed

**Priority 1 — Database access security (D014)**
- Migration 0002 revokes all privileges from Supabase's `anon` and `authenticated` roles on all product tables and sets default privileges to prevent auto-grant on future tables.  Uses `DO $$` blocks so it is a no-op on plain local PostgreSQL where those roles don't exist.
- Decided not to move to a private schema (would require renaming in all models); REVOKE is simpler and correct.

**Priority 2 — Production authentication**
- Replaced `python-jose` with `PyJWT[cryptography]>=2.8`.
- `_decode_hs256()`: validates exp, iss, aud (authenticated), role, and sub; granular error messages per claim.
- `_decode_rs256()`: uses `PyJWKClient` with in-memory JWKS cache (1 h TTL, auto-refresh on new kid).
- `AUTH_LOCAL_DEV=true` blocked at startup when `DATABASE_URL` points to a non-local host; checked via URL hostname parse.
- Config validates at startup; fails loudly when neither `SUPABASE_JWT_SECRET` nor `SUPABASE_URL` is set in production mode.
- 14 new auth unit tests covering all error cases: expired, wrong issuer, missing issuer, wrong audience, wrong role, missing sub, non-UUID sub, tampered signature.

**Priority 3 — Response idempotency**
- Migration 0003 adds `UNIQUE(proposal_id)` to `proposal_responses` (one response per proposal at DB level).
- `record_response` catches `IntegrityError` from concurrent response races and returns the winner's result idempotently.
- `SELECT FOR UPDATE` on session row serializes concurrent "Another" requests.
- Idempotency check verifies that a replayed `client_event_id` matches the same proposal AND action; returns 409 if they differ.
- Mobile idempotency key changed from `{proposal_id}:{action}:{Date.now()}` to `{proposal_id}:{action}` — stable across retries.

**Priority 4 — Visit integrity**
- Migration 0003 adds partial unique index `(user_id, proposal_id) WHERE proposal_id IS NOT NULL` — prevents concurrent duplicate confirmations.
- Migration 0003 changes `visits.proposal_id` FK from implicit `RESTRICT` to `ON DELETE SET NULL` — unblocks cascade deletion through contexts.
- `confirm_visit` now validates: proposal exists (404 otherwise), proposal belongs to the user (403), session state is `accepted` (422 session_not_accepted), and `place_id` matches the proposal (422 place_mismatch).
- Cursor ownership validated in `list_visits` — cursor must belong to the requesting user.
- Manual visits (no proposal_id) documented and allowed per D015.

**Priority 5 — Account deletion**
- Deletion order fixed: visits first (before contexts cascade to proposals), then notification_deliveries, then contexts (cascades sessions→proposals→responses), then place_states, device_tokens, profile.
- `NotificationDelivery` rows explicitly deleted.
- TODO documented: Supabase Auth user deletion requires service-role key (not yet implemented).

**Priority 6 — Meal-window key**
- New `apps/mobile/src/utils/mealWindowKey.ts`: pure function deriving `YYYY-MM-DD#meal_type` from the context's IANA time zone and configured meal type (not the device UTC date + local hour).
- `apps/mobile/src/utils/mealWindowKey.test.ts`: 11 unit tests covering UTC boundary, DST spring-forward, DST fall-back, and device-TZ-differs-from-context-TZ scenarios.
- Suggestion screen updated to use `mealWindowKey(activeContext)` instead of the old heuristic.

**Priority 7 — Progress metric correctness**
- `get_progress` now fetches `user_place_states` where `source='onboarding'` and `state='visited'` before counting new restaurants.  Pre-existing places are excluded from the "positive new" count.
- 5 new unit tests in `test_progress_metric.py` covering: first visit, onboarding-been excluded, second visit same place, negative visit, multiple new places.

**Priority 8 — Mobile/API contract**
- Added `'no_candidates'` to `Session.state` type union.
- Suggestion screen handles `no_candidates` with a specific empty-state message and settings link.

**Priority 9 — CORS and environment**
- CORS middleware now only activates when `CORS_ORIGINS` env var is set (non-empty).  No wildcard origins.  Allowed methods and headers explicitly enumerated.
- `.gitignore` updated to ignore `.env.production`, `.env.staging`, `.env.development`, `.env.test`, `.env.*` — with explicit `!.env.example` exception.
- `.env.example` updated to document JWKS path, CORS config, and AUTH_LOCAL_DEV safety note.

**Priority 10 — Tests**
- Replaced all `assert True` placeholders with real behavior tests (inactive/out-of-radius documented as contract tests).
- Added `tests/test_auth.py` (14 unit tests, no DB).
- Added `tests/test_progress_metric.py` (5 unit tests, no DB).
- Integration tests in `test_integration.py` unchanged; 20 tests still require PostgreSQL.
- Mobile: Jest configured (`jest-expo` preset); `mealWindowKey.test.ts` contains 11 unit tests runnable via `npm test`.

**Decisions recorded**
- D014: Revoke Supabase Data API access (REVOKE strategy in migration 0002).
- D015: Manual visits may omit a proposal_id.

### Verification status

| Check | Result |
|---|---|
| Root lockfile (`uv lock --check`) | ✅ Pass |
| Root spike tests (12) | ✅ 12 passed |
| API lockfile (`uv lock --check`) | ✅ Pass |
| Ruff lint | ✅ Clean |
| Ruff format | ✅ Clean |
| Strict mypy (0 errors) | ✅ Pass |
| API unit tests (56) | ✅ 56 passed, 20 deselected |
| `git diff --check` | ✅ Clean |
| Mobile `npm ci` | ✅ Clean |
| Mobile TypeScript `tsc --noEmit` | ✅ Clean |
| Mobile ESLint | ✅ Clean |
| Mobile `expo install --check` | ✅ Clean |
| Mobile `npm audit --omit=dev` | ⚠️ 37 vulnerabilities in Expo's own deps; not fixable without breaking the SDK 53 matrix |
| Integration tests (20) | ⏳ Written; require PostgreSQL (Docker not available in this environment) |
| Alembic migration round-trip | ⏳ Written (3 migrations); requires PostgreSQL |

### Remaining blockers

1. PostgreSQL not available — integration tests and migration tests cannot execute locally.
2. Supabase credentials — production auth requires `SUPABASE_JWT_SECRET` or `SUPABASE_URL`.
3. Supabase Auth user deletion — `DELETE /v1/me` removes product data but not the Supabase Auth record; requires `SUPABASE_SERVICE_ROLE_KEY` (not yet implemented, documented in `users/service.py`).
4. Production dependency audit — 37 moderate/high vulnerabilities in Expo SDK 53's own dependencies; tracked upstream.

## 2026-10-12 — Backend vertical slice repair and verification

### What was fixed and added

**Mobile (Priority 1):**
- Upgraded to a coherent Expo SDK 53 dependency matrix via `npx expo install --fix`.
  React 19.0.0, React Native 0.79.6, Expo Router 5.1.x — all confirmed by `expo install --check: Dependencies are up to date`.
- Fixed JSX syntax error in `confirmation/[sessionId].tsx` (curly right-quote in string literal).
- Fixed confirmation screen: now passes `proposalId`, `placeId`, and `placeName` as route params on Go so visit confirmation never submits an empty `place_id`.
- Fixed unescaped entity in `onboarding.tsx`.
- Removed unused import (`useMemo`) in `index.tsx`.
- Added `eslint.config.js` for Expo SDK 53 flat config (`eslint-config-expo/flat`).
- Added placeholder `assets/icon.png` and `assets/notification-icon.png`.
- `npm ci`, `npx tsc --noEmit`, `npx eslint .`, and `npx expo install --check` all pass clean.
- `npx expo-doctor`: 18/18 checks passed.

**Backend bugs (Priority 2):**
- Fixed missing `await` on `_session_id_for_proposal()` in the idempotency path.
- Added ownership check on the idempotency fast-path (cross-user replay now returns 403).
- One-response-per-proposal idempotency: existing proposal.response returns the stored result rather than raising ConflictError.
- Distance is now stored in `candidate_snapshot["distance_meters"]` and correctly serialized in `ProposalResponse_Schema`.
- Session creation with no candidates immediately enters `no_candidates` state.
- `select_cuisine` now returns `(cuisine_id, sampled_score)` so the score stored in the decision log is the one actually used, not a re-sample.
- `_load_cuisine_stats` now populates `history_frequency` from `user_place_states` visited counts (onboarding prior).
- Visit `confirm_visit` validates proposal ownership and `place_id` match before writing.

**Database (Priority 3):**
- Removed `CREATE EXTENSION vector` from migration and `db/init.sql`; pgvector deferred (D013).
- Docker Compose ports bound to `127.0.0.1`.

**Auth security (Priority 4):**
- Auth dependency now validates Supabase JWT: expiry, issuer, audience (`authenticated`), and `role` claim.
- `validate_auth_config()` called at startup; fails immediately when `AUTH_LOCAL_DEV=false` and `SUPABASE_JWT_SECRET` is empty.
- Readiness endpoint returns `{"status": "unavailable"}` rather than raw DB exception details.
- `DELETE /v1/me` now hard-deletes all user-owned rows (contexts, sessions, proposals, responses, place-states, visits, device tokens, profile) rather than soft-deleting only the profile.

**Tests (Priority 5):**
- Added `tests/test_integration.py`: 20 integration tests covering Go/Another/Not today, idempotency, cross-user authorization, candidate exhaustion, visit confirmation, correction, progress, not-interested exclusion, visited exclusion, account deletion, and migration round-trip.
- Tests require a live PostgreSQL; auto-apply migrations on first run.

**CI (Priority 6):**
- CI now runs: root lockfile check, API lockfile check, ruff lint, ruff format, strict mypy, unit tests, migration upgrade/downgrade/upgrade, real integration tests, `npm ci`, TypeScript, ESLint, Expo dependency check, `git diff --check`.

**Types (Priority 6):**
- Fixed all 29 mypy strict errors: return-type annotations on all route handlers, `dict[str, T]` generic args, `AsyncEngine` return type, lifespan `AsyncGenerator` return, `DiningContext` typed parameter replacing `object`.

### Decisions recorded

- D013: pgvector deferred until an embedding feature has a defined evaluation set.

### Verification status

- Root spike tests: 12 passed.
- API unit tests: 30 passed, mypy 0 errors, ruff clean.
- Integration tests: written and structured; require PostgreSQL to execute.
- Mobile: `npm ci` clean, TypeScript clean, ESLint clean, Expo Doctor 18/18.
- `git diff --check`: passes.

### Remaining blockers

- PostgreSQL required for integration tests (Docker not available in this environment).
- Supabase project and SUPABASE_JWT_SECRET needed for production auth.
- Milestone 4 (notifications, hosting, TestFlight) not started.

## 2026-10-12 — Milestones 1–3 implementation

### What was built

**Milestone 1 — Repository and backend foundation**

- Created monorepo structure: `services/api/`, `apps/mobile/`, `jobs/`, `db/`, `packages/api-client/`
- Scaffolded FastAPI modular monolith under `services/api/` with its own `pyproject.toml` and uv project
- Dependencies: FastAPI 0.115, Pydantic v2, SQLAlchemy 2, Alembic, asyncpg, GeoAlchemy2, psycopg2-binary, python-jose, pydantic-settings
- Dev tools: ruff (lint + format), pytest, pytest-asyncio, mypy
- Docker Compose PostgreSQL with PostGIS 16-3.4; pgvector enabled via `db/init.sql`
- `.env.example` at root and `services/api/.env.example` with local-dev defaults
- `/health/live` (no auth, no DB) and `/health/ready` (DB ping, 503 on failure)
- Initial Alembic migration (`0001_initial_schema.py`) covering all 13 tables from ARCHITECTURE.md
- Migration tested for upgrade and downgrade in CI
- CI updated: spike tests, API lint/format/test/migration jobs, mobile TypeScript check

**Milestone 2 — Deterministic suggestion API**

- 20 fixture restaurants in SF Mission District loaded via `load_fixture_data()`
- PostGIS radius filtering via `ST_DWithin` and `ST_Distance`
- `policy_v0` recommendation engine in `app/recommendations/engine.py` (pure functions, no I/O):
  - Thompson-sampling cuisine selection with Beta posteriors
  - History prior `Beta(1 + 4f, 1 + 4(1-f))` per RECOMMENDATIONS.md
  - Place scoring: 0.45 quality + 0.30 distance + 0.15 context_fit + 0.10 exploration
  - Deterministic via `sha256(session_id:sequence:policy_version)` seed
- All eligibility filters enforced upstream in `build_candidates()`; engine trusts caller
- Idempotent session creation via `UNIQUE(dining_context_id, meal_window_key)`
- Go/Another/Not today responses with validated state transitions
- Visit confirmation, rating, correction, history, and monthly progress endpoints
- Full authorization: every user-owned resource checked for ownership
- Mobile write idempotency via `client_event_id` on proposal responses and `proposal_id` on visits

**Milestone 3 — Expo client**

- Expo Router 4 app under `apps/mobile/` with strict TypeScript
- Hand-maintained typed client (`src/api/client.ts`) mirroring FastAPI OpenAPI schema
- Auth hook (`src/hooks/useAuth.ts`) with clearly isolated local-dev adapter (UUID token) and interface ready for Supabase JWT swap
- Screens: sign-in, context creation, onboarding place classification, suggestion card (main), confirmation, rating, history, progress, settings
- Apple Maps handoff on Go via `maps://` deep link with address fallback
- TanStack Query v5 for all data fetching and mutations
- SuggestionCard and ResponseButtons components

### Tests

- 12 existing spike tests: all pass (unchanged)
- 30 new API unit tests (no database required):
  - pool value and cuisine scoring mechanics
  - all required recommendation invariants (visited/not-interested exclusion, no repeat within session, exhaustion, determinism, policy version)
  - health endpoint (live/ready, 503 on DB failure)
  - state machine documentation tests

### Key contracts

- `policy_v0` treats Another as no cuisine update (per D011/RECOMMENDATIONS.md §7)
- Not today is timing feedback only; no cuisine or place preference updated
- Only confirmed + positively rated + previously unvisited visits count toward North Star
- Go is intent; visit confirmation is a separate explicit step

### Remaining for Milestone 4

- Expo push notification registration and device token endpoint
- Idempotent scheduler/worker (pre-meal-window session creation + notification)
- Visit-confirmation prompts sent after the meal window closes
- Time-zone and DST regression tests
- API hosting vendor selection (D012 deferred)
- EAS development build and TestFlight environment setup

## 2026-10-12 — GitHub connection and Claude brief

Added `CLAUDE.md` as the concise, automatically discoverable implementation brief. It directs Claude to read the canonical product and architecture documents, begin with the backend-foundation milestone, preserve the simulator, enforce phase-one constraints, and meet a concrete first-pull-request checklist.

Configured the repository for the provided GitHub destination `https://github.com/winston0753/nosh.git`. The remote was empty when checked, so the local `main` history was safe to publish without reconciling unrelated commits.
