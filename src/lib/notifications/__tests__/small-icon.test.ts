import { existsSync } from "node:fs";
import path from "node:path";

import { NOTIFICATION_SMALL_ICON } from "@/lib/notifications/small-icon";

const DRAWABLES = path.join(
  __dirname,
  "../../../../modules/journal-android/android/src/main/res/drawable",
);

test("the notification small icon names a drawable the native module ships", () => {
  expect(existsSync(path.join(DRAWABLES, `${NOTIFICATION_SMALL_ICON}.xml`))).toBe(true);
});
