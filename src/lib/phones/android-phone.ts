import storage from "expo-sqlite/kv-store";

import { DEVICE_NAME, type Phone } from "@/core";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../modules/journal-android";

// Screen time picked the id first, so the Phone keeps the id its screen time rows already use.
const DEVICE_KEY = "screen-time:device";

/** "Alex's Pixel 8" becomes "alex-s-pixel-8"; a name with no letters or digits becomes "phone". */
export function deviceSlug(name: string) {
  const slug = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .slice(0, 40)
    .replaceAll(/^-|-$/gu, "");

  return DEVICE_NAME.test(slug) ? slug : "phone";
}

/** The Phone this app runs on. Its id is picked once, so renaming the phone keeps its Phone settings and rows. */
export function thisPhone(): Phone {
  const name = JournalAndroid.deviceName();
  const stored = storage.getItemSync(DEVICE_KEY);

  if (stored !== null) return { device: stored, name };
  const device = deviceSlug(name);

  storage.setItemSync(DEVICE_KEY, device);

  return { device, name };
}
