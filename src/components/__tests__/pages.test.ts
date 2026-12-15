import { existsSync } from "node:fs";
import path from "node:path";

import { PAGES } from "@/components/pages";

const TABS_DIR = path.join(__dirname, "../../app/(tabs)");

describe("PAGES", () => {
  it("names a route file in the tabs group for every tab", () => {
    const tabs = PAGES.flatMap(({ tab }) => (tab === undefined ? [] : [tab]));

    expect(tabs).toEqual(["index", "today", "plan", "evening-review"]);

    for (const tab of tabs) {
      expect(existsSync(path.join(TABS_DIR, `${tab}.tsx`))).toBe(true);
    }
  });

  it("lists each page once", () => {
    expect(new Set(PAGES.map(({ href }) => href)).size).toBe(PAGES.length);
  });
});
