# Taste map, step 0: the risk test

This test answers one question before the new design is built: **does the moving map run smoothly on your iPhone?** It takes about 20 minutes.

The test is one hidden, throwaway screen. It loads your pilot dishes and draws 13 of them on a rough map. It saves nothing, and your lunch picks, history and reminder work as before. Since 2026-12-23, at the owner's request, the screen is also in the owner's personal TestFlight build (see "Open the test in TestFlight" below).

Only the map's movement is being tested. The regions are rough guesses, the "tried" dishes are pretend, and the fonts and pictures are placeholders.

## Before you start

- Turn off automatic App Store updates on the iPhone (Settings, Apps, App Store, App Updates; on iOS 17 and older: Settings, App Store, App Updates). Expo Go is due to move to the next version in early January, and this app needs the current one (SDK 58).
- In iPhone Settings, turn off **Low Power Mode** (Battery) and **Reduce Motion** (Accessibility, Motion). Either one changes the animation.
- Put the iPhone and the Mac on the same Wi-Fi.

## Open the test

These steps make a second folder, `~/Developer/nosh-maptest`, that holds the test branch. Nothing in your main folder, `~/Developer/nosh`, changes: its files and branch stay as they are, and the data command only reads the pilot data file there.

On the Mac, in Terminal:

```bash
cd ~/Developer/nosh
git fetch origin
git worktree add ../nosh-maptest tastemap/m0-map-risk-test
cd ../nosh-maptest/apps/mobile
npm ci
npm run copy-pilot-data -- ~/Developer/nosh/data/pilot/netlify/nosh-lunch-pick/data.json
EXPO_PUBLIC_NOSH_MODE=personal npx expo start -c --no-dev --minify
```

If `~/Developer/nosh-maptest` already exists from an earlier run, skip the `git worktree add` line. Update that folder instead, then carry on from the `cd ../nosh-maptest/apps/mobile` line:

```bash
cd ~/Developer/nosh-maptest
git pull
```

If a git command shows an error, stop and ask before going on.

On the iPhone:

1. Scan the code in Terminal with the Camera app. Expo Go opens Nosh. The first load can take a minute or two.
2. If Nosh asks you to pick dishes, finish that first. Expo Go keeps its own storage, so your real history is not there. That is normal.
3. Tap the Settings icon at the top right and scroll to the bottom. Under **Developer**, tap **Map test**.

You can also open it with a link: in Safari on the iPhone, type the `exp://` address that Terminal shows, followed by `/--/personal/map-test`.

## Open the test in TestFlight

The owner's personal TestFlight build includes the test from the first build made after 2026-12-23 on this branch. Its build profile sets `EXPO_PUBLIC_NOSH_MAP_TEST=1`; no other profile does.

1. Update Nosh in TestFlight and open it.
2. Tap the Settings icon at the top right and scroll to the bottom. Under **Developer**, tap **Map test**.

Checks 1 to 4 work the same way there. Check 5 needs the development menu, so do it in Expo Go. This app has your real history; the test does not change it.

## What you can do on the screen

| Do this | What should happen |
| --- | --- |
| Swipe left or right, or tap the three buttons | The map glides between Map, Today and You |
| Swipe up on Today | The map glides to the next of three towns |
| Tap a town on the Map tab | A dark ring appears and its name shows below |
| Tap **Next day** on the Map tab | Three towns fade out and three fade in |
| Tap **Reset numbers** | All counts go back to zero |

The numbers update when a glide ends. "UI" is the part of the phone that moves the map. "JS" is the part that runs the app's logic.

## Pass or fail

First write down your iPhone model, because the right fps depends on it. Most iPhones show up to 60 frames a second. Pro models from the iPhone 13 Pro on, and some newer standard models, show up to 120; Apple calls this "ProMotion" in the phone's tech specs. On a 120 Hz iPhone the UI fps should sit near 120.

Tap **Reset numbers** before each check. Your eyes decide; the numbers back them up.

- [ ] **1. It follows your finger.** Make 30 tab swipes in a row (the "tab swipes" count helps). Pass: the map stays under your finger and you see no stutter.
  Numbers that back it up, on the "Since reset" line: UI fps at least 90 percent of your phone's maximum (55 or more on a 60 Hz iPhone, 108 or more on a 120 Hz one), slow frames no more than 1 in 100, longest no more than 50 ms.
- [ ] **2. The color flood is clean.** Go into Today and back out 10 times (the "floods" count helps). Pass: the color opens and closes every time without a hitch or a flash. Same numbers as check 1.
- [ ] **3. It stays sharp.** Look closely at Today. Pass: the edge of the circle and the road look crisp. The painting may look slightly soft; ignore that, because larger cut-outs come in step 2.
- [ ] **4. Every town answers the first tap.** On the Map tab, tap each town once. Tap the part of the town you can see: on a small phone, or with large text, the bottom panel can cover the lowest towns. Pass: it says "13 of 13 towns tapped" after 13 taps.
- [ ] **5. Memory stays level.** See below. Pass: after five minutes of use, memory has grown by less than 30 MB and stays under 300 MB.

The numbers in checks 1 and 2 are starting limits that Claude added. The limits in check 5 come from the plan, which also calls them starting limits.

A "slow frame" took at least one and a half times as long as that glide's usual frame, so the count works on both kinds of iPhone. If a 120 Hz iPhone sits near 60 fps, check that Low Power Mode is off and the phone is not hot, then try again. If it stays near 60, write that down even if the map looks smooth.

### Check 5: memory

This check needs development mode, so do it separately. The map will feel slower; ignore that.

1. In Terminal, press Control-C, then run this from the test folder:

   ```bash
   cd ~/Developer/nosh-maptest/apps/mobile
   EXPO_PUBLIC_NOSH_MODE=personal npx expo start -c
   ```

2. Open the map test again. Shake the phone to open the developer menu, and tap **Toggle performance monitor**.
3. Use the map for about 30 seconds, then write down the **RAM** number.
4. For five minutes, keep swiping between tabs, swiping up on Today, and tapping Next day.
5. Write down the RAM number again.

The number includes Expo Go itself. If it starts above 300 MB, write that down and compare only the growth.

## Write down

| | Result |
| --- | --- |
| iPhone model and iOS version | |
| Check 1: pass or fail, UI fps, JS fps, slow frames, longest | |
| Check 2: pass or fail, UI fps, slow frames, longest | |
| Check 3: pass or fail | |
| Check 4: pass or fail | |
| Check 5: RAM at the start and after five minutes | |

A screen recording of anything that looks wrong helps a lot.

## If something fails

Take the first step that fixes it, then run the checks again:

1. Keep Skia (the drawing library), but use ready-made pencil pictures and a simpler flood.
2. Draw the map with `react-native-svg` and ordinary pictures, and cross-fade between three fixed views.
3. Use three still maps, one per tab.

If everything passes, step 1 (the real map data) can start.

## Go back to the normal app

In Terminal, press Control-C. Nothing else is needed, because your main folder never changed.

If you want to remove the extra folder later, run:

```bash
cd ~/Developer/nosh
git worktree remove ../nosh-maptest
```

This deletes the `nosh-maptest` folder only.
