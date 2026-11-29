# Maintainable tests under a 100% coverage gate

How to keep the app, `src/core` and Worker suites readable and low on duplication. Sources checked 2026-11-29 against Expo SDK 58, RNTL 14, TanStack Query 5, Jest 30 and Wrangler 4.158.

## Recommendations

Ranked by payoff for this repo.

1. **Test behaviour through the public seam, not internals.** Query by role, act with `userEvent`, assert what the screen shows or what the fake server received. This keeps 100% coverage from turning into brittle tests ([SWE at Google ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
2. **Keep factories with overrides as the one way to build test data.** `jest/fixtures.ts` already does this. Name only the fields a test cares about at the call site ([ch. 12, shared values](https://abseil.io/resources/swe-book/html/ch12.html)).
3. **Add one `renderWithClient` helper for non-route component tests.** Several files build `new QueryClient({ defaultOptions: { queries: { retry: false } } })` and a provider by hand. A shared wrapper is the RNTL-documented pattern ([RNTL setup](https://testing-library.com/docs/react-native-testing-library/setup/)).
4. **Keep the hand-rolled `fakeApi`; skip MSW.** MSW's React Native package says "use at your own risk", and its Jest path fights jsdom-style globals ([MSW React Native](https://mswjs.io/docs/integrations/react-native), [MSW FAQ](https://mswjs.io/docs/faq/)).
5. **Keep the Worker on Jest with the `node:sqlite` D1 fake.** Cloudflare's in-runtime tests need Vitest. Add a small contract test only if the fake drifts from D1 ([Cloudflare Vitest](https://developers.cloudflare.com/workers/testing/vitest-integration/), [ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)).
6. **Prefer DAMP test bodies: relevant details in, boilerplate out.** A helper may hide setup, never the input that causes the result ([AHA testing](https://kentcdodds.com/blog/aha-testing), [ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
7. **Use `it.each` for pure `src/core` input→output tables only.** Use object rows with `$name` titles. Keep screen workflows as plain tests ([Jest `test.each`](https://jestjs.io/docs/api#testeachtablename-fn-timeout)).
8. **Write one test per user workflow, and split files by feature past ~800 lines.** Long tests are fine; shared mutable `beforeAll` state is not ([Write fewer, longer tests](https://kentcdodds.com/blog/write-fewer-longer-tests)).

## 1. Factories vs static fixtures

**Findings**

- **Helpers with defaults beat shared constants.** SWE at Google says helpers should take only the values a test cares about, with sensible defaults. Shared constants hide why a value was chosen ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
- **Kent C. Dodds calls this a "Test Object Factory".** Build default inputs once and override what differs, so the difference between two tests stands out ([AHA testing](https://kentcdodds.com/blog/aha-testing)).
- **State the value you assert on.** "Relevant? In. Irrelevant? Out." ([Keep cause and effect clear](https://testing.googleblog.com/2017/01/testing-on-toilet-keep-cause-and-effect.html)).

**This repo**

- **Already does it.** `jest/fixtures.ts` exports `habit(over)`, `checkIn(over)` and `connection(over)`, each returning a valid typed row. `src/core/__tests__/helpers/habit.ts` holds `makeHabit`.
- **Keep factories typed by the domain type** (`Partial<Habit>`), so a schema change breaks the factory once, not every test.
- **Spell out the field the test is about,** even when it equals the default: `habit({ name: "Walk" })` before asserting "Walk" appears.
- **Keep static files for large, opaque inputs only.** `jest/__fixtures__/routes` and `worker/test/fixtures/seed.sql` fit that bill. Don't grow `seed.sql` to set up one test's edge case; insert that row in the test.

## 2. Custom render and providers

**Findings**

- **RNTL recommends a custom `render`.** "It's often useful to define a custom render method that includes things like global context providers." Re-export the library and override `render` ([RNTL setup](https://testing-library.com/docs/react-native-testing-library/setup/), [RNTL `render` wrapper](https://oss.callstack.com/react-native-testing-library/docs/api/render)).
- **TanStack Query wants a fresh client per test,** with `retry: false`. "Defaults are only taken as a fallback", so a per-query `retry` still wins ([TanStack testing](https://tanstack.com/query/latest/docs/framework/react/guides/testing)).
- **Set `retry` in defaults, not on `useQuery`.** A hard-coded per-query value can't be turned off in tests; use `setQueryDefaults` instead ([TkDodo, Testing React Query](https://tkdodo.eu/blog/testing-react-query)).
- **`gcTime: Infinity` only matters if you set `gcTime`.** It avoids the "Jest did not exit" warning ([TanStack testing](https://tanstack.com/query/latest/docs/framework/react/guides/testing)).

**This repo**

- **Route tests already share providers** through `jest/route-mocks.tsx` (`mockDataProvider`, `routeQueryClient`, `setOnline`).
- **`jest/setup.ts` unrefs TanStack's timers,** so the exit problem is solved globally; leave `gcTime` alone in tests.
- **Could adopt: one `renderWithClient(ui, client?)` in `jest/`.** `plan-screen-test.tsx`, `session-brief-screen-test.tsx`, `log-box-test.tsx` and `habits-screen-test.tsx` each build a retry-off client by hand. A shared `testQueryClient()` removes that repetition. Return the client so tests can seed `setQueryData`.

## 3. Where `jest.mock` calls belong

**Findings**

- **jest-expo mocks the native half of the Expo SDK.** It "mocks the native part of the Expo SDK and handles most of the configuration" ([Expo unit testing](https://docs.expo.dev/develop/unit-testing/)). The lists live in `jest-expo/src/preset/moduleMocks/` (`expoModules.js`, `thirdPartyModules.js`).
- **`__mocks__` next to `node_modules` applies automatically,** but user modules still need an explicit `jest.mock` call. The folder must sit inside the configured `roots` ([Jest manual mocks](https://jestjs.io/docs/manual-mocks)).
- **`jest.mock` must share scope with the import,** and Jest hoists it above imports ([Jest manual mocks](https://jestjs.io/docs/manual-mocks)).

**Rule of thumb**

| Mock kind                                                                    | Where                                    |
| ---------------------------------------------------------------------------- | ---------------------------------------- |
| Native module with no JS behaviour a test checks (Sentry, Reanimated, audio) | `setupFiles` (`jest/setup.ts`)           |
| Third-party module that needs a hand stub everywhere (`lucide-react-native`) | `moduleNameMapper` to a file in `jest/`  |
| Seam a test asserts against (`apiFetch`, auth, data provider)                | Per file, wired to a shared `jest/` fake |
| Package mocked in most files with the same body                              | Move to `setupFiles`                     |

**This repo**

- **Already does this split.** `jest/setup.ts` holds native mocks; `moduleNameMapper` maps lucide, Reanimated and sonner.
- **`apiFetch` is mocked per file (54 files)** and answered by `fakeApi`. Keep it per file: it is the seam tests assert on, and a global mock would hide which tests touch the network.
- **Could adopt: move `uniwind` (32 files) and `expo-crypto` (14 files) into `setupFiles`** if their mock bodies match. Check that no test relies on the real module first.
- **Avoid root `__mocks__/`.** `roots` is `<rootDir>/src`, so Jest would not find it; `moduleNameMapper` is the working path here.

## 4. MSW vs a hand-rolled fake fetch

**Findings**

- **MSW's React Native support is the separate `@msw/react-native` package.** The docs warn: "Use this integration at your own risk." `msw/native` was removed ([MSW React Native](https://mswjs.io/docs/integrations/react-native)).
- **For Jest, MSW says to use its Node.js integration** ([MSW React Native](https://mswjs.io/docs/integrations/react-native)).
- **Jest environments break MSW's globals.** jsdom "intentionally replaces built-in APIs with polyfills". MSW calls its `jest-fixed-jsdom` fix "a workaround" and suggests Vitest ([MSW FAQ](https://mswjs.io/docs/faq/)).
- **TanStack's maintainer favours MSW** as "your single source of truth" for API mocks ([TkDodo](https://tkdodo.eu/blog/testing-react-query)).

**This repo**

- **Keep `jest/fake-api.ts`.** It fakes the app's own `apiFetch` seam, records every write and matches routes by path and query. That gives MSW's main benefit (one source of truth, state-based asserts) without the jest-expo environment risk.
- **Assert on `writes`, not on `apiFetch` call counts.** That is state testing, which SWE at Google prefers over interaction testing ([ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)).
- **Revisit MSW only if** the app moves to Vitest or a test needs real `fetch` semantics (headers, streaming).

## 5. Expo Router testing

**Findings**

- **`renderRouter` extends RNTL's `render`** and builds an in-memory router. It takes the same options plus `initialUrl` for deep links. Await it and the `testRouter` methods ([Expo Router testing](https://docs.expo.dev/router/reference/testing/)).
- **Route mocks come in four shapes:** an object of components, an array of route names (null components), a fixture directory path, or `{ appDir, overrides }` ([Expo Router testing](https://docs.expo.dev/router/reference/testing/)).
- **Custom matchers** assert navigation: `toHavePathname`, `toHaveSegments`, `toHaveSearchParams`, `toHavePathnameWithParams`, `toHaveRouterState` ([Expo Router testing](https://docs.expo.dev/router/reference/testing/)).
- **It needs RNTL 14 or newer,** and test files must sit outside `app/` ([Expo Router testing](https://docs.expo.dev/router/reference/testing/)).

**This repo**

- **Already uses it in 24 files,** with `preloadRoutes(APP_DIR)` per the failure log.
- **Use `{ appDir, overrides }` to stub one heavy neighbour route** instead of mocking its hooks.
- **Use an inline object map for navigation-only tests** (a component that calls `router.push`). It avoids loading the whole `src/app` tree.
- **Assert with `expect(screen).toHavePathname(...)`,** not with a mocked `router.push`: it checks the outcome, not the call.

## 6. Query priority and `userEvent`

**Findings**

- **RNTL's order: role, then text-input queries, then other accessible queries, then test ID.** "Users are not aware of test IDs" ([RNTL how to query](https://oss.callstack.com/react-native-testing-library/docs/guides/how-to-query)).
- **"If User Event supports a given interaction, prefer it over the Fire Event counterpart."** `fireEvent.press` only calls `onPress`; `userEvent.press` runs the whole press sequence ([RNTL user event](https://oss.callstack.com/react-native-testing-library/docs/api/events/user-event)).
- **Use fake timers with `press`:** each press takes at least 130 ms of React Native logic. The default setup handles Jest's fake timers ([RNTL user event](https://oss.callstack.com/react-native-testing-library/docs/api/events/user-event)).
- **Keep `fireEvent` for events with a payload** or no `userEvent` equivalent ([RNTL user event](https://oss.callstack.com/react-native-testing-library/docs/api/events/user-event)).

**This repo**

- **Mostly follows it.** `getByRole` is the most used query (about 700 calls); `getByTestId` has about 70.
- **`fireEvent.press` remains in two places without a reason.** `check-in-chart-test.tsx` passes touch coordinates, which is valid. `habit-widget-links-test.tsx:153` presses a "Try again" button with no payload; switch it to `userEvent.press`.
- **Audit `getByTestId` calls** when touching a file: most can become `getByRole(..., { name })` once the component has an accessible label.

## 7. `it.each` and table-driven tests

**Findings**

- **Jest: "Use `test.each` if you keep duplicating the same test with different data."** Object rows let titles use `$field`; template tables are not type-checked ([Jest API](https://jestjs.io/docs/api#testeachtablename-fn-timeout)).
- **Kent C. Dodds recommends tables for pure functions,** where a new case is a new row ([AHA testing](https://kentcdodds.com/blog/aha-testing)).
- **SWE at Google warns against logic in tests.** "Stick to straight-line code over clever logic" ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).

**When it helps**

- Pure `src/core` functions with one input and one output: date maths, parsers, `matches()`-style routing.
- Every row uses the same arrange, act and assert, and the title names the case: `it.each([{ input: "2026-01-31", expected: "2026-02-01" }])("$input → $expected", …)`.

**When it hurts**

- **Rows carry flags** (`shouldShowBanner`, `expectWrite`) that switch the body. Split those into separate tests.
- **Rows hold mock setups or whole fixtures.** The reader can no longer see cause and effect.
- **Screen workflows.** A table of user flows hides the steps.

**This repo**

- **72 files already use `.each`.** Prefer object rows with `$` titles over array rows with `%s`; type them with `it.each<Row>`.

## 8. DAMP vs DRY

**Findings**

- **SWE at Google: tests should be DAMP**, "Descriptive And Meaningful Phrases". Some duplication is fine when it makes a test clearer. The test body should hold what a reader needs ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
- **Shared setup harms when tests depend on its values.** It hides "important details in a separate initialization method" ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
- **Avoid generic validation helpers** called at the end of every test. Focused helpers that assert one conceptual fact are fine ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
- **AHA: avoid hasty abstraction.** Helpers that grow conditionals and nesting are harder to follow than the copy they replaced ([AHA testing](https://kentcdodds.com/blog/aha-testing)).
- **Google's TotT post** "Tests Too DRY? Make Them DAMP!" makes the same case ([Testing Blog, 2019](https://testing.googleblog.com/2019/12/testing-on-toilet-tests-too-dry-make.html)).

**This repo**

- **A helper may own boilerplate, never the cause.** `fakeApi({ "/api/habits": () => [habit({ name: "Walk" })] })` keeps the response visible. A `seedHabitsScreen()` helper that hides it does not.
- **A helper with a boolean or mode parameter is a smell.** Split it, or inline it back into the tests.
- **Wait for a second caller before adding a `jest/` helper,** matching the repo's coding rule.

## 9. Large files, naming and arrange/act/assert

**Findings**

- **Test behaviours, not methods.** A test name states the action and the outcome; an "and" hints at two behaviours ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)).
- **Fewer, longer tests per workflow.** One arrange, then as many act and assert steps as the flow needs. Shared mutable `beforeAll` state breaks isolation ([Write fewer, longer tests](https://kentcdodds.com/blog/write-fewer-longer-tests)).
- **Avoid deep `describe` nesting** and heavy shared `beforeEach` state ([AHA testing](https://kentcdodds.com/blog/aha-testing)).
- **jest-expo picks up `-test.tsx` files** in `__tests__` folders, either at the root or beside the code ([Expo unit testing](https://docs.expo.dev/develop/unit-testing/)).

**This repo**

- **The largest files are 650–770 lines** (`worker/test/habits.test.ts`, `src/core/__tests__/habit-day.test.ts`). Split at ~800 by feature or route, not by method: `habits-create.test.ts`, `habits-archive.test.ts`.
- **Name tests as sentences about behaviour:** `it("shows the streak after a check-in")`, not `it("calls updateStreak")`.
- **Separate arrange, act and assert with a blank line.** Skip `// Arrange` comments; the blank lines carry it.
- **Keep `describe` one level deep:** the unit or screen, then tests.

## 10. Testing the Cloudflare Worker

**Findings**

- **Cloudflare's unit-test tool is a Vitest plugin.** `@cloudflare/vitest-plugin` "runs your Vitest tests inside the Workers runtime" with Miniflare; `@cloudflare/vitest-pool-workers` users should migrate to it ([Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/)).
- **Storage isolation is per test file,** not per test ([Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/)).
- **It applies real D1 migrations** with `applyD1Migrations` from `cloudflare:test` ([Test APIs](https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/)).
- **No Jest support is documented.** The only runner-neutral option is Wrangler's `createTestHarness()`, "for integration testing from any Node.js test runner" ([Testing](https://developers.cloudflare.com/workers/testing/), [Test harness](https://developers.cloudflare.com/workers/testing/test-harness/)). The installed Wrangler 4.158 exports it.
- **Prefer real over fakes over stubs over interaction checks.** A fake needs its own contract tests to stay faithful ([ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)).

**This repo**

- **Already uses a high-fidelity fake.** `worker/test/helpers/d1.ts` runs every migration and `seed.sql` on `node:sqlite`, behind the `D1` interface. That is SQLite, the same engine D1 uses.
- **Stay on Jest.** Moving the Worker to Vitest would split the repo across two runners and three coverage configs for little gain.
- **Could adopt: a few `createTestHarness()` smoke tests** if the fake drifts (D1-only SQL, `batch()` transaction semantics). Run them outside the 100% gate, so coverage stays in the fast suite.
- **Keep fault injection in the fake.** `withVanishingRows` reproduces a race real D1 can't trigger on demand.

## 11. 100% coverage without brittle tests

**Findings**

- **Test via public APIs and assert on state.** Interaction-heavy tests "required constant effort to maintain while rarely finding bugs" ([ch. 13](https://abseil.io/resources/swe-book/html/ch13.html)).
- **Implementation-detail tests give false negatives on refactor and false positives on real bugs.** "The more your tests resemble the way your software is used, the more confidence they can give you" ([Testing implementation details](https://kentcdodds.com/blog/testing-implementation-details)).
- **Coverage shows unrun code, not untested use cases.** A file can hit 100% while a falsy-input case goes untested ([How to know what to test](https://kentcdodds.com/blog/how-to-know-what-to-test)).

**This repo**

- **Reach an uncovered branch through the screen or route that owns it.** Mock the seam (`fakeApi`, `setOnline`), not the hook between them.
- **Delete branches the types make unreachable,** as `AGENTS.md` already says, instead of forcing them with casts.
- **Don't export a private function just to test it.** If a branch is unreachable from the public entry point, it is dead code.
- **Avoid snapshot tests for coverage.** Expo recommends end-to-end tests over snapshot unit tests for UI ([Expo unit testing](https://docs.expo.dev/develop/unit-testing/)).
- **Read each gap from `bun run coverage:gaps`** and ask which user-visible behaviour exercises it. Write that test.
