import { Alert, Platform } from "react-native";

import { describeVersion, showVersion } from "@/lib/version-info";

// Noon UTC lands on Nov 19 in every time zone from UTC-11 to UTC+11.
const COMMIT_DATE = "2026-11-19T12:00:00Z";
const ANY_DATE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}, .+$/;

afterEach(() => {
  jest.restoreAllMocks();
  Platform.OS = "ios";
});

describe("describeVersion", () => {
  it("shows the commit date", () => {
    expect(describeVersion(COMMIT_DATE)).toMatch(/^Nov 19, 2026, .+$/);
  });

  it("reads the commit date the build inlined by default", () => {
    expect(describeVersion()).toMatch(ANY_DATE);
  });
});

describe("showVersion", () => {
  it("shows a native alert", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(jest.fn());

    showVersion();

    expect(alert).toHaveBeenCalledWith("Version", expect.stringMatching(ANY_DATE));
  });

  it("shows the browser's own dialog on web", () => {
    Platform.OS = "web";
    const browserAlert = jest.fn();
    Object.assign(globalThis, { alert: browserAlert });

    showVersion();

    expect(browserAlert).toHaveBeenCalledWith(expect.stringMatching(/^Version\n\n[A-Z]/));
  });
});
