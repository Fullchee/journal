import { act, renderRouter, screen } from "expo-router/testing-library";
import { Platform } from "react-native";

import { setAuthStatus } from "@test/route-mocks";
import { APP_DIR, setupRouteTest } from "@test/route-test";
import type * as RouteMocks from "@test/route-mocks";

jest.mock("@/lib/data/data-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockDataProvider(),
);

jest.mock("@/lib/auth/auth-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockAuthProvider(),
);

// Screens stay loading: no request ever answers.
jest.mock("@/lib/api/api-fetch", () => ({
  apiFetch: () => Promise.withResolvers<never>().promise,
}));

// One signed-in job stands in for all of them, which mount together; the APK check runs signed out too.
const mockJob = { runs: 0, apkChecks: 0 };

jest.mock("@/lib/widgets/use-habit-widgets", () => ({
  useHabitWidgets: () => {
    mockJob.runs += 1;
  },
}));

jest.mock("@/lib/apk-update/use-apk-update-toast", () => ({
  useApkUpdateToast: () => {
    mockJob.apkChecks += 1;
  },
}));

setupRouteTest();

const IDLE_HANDLE = 7;

// Each test answers the idle callback the app asks for, in place of the setup's next-tick one.
interface PendingIdle {
  callback: IdleRequestCallback | null;
}

const idle: PendingIdle = { callback: null };

const requestIdleCallback = jest.fn((callback: IdleRequestCallback) => {
  idle.callback = callback;

  return IDLE_HANDLE;
});

const cancelIdleCallback = jest.fn();

// Each test file gets its own global object, so these stay in this file.
Object.assign(globalThis, { requestIdleCallback, cancelIdleCallback });

beforeEach(() => {
  mockJob.runs = 0;
  mockJob.apkChecks = 0;
  idle.callback = null;
  jest.clearAllMocks();
});

afterEach(() => jest.restoreAllMocks());

it("starts the signed-in jobs on Android only once the first screen is up and the JS thread idles", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  await renderRouter(APP_DIR);

  expect(screen).toHavePathname("/");
  expect(mockJob).toEqual({ runs: 0, apkChecks: 0 });
  expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 2000 });

  await act(() => idle.callback?.({ didTimeout: false, timeRemaining: () => 0 }));

  expect(mockJob.runs).toBeGreaterThan(0);
  expect(mockJob.apkChecks).toBeGreaterThan(0);
});

it("checks for a newer APK signed out too, but runs no signed-in job", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  setAuthStatus("signed-out");
  await renderRouter(APP_DIR);

  await act(() => idle.callback?.({ didTimeout: false, timeRemaining: () => 0 }));

  expect(mockJob.apkChecks).toBeGreaterThan(0);
  expect(mockJob.runs).toBe(0);
});

it("drops the idle wait when the owner leaves first", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const { unmount } = await renderRouter(APP_DIR);

  await unmount();

  expect(cancelIdleCallback).toHaveBeenCalledWith(IDLE_HANDLE);
  expect(mockJob.runs).toBe(0);
});

it("starts the jobs at once off Android, where they are stubs", async () => {
  await renderRouter(APP_DIR);

  expect(mockJob.runs).toBeGreaterThan(0);
  expect(requestIdleCallback).not.toHaveBeenCalled();
});
