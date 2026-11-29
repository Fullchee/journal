import { Alert, Platform } from "react-native";

import { describeVersion, showVersion, type RunningApp } from "@/lib/version-info";

// Noon UTC lands on Nov 19 in every time zone from UTC-11 to UTC+11.
const PUBLISHED = new Date("2026-11-19T12:00:00Z");
const UPDATE_ID = "0f3c2a1b-5d6e-4f70-8a9b-0c1d2e3f4a5b";

const BUILT_IN: RunningApp = {
  version: "1.0.0",
  build: "12",
  update: { isEmbeddedLaunch: true, updateId: UPDATE_ID, createdAt: PUBLISHED },
};

afterEach(() => {
  jest.restoreAllMocks();
  Platform.OS = "ios";
});

describe("describeVersion", () => {
  it("shows the app version and Built-in for the bundle shipped inside the APK", () => {
    expect(describeVersion(BUILT_IN)).toBe("App: 1.0.0 (12)\nJS: Built-in");
  });

  it("shows a downloaded update's publish time and short ID", () => {
    expect(
      describeVersion({
        ...BUILT_IN,
        update: { isEmbeddedLaunch: false, updateId: UPDATE_ID, createdAt: PUBLISHED },
      }),
    ).toMatch(/^App: 1\.0\.0 \(12\)\nJS: Nov 19, 2026, .+ · 0f3c2a1$/);
  });

  it("shows the version alone without a build number", () => {
    expect(describeVersion({ ...BUILT_IN, build: null })).toBe("App: 1.0.0\nJS: Built-in");
  });

  it("leaves the app line out without an app version, as on the web", () => {
    expect(describeVersion({ ...BUILT_IN, version: null })).toBe("JS: Built-in");
  });

  it("reads as Development with expo-updates off", () => {
    expect(
      describeVersion({
        ...BUILT_IN,
        update: { isEmbeddedLaunch: false, updateId: null, createdAt: null },
      }),
    ).toBe("App: 1.0.0 (12)\nJS: Development");
  });

  it("reads as Development for an update with no publish time", () => {
    expect(
      describeVersion({
        ...BUILT_IN,
        update: { isEmbeddedLaunch: false, updateId: UPDATE_ID, createdAt: null },
      }),
    ).toBe("App: 1.0.0 (12)\nJS: Development");
  });

  it("reads the running app by default, which has expo-updates off under Jest", () => {
    expect(describeVersion()).toMatch(/JS: Development$/);
  });
});

describe("showVersion", () => {
  it("shows a native alert", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(jest.fn());

    showVersion();

    expect(alert).toHaveBeenCalledWith("Version", expect.stringMatching(/JS: Development$/));
  });

  it("shows the browser's own dialog on web", () => {
    Platform.OS = "web";
    const browserAlert = jest.fn();
    Object.assign(globalThis, { alert: browserAlert });

    showVersion();

    expect(browserAlert).toHaveBeenCalledWith(
      expect.stringMatching(/^Version\n\n.*JS: Development$/s),
    );
  });
});
