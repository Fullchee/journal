# Startup performance (web build, Expo SDK 58)

Measured 2026-11-29 for [#59](https://github.com/Fullchee/journal/issues/59): what makes launch slow, measured on the web build because it gives a faster loop than the emulator.

## Result

**lucide-react-native's entry bundled every icon.** Metro doesn't tree-shake, so one `import { X } from "lucide-react-native"` pulled in and evaluated all ~2,000 icons. Each icon now imports from its own file (`lucide-react-native/icons/<name>`), and Oxlint's `no-restricted-imports` blocks the entry.

| Metric (4× CPU, cold, median of 9)        | Before   | After    | Change |
| ----------------------------------------- | -------- | -------- | ------ |
| First screen: Check-in heading in the DOM | 1,183 ms | 991 ms   | −16%   |
| Last API response (data ready)            | 1,196 ms | 1,004 ms | −16%   |
| First contentful paint                    | 908 ms   | 716 ms   | −21%   |
| Initial scripts evaluated (`load` event)  | 289 ms   | 231 ms   | −20%   |
| Web JS downloaded                         | 7,890 KB | 5,429 KB | −31%   |
| Android Hermes bundle (`expo export`)     | 11.7 MB  | 9.3 MB   | −20%   |

Without CPU throttling the first screen moved from 757 ms to 747 ms: on a fast laptop, waits dominate, not JS (see [web-only costs](#costs-that-apply-to-web-only)). The 4× row stands in for a mid-range phone, where JS work dominates.

## Method

1. **Build**: `bunx expo export -p web --source-maps`, the production bundle, not Metro's dev bundle.
2. **Serve**: a static server for the export that forwards `/api/*` to the seeded local API from `.maestro/api/start.sh` (the same data `screenshot:web` uses).
3. **Measure**: Playwright with Chrome's CPU throttled 4×, 390 px wide, Sentry requests blocked. A `MutationObserver` records when "How's the weather?" first reaches the DOM.
4. **Runs**: median of 9 cold loads (fresh browser context) and 9 warm loads (a visit first fills the persisted cache and HTTP cache).
5. **Attribute**: a CDP CPU profile maps each sample back to its package through the chunk's sectioned source map.

Warm loads came within 10 ms of cold ones in every build, so the table shows only cold.

## Costs that apply to Android

Shares are of the 1,183 ms first screen before the fix (4× CPU).

| Cost                                                                                                                                                               | Share                       | Fixed?                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Every lucide icon** (2.5 MB of the 4.9 MB shared chunk)                                                                                                          | 192 ms, 16%                 | Yes, the per-icon imports above                                                                                                                                                                                                                 |
| **Rendering the first screen** (react-dom, react-native-web, expo-router, Uniwind) from route load to heading                                                      | ~270 ms, 23%                | No: framework work. No single component stood out in the profile                                                                                                                                                                                |
| **Sentry's JS** (1.5 MB of the 1.9 MB root layout chunk), evaluated and initialised before the first render                                                        | ~80 ms, 7%                  | No. `initSentry` runs before the first render on purpose, to catch boot errors and the app start trace. On web, replay (35 ms) and feedback are the bulk; Android's replay is native                                                            |
| **zod/mini re-exports every locale** as `z.locales` (300 KB). The app sets no locale                                                                               | 15 ms, 1%                   | No. Stubbing it needs a Metro resolver override of zod internals; that hack isn't worth 1%                                                                                                                                                      |
| **Duplicate requests**: the signed-in background hooks fetch the Habit tracker and Check-ins, then the Check-in screen mounts ~280 ms later and fetches them again | 0% (2 of 6 requests wasted) | No. The heading doesn't wait on them. A default `staleTime` would drop them, but `useHabitRecords` treats a refetch after mount as the signal that Fitbit writes are safe, so Fitbit auto-log would stall (`fitbit-writers-test.tsx` caught it) |
| **Persisted cache restore** (2.6 KB seeded, 0.01 ms to parse)                                                                                                      | 0%                          | Nothing to fix: screens render without waiting for the restore. It grows with real data, mostly the streak history                                                                                                                              |

## Costs that apply to web only

| Cost                                                                                                                                                                                                                 | Size                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **An idle wait before the root layout commits.** It renders at ~160 ms but commits at ~360 ms (1× CPU), with the main thread idle in between. This matches React 19's 300 ms Suspense reveal throttle on lazy routes | 156 ms, 21% at 1×. Android has no async routes, so no lazy boundary                     |
| **Fonts gate the first render.** Seven TTFs, 1.7 MB, download before `RootStack` shows anything                                                                                                                      | ~20 ms from localhost; seconds on a phone network. Android loads them from local assets |
| **Route chunk waterfall.** `index.js` loads only after fonts and auth are ready, because the Stack renders then                                                                                                      | ~50 ms, 4% at 4×                                                                        |

## Costs that apply to native only (not measured)

- **Hermes bundle load**: the 9.3 MB bytecode file is memory-mapped at launch. Smaller is better; the lucide fix cut 2.4 MB.
- **Native module init**: Sentry's native SDK, expo-sqlite (the persisted cache), Health Connect and the notification module start before JS runs.
- **Auth status**: `auth.native.ts` reads the session from SecureStore before `RootStack` leaves the splash; web resolves at once.
- **Signed-in background hooks**: alarm scheduling, the Check-in prompt, Health Connect and Fitbit auto-log, widgets and screen time all start on the first signed-in render. On web they are stubs. Since 2026-11-30 they, and the APK update check, wait for the JS thread's first idle after the first screen (`BackgroundJobs` in `src/app/_layout.tsx`).

## Android evidence (2026-11-30)

- **Sentry app start** (3 cold starts, 30 days): process init 40–54 ms, JS bundle before the React root 257–317 ms, cold start to the root's first frame 485–622 ms. Sentry ends the span before the splash hides, so the font and session wait and the first screen are not in it.
- **expo-updates download**: 0.9–2.7 s in the background on each launch after a `main` push. The next launch runs the new update, and `cacheVersion` drops the persisted queries, so that launch waits on the network for its first screen. `main` took 1–40 pushes a day in late November.
- **Route modules load on demand**: Expo Router calls `getComponent` only when a screen renders, so the Check-in screen's modules evaluate after fonts and the session load, while the splash still shows.
- **Android Hermes bundle**: 7.6 MB. Sentry is the largest app-chosen dependency (about 2.2 MB of source, including web replay and feedback that Android never runs).

## Next candidates

1. **Measure on a device** with EAS Observe's cold-launch and TTI metrics, to rank the native-only costs above.
2. **Defer web Sentry replay** with `Sentry.addIntegration` after the first render, if the owner accepts losing the first second of on-error replay.
3. **Prefetch the Check-in screen's queries** (Parts, Check-ins) from the root layout, so its data arrives with the background hooks' requests instead of after the screen mounts.
