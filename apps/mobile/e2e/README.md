# Browser tests

Playwright runs the app as a web page on a phone-sized screen, in two builds:

| Command (from `apps/mobile`) | What it tests |
|---|---|
| `npm run e2e:personal` | Everything on the phone (D051), with invented restaurants |
| `npm run e2e:server` | The same screens with an account (D074), on the real API on this computer with a throwaway database |

Each command builds the app first (about half a minute). While you only change tests, skip that with `npm run e2e:personal:only` or `npm run e2e:server:only`. Options go to Playwright after `--`:

```bash
npm run e2e:personal:only -- phone.spec.ts -g "Erase"     # one file, one test
npm run e2e:server:only -- --repeat-each 5                # look for a test that is not reliable
npx playwright show-report e2e/.report/personal           # the last report
```

**You need:** `npm ci`, and Playwright's own Chromium (`npx playwright install chromium`). The version of `@playwright/test` is fixed, because each version wants one build of Chromium (1.63.0: build 1243). For the server mode also [uv](https://docs.astral.sh/uv/) and PostgreSQL with PostGIS:

- With Docker: `docker compose --profile test up -d db_test`, then set `E2E_DATABASE_URL=postgresql+asyncpg://nosh:nosh_dev@localhost:5433/nosh_test_e2e`.
- As root on a Linux machine with its own PostgreSQL 16: nothing. The script starts it if it is down and adds the role `nosh`.

The database `nosh_test_e2e` is created, migrated and **emptied** before the API starts. The script refuses a name without the words `test` and `e2e`, and any address but this computer.

To keep the API between runs: `npm run e2e:api -- start` (also `stop` and `status`). The tests then use the one that runs, and start about 5 seconds sooner.

## Writing a test

```ts
import { at, TUESDAY } from '../../support/clock';
import { go, onboard, pickInFront } from '../../support/app';
import { expect, test } from '../../support/test'; // never from '@playwright/test'

test.use({ now: at(TUESDAY, '13:10') }); // left out: Tuesday, 11:30

test('…', async ({ phone }) => {
  const { page } = phone; // the usual Playwright page
  await phone.open();
  await onboard(phone, { loves: [31], area: 'san-mateo' });
  const { dish, place } = await pickInFront(phone);
  await go(phone);
});
```

- `support/phone.ts` is the phone around the app: `wait`, `waitUntil`, `goOffline`, `goOnline`, `failApi`, `slowApi`, `alerts`, `answerAlert`, `answerNotificationsWith`, `notifications`, `tapNotification`, `opened` (links), `reinstall` (empties the storage) and `shot`.
- `support/app.ts` has the steps through the app: `signIn`, `onboard`, `answerLimits`, `pickInFront`, `go`, `answerLunch`, `tab`.
- `tests/*/phone.spec.ts` uses each of them once.
- Every test starts on an empty phone. In server mode, `signIn` makes up a new account unless it is given one, so tests can run side by side. Do not change restaurants or dishes in the database from a test.
- Pictures go to `screenshots/<mode>-<name>.png`, which Git ignores. They are for looking at; nothing compares them.
- A test fails by itself if the page has an uncaught error, or if anything asks for an address outside this computer.
- All three tabs are always in the page, two of them moved off the screen. Use `toBeInViewport()`, not `toBeVisible()`, to say which one is open.
- The clock runs on from its start. `phone.wait(6)` skips six seconds, such as the five of Undo. To be sure of a location, use Playwright's `geolocation` and `permissions` (an example is in `tests/personal/phone.spec.ts`).

The restaurants and dishes are in `fixtures/restaurants.txt` and `fixtures/dishes.txt`. After a change, run `python3 e2e/fixtures/build.py` and commit `pilot-data.json` too. Everything there is invented; never put real provider data in it.

## What is not real

Only `NOSH_E2E=1`, which only `web/build.mjs` sets, turns these on (`web/metro.js`). A build for a phone has none of it.

| Part | In these tests |
|---|---|
| Restaurants, menus, prices | Invented. Dish numbers match the paintings in `assets/dishes` |
| `Alert.alert` | Shows nothing in a browser. A stand-in writes it down and waits until the test presses a button |
| Notifications | A list in the page's storage. None appears by itself; a test can read the list and "tap" one |
| Keychain (`expo-secure-store`) | Plain `localStorage` |
| Links to other apps | Written down, never opened |
| Notch and home indicator | The browser is given those of an iPhone 15; Expo Router leaves them out on the web, so its provider is replaced |
| Drawing library (Skia) | The real one, in its web version (CanvasKit, from `node_modules`), drawn by the processor |
| Sign-in | The API's local development mode: any UUID is an account. Email codes and Supabase are not tested |
| Time | The page's clock is set by the test. The API takes its time from the page (`server/api.py`), but times that PostgreSQL writes itself are real |
| No connection | Requests to the API fail. The app itself still opens, as on a phone |

## What a browser cannot test

- iOS itself: real notifications and their permission question, the Keychain, Apple Maps and delivery apps opening, VoiceOver, larger text, haptics, the keyboard covering a field, the swipe back.
- How it looks to the last detail: text is measured by Chromium, `adjustsFontSizeToFit` does nothing on the web, so a long name can be cut here and fit on the phone, and switches are react-native-web's own.
- Speed and smoothness. The map is drawn without a graphics card.
- iOS stopping the app in the background. `phone.wait` only jumps the clock.
- Supabase sign-in, account deletion (the local API answers 503), and anything about the live server.
