# Nosh

*Don't let the hunger become bossy.*

Nosh is an iOS-first app that makes the lunch and dinner decision for you. When you open it during one of your meal windows, it offers one restaurant. You answer **Go**, **Another** or **Not today**. After Go, it opens directions and asks whether you went and whether it was good.

This repository holds the parts that are built today:

| Part | What it does | Where |
|---|---|---|
| **Suggestion API** | Ranks restaurants for a meal window, runs the Go / Another / Not today / Been here session, and records visits, ratings, history and progress | [`services/api/`](services/api/) |
| **Dish suggestions (server only)** | Onboarding answers, dish search, one dish at one restaurant in a pilot area, and what the user ate afterwards. Downtown San Mateo dishes are published on the live server, but the app uses it only behind a setting that is off by default (D074) | [`services/api/app/suggestions/dishes.py`](services/api/app/suggestions/dishes.py), [`services/api/app/meals/`](services/api/app/meals/), [`services/api/app/recommendations/`](services/api/app/recommendations/) |
| **Mobile app** | Sign-in, meal-time setup, the suggestion screen, visit confirmation, history and progress | [`apps/mobile/`](apps/mobile/) |
| **Dish catalog** | Labelling rules, a report on how the catalog was generated and scored, and a 500-dish sample. The API project has its tables, loader and batch scorer | [`catalog/`](catalog/), [`services/api/app/catalog/`](services/api/app/catalog/) |
| **Dish-first prototypes** | Two web pages: a phone-first lunch pick that suggests one dish at a real San Mateo restaurant, and a catalog explorer | [`prototypes/`](prototypes/) |
| **Cuisine-policy simulation** | Tests which strategy for picking a cuisine gets people to try the most new places | [`spike/`](spike/) |
| **Gathering workflow** | Claude Code skills that select a neighbourhood's restaurants and capture their menus and opening hours. The neighbourhood list, its check script and the gathered data are kept outside this repository | [`.claude/skills/`](.claude/skills/) |

The app runs end to end on a local machine. The API and its database are also live (see "Deploy the API"), but the app does not use them yet. Only the owner's personal build (see below) is on TestFlight, uploaded on 2026-12-16.

---

## How a suggestion works

```mermaid
flowchart LR
  A[You open the app in a meal window] --> B[policy_v0 ranks places within walking distance]
  B --> Q[Next place from the ranked list]
  Q --> C{Your answer}
  C -- Another --> Q
  C -- Been here already --> Q
  C -- Not today --> E[Done for this meal]
  C -- Go --> D[Directions in Apple Maps]
  D --> F[Did you go? Was it good?]
  F --> G[History and monthly progress]
  Q -- none left --> X[No more options nearby]
```

- **Deterministic ranking.** `policy_v0` ranks every place within 1.6 km once, when the session starts. It picks cuisines by Thompson sampling with a prior from your history, then scores places on quality, distance, fit and exploration. Distance is measured from the centre of a coarse grid cell, never from your exact point, and is not stored (D079). The sampling is seeded per session, so the same inputs give the same ranking. No language model is called.
- **One decision per meal.** A session is keyed by user and meal window. Responses are idempotent, and conflicting answers sent at the same moment resolve to exactly one winner.
- **Your own schedule.** Each user sets which meals, which days and what time window.
- **Confirmation after Go.** Go means intent. A visit tied to a suggestion is recorded only after a Go on that exact suggestion, and only when you confirm it.

## The dish catalog

Nosh is moving from suggesting a restaurant to suggesting one specific dish there. The first piece of that is a catalog of dishes from cuisines around the world, generated offline by a staged agent pipeline. Its main stages:

1. **Enumerate** dishes region by region.
2. **Remove duplicates** by exact name and by judging close pairs.
3. **Propose** each dish's attributes and a weighted ingredient list, following one fixed set of [rules](catalog/rules-v1.md).
4. **Merge** ingredient names so different dishes use the same name for the same ingredient.
5. **Judge** every record with independent agents.
6. **Audit** with code: vocabulary, parent links, allergen flags, duplicates.

Each batch is scored against hidden answer-key dishes. The answer key was itself drafted by agents, so the scores measure consistency, not accuracy. The [run report](catalog/run-report-2026-12.md) gives the agreement for every field and lists the open problems.

