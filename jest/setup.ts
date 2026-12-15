import "react-native-gesture-handler/jestSetup";

import { timeoutManager } from "@tanstack/react-query";
import { existsSync, readdirSync } from "node:fs";
import type * as ExpoCrypto from "expo-crypto";
import type * as Uniwind from "uniwind";

jest.mock("react-native-reanimated", () =>
  jest.requireActual<object>("react-native-reanimated/mock"),
);

jest.mock("react-native-notify-kit", () =>
  jest.requireActual<object>("react-native-notify-kit/jest-mock"),
);

// Loading the real SDK starts a cleanup interval that keeps Jest from exiting; tests never send events anyway.
jest.mock("@sentry/react-native", () => ({
  init: jest.fn(),
  getClient: jest.fn(),
  wrap: <T>(component: T) => component,
  wrapExpoRouterErrorBoundary: <T>(boundary: T) => boundary,
  expoRouterIntegration: jest.fn(() => ({ name: "ExpoRouter" })),
  consoleLoggingIntegration: jest.fn(() => ({ name: "ConsoleLogs" })),
  mobileReplayIntegration: jest.fn(() => ({ name: "MobileReplay" })),
  browserReplayIntegration: jest.fn(() => ({ name: "Replay" })),
  feedbackIntegration: jest.fn(() => ({ name: "Feedback" })),
}));

jest.mock("../modules/journal-android", () => ({
  __esModule: true,
  default: {
    setAlarms: jest.fn(),
    setHabits: jest.fn(),
    clearTileSession: jest.fn(),
    alarmSound: jest.fn(() => ({ title: "Default alarm" })),
    pickAlarmSound: jest.fn(() => Promise.resolve(null)),
    createAlarmChannel: jest.fn(() => "alarms-sound"),
    alarmSong: jest.fn(() => null),
    alarmSongEtag: jest.fn(() => null),
    saveAlarmSong: jest.fn(() => Promise.resolve(true)),
    createAlarmSongChannel: jest.fn(() => null),
    canUseFullScreenIntent: jest.fn(() => true),
    openFullScreenIntentSettings: jest.fn(),
    showAlarmScreen: jest.fn(),
    hasUsageAccess: jest.fn(() => false),
    openUsageAccessSettings: jest.fn(),
    screenEvents: jest.fn(() => []),
    deviceName: jest.fn(() => "Example Phone"),
    setBlockerAuth: jest.fn(),
  },
}));

// Tests answer it through fakeApi (jest/fake-api.ts); api-fetch.test.ts unmocks it to test the real one.
jest.mock("@/lib/api/api-fetch", () => ({ apiFetch: jest.fn() }));

// Uniwind's stylesheet isn't compiled in Jest, so tokens are absent and components fall back to their defaults.
jest.mock("uniwind", () => ({
  ...jest.requireActual<typeof Uniwind>("uniwind"),
  useCSSVariable: (names: string | string[]) =>
    Array.isArray(names) ? Array.from({ length: names.length }) : undefined,
}));

// jest-expo's expo-crypto returns no id, so a queued Check-in would match the fetched rows and hide.
// expo-auth-session still needs the rest of the module for its PKCE challenge.
jest.mock("expo-crypto", () => ({
  ...jest.requireActual<typeof ExpoCrypto>("expo-crypto"),
  randomUUID: () => "0b7e4a52-6c1d-4e8f-9a3b-5d2c7f1e8a90",
}));

// Its views are native components with no view manager under Jest; the shipped mock renders the Markdown as plain text.
// expo-audio's native player class is missing under Jest; a stub player records each play.
jest.mock("expo-audio", () => {
  const player = { play: jest.fn(), seekTo: jest.fn() };

  return { setAudioModeAsync: jest.fn(), useAudioPlayer: () => player };
});

jest.mock("react-native-enriched-markdown", () =>
  jest.requireActual<object>("react-native-enriched-markdown/jest"),
);

// d3 ships only .mjs entry points, which jest-expo's transform skips; its UMD builds load as CommonJS.
const mockD3s = new Set(
  (require.resolve.paths("d3") ?? [])
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => readdirSync(dir))
    .filter((name) => name.startsWith("d3-") && require.resolve(name).endsWith(".mjs")),
);

for (const mockD3 of mockD3s) {
  jest.doMock(mockD3, () =>
    jest.requireActual<object>(require.resolve(mockD3).replace(/\.mjs$/, ".min.js")),
  );
}

// TanStack's gc and retry timers outlive a test, and MutationCache.clear() leaves each mutation's 5-minute gc timer
// running; unref'd, they no longer keep Jest from exiting. Jest's fake timers return Node timer objects too.
timeoutManager.setTimeoutProvider({
  setTimeout: (callback, delay) => setTimeout(callback, delay).unref(),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (callback, delay) => setInterval(callback, delay).unref(),
  clearInterval: (id) => clearInterval(id),
});

// React Native defines requestIdleCallback on the phone, but Jest's environment lacks it; idle at once on the next tick.
Object.assign(globalThis, {
  requestIdleCallback: (callback: IdleRequestCallback) =>
    setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 0 }), 0),
  cancelIdleCallback: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
});