The full catalog and the pipeline that made it are kept outside this repository. Catalog 1.0 has 5,495 dishes; [catalog 1.1](catalog/README.md#catalog-11) has 10,000 and does not meet the pass mark in D053, a gap the owner accepted. This repository has the rules, the run report for 1.0 and a [500-dish sample](catalog/catalog-sample.json) of it. Every record is generated and not yet reviewed by a person. The catalog can be loaded into the database (see [below](#dish-catalog)), and the API's dish search and dish suggestions read it; no app screen does yet. (The personal build bundles the lunch-pick data file, which was built from the full catalog; it does not read the files in `catalog/`.) Both versions were built under rules v1.1; how versions are numbered and measured is in D053.

## Tech stack

| Layer | Choice |
|---|---|
| API | Python, FastAPI modular monolith, SQLAlchemy 2 async, Alembic |
| Database | PostgreSQL 16 with PostGIS (Docker Compose locally; Supabase planned) |
| Auth | Supabase email one-time codes; a local-development mode accepts any UUID |
| Mobile | Expo SDK 58, React Native, Expo Router, strict TypeScript, TanStack Query |
| CI | GitHub Actions: lockfile checks, lint and format, strict type checks, unit tests, a migration round trip with `alembic check`, integration tests against a real database, and Expo dependency checks |

---

## Run it locally

**You need:** Docker, [uv](https://docs.astral.sh/uv/), Python 3.11+, and Node.js 22 or 24 for the mobile app. Each block below starts from the repository root.

### API

```bash
docker compose up -d db

cd services/api
uv sync --frozen --group dev
cp .env.example .env    # works as-is for local development

DATABASE_URL=postgresql+psycopg2://nosh:nosh_dev@localhost:5432/nosh_dev \
  uv run --frozen alembic upgrade head

DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \
  uv run --frozen python -m jobs.ingest_places.importer    # loads the fixture restaurants

uv run fastapi dev app/main.py
```

Check it with `curl http://localhost:8000/health/ready`. Interactive API docs are at http://localhost:8000/docs. In local-development mode the bearer token is any UUID:

```bash
curl -H "Authorization: Bearer 00000000-0000-0000-0000-000000000001" \
  http://localhost:8000/v1/me/meal-schedule
```

Local-development sign-in only starts when the app environment is local or test and the database is on localhost.

### Dish catalog

Optional: only the dish routes use it, and the app does not call them yet. You need the full catalog file, which is not in this repository. Run `alembic upgrade head` first.

```bash
cd services/api

DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \
  uv run --frozen python -m jobs.load_catalog.loader /path/to/catalog.json 1.0
```

It takes a few seconds. It checks the whole file first, and any problem means nothing is loaded. Running it again changes nothing. A later file that gives a loaded dish number a new name is refused; if it is still the same dish, add `--rename <number>`, once for each dish. To try it without the full file, load `../../catalog/catalog-sample.json` with `--allow-sample`, but only into the test database: the sample takes the release number, so the full file can no longer load as 1.0.

To score a generated batch against the answer key (no database needed):

```bash
uv run --frozen python -m jobs.evaluate_catalog.evaluate \
  --catalog /path/to/catalog.json --batch /path/to/batch.json
```

It exits with 0 for a pass, 1 for a fail and 2 when a file cannot be used, for example a batch without a filled `dishes` list. The pass mark is D053.

### Provider menus

Optional: only dish suggestions use them, once reviewed and published. This stores the menus of a MealMe pull, a folder that is not in this repository (menus are third-party content; never commit one). MealMe has not confirmed that its content may be stored (D042). Run `alembic upgrade head` first, and load the catalog release the pull's `dish_matches.csv` files were made with.

```bash
cd services/api

# Report only. Add --apply to load.
DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \
  uv run --frozen python -m jobs.load_menus.loader /path/to/pull

# Report only. Add --apply to remove; add --store <area>/<slug> for one store.
DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \
  uv run --frozen python -m jobs.load_menus.purge mealme
```

Loading the same pull again changes nothing; a newer pull replaces a store's items. The report lists every store that was skipped or left alone, and every stored one that this pull can no longer load, which keeps its old menu. Loader options:

- `--expires-after-days <days>`: only for a source whose terms set a limit. By default menus have none and are used until a newer pull or a purge (D076).
- `--accept-review <area>/<slug>`: load a store whose match needs review. Repeat it for each store.
- `--replace-same-day`: pulls carry a date but no time, so a different menu from the day already stored is left out unless you add this. A new dish match or expiry applies without it.
- `--without-matches`: ignore `dish_matches.csv`.

A purge removes the menu items and source rows, but not always the place. A place that a visit, suggestion, place state, cuisine or other source refers to stays, with the name, address and location MealMe gave. Its metadata records that, later purges list it, and loading the restaurant again uses the same place. A purge also removes the dish offerings, reviews and answers built only from that source.

### Dish offerings

Optional: only dish suggestions use them. This maps the stored menus to catalog dishes, takes your review, and publishes what you approve. The choices behind it are in D057.

```bash
cd services/api
export DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev

# 1. Map. Report only; add --apply to write. Run it again after loading menus or
#    a catalog, merging dishes, or answering questions.
uv run --frozen python -m jobs.map_menus.mapper

# 2. Write a sheet, fill in its last column, and read it back (add --apply).
#    Both take --store <area>/<slug> to do one restaurant at a time.
uv run --frozen python -m jobs.review_offerings.review questions questions.csv
uv run --frozen python -m jobs.review_offerings.review answer questions.csv
uv run --frozen python -m jobs.review_offerings.review offerings offerings.csv
uv run --frozen python -m jobs.review_offerings.review decide offerings.csv

# 3. Publish what is approved (add --apply). `unpublish` takes it back.
OFFERING_PUBLISHABLE_SOURCES=mealme \
  uv run --frozen python -m jobs.review_offerings.review publish --store <area>/<slug>

# 4. List the dishes that two people did not enjoy at one restaurant. Nobody gets
#    them until you resume them (add --apply).
uv run --frozen python -m jobs.review_offerings.review paused
uv run --frozen python -m jobs.review_offerings.review resume <offering id>
```

- `decision` is `approve` or `reject`; `answer` is a dish number or `none`. Empty rows are skipped, so a sheet can be done in parts.
- To change a decision or an answer, write a new sheet with `offerings ... --status approved` (or `rejected`) or `questions ... --status answered`. A row in an older sheet never replaces a newer decision or answer; it is skipped and listed.
- No source may be published until `OFFERING_PUBLISHABLE_SOURCES` names it, because no source has granted the right.
- Loading a newer menu withdraws that restaurant's offerings until you map again.
- After a catalog merge, an offering that moved to another dish waits for your review again and is not published (D057). Lines that a merge joined to an already approved offering appear only on an `--status approved` sheet, so nothing prompts you for them, and they publish nothing until you review that offering again.
- `resume` records that you looked. It then takes two people's new answers to pause the dish again. To take a paused dish away for good, reject it (`offerings ... --status approved`, then `decide`).
- The sheets hold menu content from outside sources. Never commit one.

To score the mapping against lines labelled by hand (no database; the format is in `app/offerings/evaluation.py`, with an invented example in `tests/data/`):

```bash
uv run --frozen python -m jobs.evaluate_menu_mapping.evaluate \
  --catalog /path/to/catalog.json --labelled /path/to/labelled.json
```

It only reports unless you add `--min-precision` or `--min-recall`: no pass mark is decided (open question 17).

### Pilot restaurants

Dish suggestions also need each restaurant's pilot area, its opening hours and the owner's yes or no (D064). Load the menus first. The folder holds `places.csv`, `hours.csv` and `exclusions.csv`; the top of `jobs/load_place_facts/loader.py` lists their columns.

```bash
cd services/api

# Report only. Add --apply to load.
DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev \
  uv run --frozen python -m jobs.load_place_facts.loader /path/to/folder
```

It replaces what is stored for the restaurants listed and leaves the others. The area must be an id from `app/places/areas.json`. `places.csv` may also have the columns `exact_point` and `chain`, yes or no: whether the stored location is the restaurant's own address, and whether it is a chain (D072). An empty yes or no keeps the earlier answer. A restaurant without hours is never suggested. Never commit these files.

The list of areas comes from the app. After it changes there, copy it to the server (no database needed):

```bash
cd services/api
uv run --frozen python -m jobs.build_area_list.builder ../../apps/mobile/src/personal/area/areas.json
```

### Mobile app

```bash
cd apps/mobile
npm ci
cp .env.example .env.local    # EXPO_PUBLIC_API_URL points at the local API
npx expo start                # press i for the iOS simulator
```

With the Supabase values left empty, sign in with any UUID; the API must have `AUTH_LOCAL_DEV=true`. To use email codes instead, set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the app, and `SUPABASE_URL` with `AUTH_LOCAL_DEV=false` in the API. Supabase's Magic Link and Confirm signup email templates must include `{{ .Token }}`, which needs custom SMTP set up in Supabase first.

Two settings are needed before outside testers (D061):

- **`SUPABASE_SERVICE_ROLE_KEY`** (API, `services/api/.env` or the deployment's secrets): lets the server delete a user's sign-in when they choose "Delete my account". It can act on every account, so it must never go in the app. Without it, and always with `AUTH_LOCAL_DEV=true`, that request answers `503 account_deletion_unavailable` and deletes nothing. The same answer comes when Supabase refuses the key or cannot be reached: the server looks the user up with the key before it deletes anything.
- **`EXPO_PUBLIC_PRIVACY_POLICY_URL`** (app, at build time): the `https://` address of the privacy policy, linked from the sign-in and settings screens. Without it, the app shows no link.

### Personal build (owner only)

An owner-only build that runs entirely on one iPhone (D051). It needs a private data file and the owner's Expo and Apple accounts, so it can't be built from this repository alone; the steps below are the owner's runbook. It is the lunch-pick loop as an app: pick dishes you enjoy, get one dish at one nearby restaurant for lunch, press Go, say how you're getting it, and tell Nosh afterwards what you ate. Everything stays on the phone: the restaurant data is built into the app, and your history and settings are saved on the device. There is no sign-in and no server. Without the setting below, the app is the normal app.

The restaurant data is private, so it is not in this repository. You copy it into the app folder first; Git ignores it there, but EAS still uploads it when it builds the app.

1. Install and copy the data (once, and again whenever the data changes):

   ```bash
   cd apps/mobile
   npm ci
   npm run copy-pilot-data                         # from ../../data/pilot/netlify/nosh-lunch-pick/data.json
   npm run copy-pilot-data -- /path/to/data.json   # or from anywhere else
   ```

   To build the file again from the captured menus first, from `apps/mobile`:

   ```bash
   (cd ../.. && python3 prototypes/lunch-pick/build_data.py data/pilot san-mateo-downtown /tmp/lunch-pick.json)
   npm run copy-pilot-data -- /tmp/lunch-pick.json
   ```

   To show walking times (D070), add each restaurant's point to the copied file, again after every copy. `PLACES.csv` is your own private file with the columns `name,address,latitude,longitude`; never commit it:

   ```bash
   python3 scripts/add_places.py assets/pilot/data.json /path/to/PLACES.csv
   ```

   It lists the restaurants without a row and the rows without a restaurant. A restaurant without a point can still be picked, but shows no walking time.

   The file can hold one area or many (D071). These fields are optional: `area` on a restaurant (an ID from `src/personal/area/areas.json`; without it, downtown San Mateo) and `chain: true`, which makes it count for less; at the top, `ready`, the IDs of the areas that can be picked (without it, every area with a restaurant that has dishes and hours), and `credits`, lines shown in You under "About this build".

   For the food limits in You (D077), mark the finished file last, with the catalog it was built from. Without the marks, You offers only the price limit:

   ```bash
   python3 ../../prototypes/lunch-pick/add_limits.py assets/pilot/data.json /tmp/data.json --catalog /path/to/catalog.json
   npm run copy-pilot-data -- /tmp/data.json
   ```

2. Try it in Expo Go on your phone (same Wi-Fi as the computer; scan the QR code with the Camera app):

   ```bash
   EXPO_PUBLIC_NOSH_MODE=personal npx expo start -c
   ```

   If the app says "No dish data in this build", the data file is missing: do step 1, then restart with `-c`.

3. Put it on your phone for real with TestFlight. EAS builds the app in the cloud; you don't need Xcode. `eas.json` already exists, and the app is already linked to its EAS project and its App Store Connect record, so you don't need `eas build:configure`.

   ```bash
   npx eas-cli login                                                # your Expo account, once
   npx eas-cli build -p ios --profile personal --auto-submit         # builds, then uploads to App Store Connect
   ```

   Run it from `apps/mobile`. It builds the app and uploads it to App Store Connect (bundle ID `com.winstontang.nosh`) in one step. Apple then processes the build for a few minutes to an hour; open TestFlight on your iPhone and install Nosh. Each new build gets the next build number automatically. The first build was uploaded this way on 2026-12-16.

**With an account and the server (D074).** The same app can take its picks, journal and settings from the API. Without this setting nothing changes. Against a local API with `AUTH_LOCAL_DEV=true` and no Supabase settings, sign in with any UUID:

   ```bash
   EXPO_PUBLIC_NOSH_MODE=personal EXPO_PUBLIC_NOSH_SOURCE=server EXPO_PUBLIC_API_URL=http://localhost:8000 npx expo start -c
   ```

   The build profile is `server` (`npx eas-cli build -p ios --profile server`). It needs four EAS environment variables in the `production` environment, listed in `apps/mobile/.env.example`: the API address, the Supabase address and publishable key, and the privacy policy address. The dish data file is still bundled, for the map. Your position never leaves the phone; the server gets the lunch area and the chosen restaurant, which hints at where you are.

What it does: the home screen has three tabs, Map, Today and You (D065). Today fills one screen with the pick: its painting, name and home country's flag, the restaurant, the listed price and closing time. Slide the bar (or tap it) to go; you have five seconds to undo. Swipe up (or tap the pill) for the next pick, up to three per lunch. Tap the time to change it. Map shows 13 dishes a day in five flavor regions: in color if you've tried them, in pencil if not. You has your latest lunches, the dishes you love (each can be removed) and the settings. An optional setting keeps the pick face down until you turn it over. Each day's picks lean on another dish you love, and once a week go further out (D077). In You you can also say what you don't eat and the most a dish may cost. The food limits are guesses from dish descriptions, not an allergy check. On major holidays the pick says that hours may differ. If iOS allows notifications, one asks how lunch was, an hour after a lunch you slid to go for; it has its own switch in You. Picks come from one lunch area, which follows the phone's location while the app is open or is picked by hand (during setup or in You); only the area's name is kept (D069). The list has the areas with dishes in your data file; with more than 12 it can be searched by area, city or county (D071). While it follows the phone, today's picks favor places within a walk, also just across the area's border, and the card says how long the walk is (D070); the distances are worked out on the phone and never saved. The weekday lunch reminder (turn it on during setup or in You; 11:45 by default) names the pick, with a title such as "Feeling Thai today?", and has no action buttons; tapping it opens Today. Also: Not today, "Dine in, takeout or delivery?" (Apple Maps directions, the restaurant's website, or a DoorDash / Uber Eats / Grubhub search for the restaurant, which stands in until real delivery links exist), "Did you eat it?" and "Did you enjoy it?" (both on the home screen, at any time on the lunch's own day or later, after which the map shows the dish's town in color; D075, D073), and a journal of dishes and the restaurants you've been to. In a build with `EXPO_PUBLIC_NOSH_MAP_TEST=1`, You → Developer → Replay onboarding shows the setup again without saving anything. Erase everything from You. Deleting the app deletes its data.

After adding or changing a painting in `apps/mobile/assets/dishes/`, cut it out with `apps/mobile/scripts/cut_dishes.py` (its header says how), then run `npm run gen-dish-images` from `apps/mobile`.

### Cuisine-policy simulation

```bash
uv sync
uv run python -m spike.cuisine_policy_sim --users 500 --no-churn
```

Picking the cuisine you have visited least, the original idea, does worse than random, because rarely visited cuisines are often ones you don't like. A policy that learns from your answers does best, and it is the one `policy_v0` uses:

| Policy (500 simulated users, 90 days, no churn) | New restaurants tried | Rejections per session |
|---|---|---|
| Lowest been-to share | 64.3 | 1.64 |
| Random | 76.1 | 1.08 |
| Thompson sampling with a history prior | 80.5 | 0.87 |
| Oracle (upper bound) | 82.0 | 0.81 |

Drop `--no-churn` to let rejections make simulated users mute the app.

---

## Tests and checks

Simulation tests, from the repository root:

```bash
uv run pytest tests/ -q
```

API lint, format, types and unit tests (no database needed):

```bash
cd services/api
uv run --frozen ruff check app/ jobs/ tests/
uv run --frozen ruff format --check app/ jobs/ tests/
uv run --frozen mypy app/ jobs/ --strict
uv run --frozen pytest tests/ -q -m "not integration"
```

API integration tests and the migration round trip, against the disposable test database on port 5433:

```bash
docker compose --profile test up -d db_test

cd services/api
DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5433/nosh_test \
APP_ENVIRONMENT=test AUTH_LOCAL_DEV=true \
  uv run --frozen pytest tests/ -q -m "integration"

export DATABASE_URL=postgresql+psycopg2://nosh:nosh_dev@localhost:5433/nosh_test
uv run --frozen alembic downgrade base
uv run --frozen alembic upgrade head
uv run --frozen alembic check    # should report no new upgrade operations
```

The tests empty tables, so pytest refuses to start if `DATABASE_URL` names a database without the word `test` in its name, such as `nosh_dev`. Run `downgrade` only against the test database. The development database on port 5432 only ever runs `upgrade head`.

Mobile:

```bash
cd apps/mobile
npm run typecheck && npm run lint && npm test -- --runInBand
npx expo install --check && npx expo-doctor
```

Browser tests: Playwright runs the app as a web page, with invented restaurants and, for the server source, the real API on a throwaway database. They are not part of CI. What they need and what they cannot test is in [`apps/mobile/e2e/README.md`](apps/mobile/e2e/README.md).

```bash
cd apps/mobile
npm run e2e:personal
npm run e2e:server
```

## Deploy the API

The API runs on one small Fly.io machine with the Supabase project's Postgres (D030), first deployed on 2026-12-24. For a later deploy, only step 3 is needed. Run everything from `services/api`, signed in to the [Fly command-line tool](https://fly.io/docs/flyctl/install/).

**1. Prepare the database, before the first deploy.** In the Supabase SQL editor:

```sql
create extension if not exists postgis with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

select e.extname, n.nspname from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
where e.extname in ('postgis', 'uuid-ossp');   -- both must say: extensions
```

PostGIS must not be in `public`: anyone with the app's publishable key could then change its tables. The migrations refuse to run until it is in `extensions`. It can't be moved, so if it is elsewhere and nothing uses it yet, drop it and create it again.

**2. Create the app and set its secrets.** The name is a placeholder; to change it, use the new name here and in `fly.toml`.

```bash
fly apps create nosh-api-winston
fly secrets import --stage
```

The second command waits for input. Paste these lines with the real values, press Return, then Ctrl-D. This keeps the values out of your shell history.

```
DATABASE_URL=postgresql://postgres:<password>@db.<project>.supabase.co:5432/postgres?sslmode=require
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role or secret key>
```

- Copy the connection string from Supabase's **Connect** dialog and add `?sslmode=require`. Use the **direct connection** (IPv6 only, without Supabase's IPv4 add-on) or the **session pooler** (IPv4, user `postgres.<project>`). Both use port 5432. Never use the transaction pooler on port 6543: it breaks the API's prepared statements.
- Percent-encode special characters in the password: `@` is `%40`, `/` is `%2F`, `#` is `%23`, `%` is `%25`.
- Add no other options to the address: the API's driver rejects ones such as `application_name`.
- `sslmode=require` encrypts the connection but does not check the server's identity. `verify-full` would, but needs Supabase's certificate in the image; not set up.
- A project still on the legacy shared JWT secret also needs `SUPABASE_JWT_SECRET`.
- Never set `AUTH_LOCAL_DEV`. The server refuses to start with it in production.

**3. Deploy and check.**

```bash
fly deploy --ha=false    # one machine; the default makes two
curl https://nosh-api-winston.fly.dev/health/live     # the server is up
curl https://nosh-api-winston.fly.dev/health/ready    # it reaches the database
fly logs
```

Each deploy first runs `alembic upgrade head` in a temporary machine. If that fails, the deploy stops and the running version stays. The machine stops when idle, so the first request after a pause takes longer (not yet timed on Fly.io).

A new database is empty, and both checks pass anyway: load the catalog, restaurants and menus next. On Supabase's Free plan a project pauses after about a week with little database activity; `/health/live` stays green, but requests fail until it is resumed in the dashboard.

The image has no batch jobs. Run those from your own machine with `DATABASE_URL` set to the same database; use the session pooler if your network has no IPv6.

**Roll back** to an earlier image:

```bash
fly releases --image
fly deploy --ha=false --skip-release-command --image <image from the list>
```

`--skip-release-command` is needed when the newer version added a migration, because the older image doesn't know that migration and would fail. This rolls back the code only; the database keeps the newer schema, so check that the older code can run on it. Avoid `alembic downgrade` in production: it can delete data, and below `0002` it opens the tables to Supabase's Data API again.

### End the pilot

Nosh keeps the pilot's data until 90 days after the pilot ends, then deletes it (D079). Nothing happens until you say when it ended. **The deletion covers every user and cannot be undone.**

1. Set the last day of the pilot, with the real date:

   ```bash
   fly secrets set PILOT_END_DATE=YYYY-MM-DD
   ```

   The server restarts and, 30 seconds later, records the date. Check the line `Pilot retention: end date …, deletion due on …` in `fly logs`. A date must have been recorded for 7 days before it deletes anything, so a wrong one can still be corrected: set it again, or run `fly secrets unset PILOT_END_DATE`. After unsetting it, wait for the line `the earlier end date … was removed`: only then does the same date, set again, wait a full 7 days.

   Set the date on the server before you run the job below with `--apply`. Both use the same record. If the job recorded the date a week or more ago, a server started with that date can delete within 30 seconds; and a server that starts without the date removes the record.

   The 90 days are counted in UTC from the start of that day. In California the deletion can therefore begin late in the afternoon of day 89.

2. On or after the due date, wake the server with any request, for example `curl https://nosh-api-winston.fly.dev/health/live`, and read `fly logs` a minute later. It checks 30 seconds after each start and then daily, but only while it is awake. If the Supabase project is paused, resume it first.

   Or run the job from `services/api`, with the server's settings:

   ```bash
   # Report only. Add --apply to delete what is due.
   DATABASE_URL=<the server's> SUPABASE_URL=<the server's> SUPABASE_SERVICE_ROLE_KEY=<the server's> \
   AUTH_LOCAL_DEV=false PILOT_END_DATE=YYYY-MM-DD \
     uv run --frozen python -m jobs.delete_after_pilot.delete
   ```

   The job first prints the database and the Supabase host it acts on. **Check that they belong together.** If it warns `0 sign-in identities deleted` and some `not found`, the address and key may be another project's. Their IDs are then kept, and the server logs the same as an error. Look at the project's users. If it is the right project and the sign-ins really are gone, run the job with `--apply --identities-already-gone`. That project is then remembered as the right one until the end date is changed or removed, for the server too, so use the flag only when you have looked.

   A project that has deleted a sign-in itself is remembered in the same way. So you need not do anything when a tester uses the app within about an hour after the deletion: their phone can still write until its access token expires, and the next check removes that again.

3. Check that nothing was left: run the job again without `--apply`. It should say `Users with data: 0`. Someone who signed up during the deletion, or whose phone wrote just after it, goes with the next run. Without a usable key the sign-ins stay and are counted; run it again with the key. Then look at the users in Supabase's dashboard: people who signed in but have no data in Nosh are not found by this. Logs, email records and backups are yours to clear.

4. Before a second pilot, run `fly secrets unset PILOT_END_DATE`. Until then, everyone who signs up is deleted at the next daily check.

## Project structure

```
services/api/
  app/
    api/              Version 1 router
    auth/             Supabase token checks, identity deletion and the local-development adapter
    schedules/        Meal schedule
    catalog/          Dish catalog: tables, checks, loading, merges, batch scoring, search
    menus/            Provider menu items: table, reading a pull, loading, purge
    offerings/        Dish offerings: mapping menu lines, review, publishing, scoring
    places/           Restaurant data, PostGIS filtering, "been here" state, pilot restaurants' hours, areas
    recommendations/  Ranking (pure functions): policy_v0 for restaurants, dish_v2 for dishes, food limits
    suggestions/      Meal sessions: Go / Another / Not today / Been here already
    meals/            What was eaten after a Go on a dish: answers, corrections, journal, paused dishes
    visits/           Restaurants: confirmation, ratings, history, monthly progress
    retention/        Deletes everyone's data 90 days after the pilot ends (D079)
    users/            Profile, onboarding answers, and deletion of product data or the whole account
    notifications/    Tables for device tokens and deliveries
    core/             Database and errors
  jobs/               Batch jobs (fixture importer, catalog loader, catalog batch scorer, menu loader and purge, pilot restaurant facts, area list, menu mapping, offering review, mapping scorer, deletion after the pilot)
  alembic/            Database migrations
  tests/              Unit and integration tests
apps/mobile/
  app/                Screens: sign-in, suggestion, schedule, history, progress, settings, confirmation
  app/personal/       Personal-mode screens (D051): onboarding, the home screen (Map, Today, You), confirmation, journal, settings
  src/                API client, auth, hooks and components; src/personal/ holds personal mode's logic, src/server/ its server source (D074)
catalog/              Dish catalog rules, run report, 500-dish sample and answer-key corrections
prototypes/           Dish-first web prototypes: lunch pick and catalog explorer
spike/                Cuisine-policy simulation
tests/                Simulation tests
db/                   Docker database setup (PostGIS)
.claude/skills/       Restaurant, menu and hours gathering workflow
.github/              CI workflow and pull request template
docs/                 Historical research and early design notes (not canonical)
```

## Current limits

- **Fixture restaurants.** Suggestions come from 20 fictional San Francisco places loaded by the importer.
- **Placeholder location.** The app anchors every session at one fixed San Francisco point.
- **Suggestions only when you open the app.** There are no push notifications yet; the database has tables for them, but there is no sending worker.
- **No reminder after Go.** The confirmation screen opens right after Go; "Remind me later" just closes it.
- **API-only features.** Place-state edits and rating corrections exist in the API, but the app has no screens for them.
- **Price ceiling not applied.** The app sets the old 1 to 4 ceiling, which is accepted and unused. Dish suggestions use a limit in dollars (`price_limit_cents`), which the app does not show yet.
- **No offline retry, with one exception.** Failed writes are not queued for retry. With the server source (D074, off by default), an answer after lunch is kept on the phone and sent again until the server has it (D078).
- **Dishes only in the personal build.** The normal app still suggests restaurants. The server can suggest dishes, but none are published. Dish suggestions exist in the [prototypes](prototypes/) and in the owner-only personal build (D051), which uses the unreviewed lunch-pick data and keeps everything on the phone.
- **Not shipped.** The API is [deployed](#deploy-the-api), but no app build uses it. A TestFlight build for testers is still to come; only the owner's personal build is on TestFlight (`apps/mobile/eas.json`, profile `personal`), uploaded on 2026-12-16.

## Documentation

| Document | Contents |
|---|---|
| [PRODUCT.md](PRODUCT.md) | Requirements, success measures and non-goals |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Data model, API and system boundaries |
| [RECOMMENDATIONS.md](RECOMMENDATIONS.md) | How suggestions are filtered and ranked |
| [DECISIONS.md](DECISIONS.md) | Product and technical decisions with their reasons, and the open questions |
| [IMPLEMENTATION_HANDOFF.md](IMPLEMENTATION_HANDOFF.md) | Milestones and what comes next |
| [notes.md](notes.md) | Dated project log |
| [AGENTS.md](AGENTS.md) | Brief for coding agents; [CLAUDE.md](CLAUDE.md) imports it and adds instructions for Claude Code |
| [catalog/README.md](catalog/README.md) | The dish catalog: files, versions and known gaps |
| [docs/](docs/) | Historical research and early design notes; not canonical |
