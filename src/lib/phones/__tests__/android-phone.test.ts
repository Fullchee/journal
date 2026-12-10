import storage from "expo-sqlite/kv-store";

import { deviceSlug, thisPhone } from "@/lib/phones/android-phone";
import { thisPhoneDevice as offAndroid } from "@/lib/phones/this-phone-device";
import { thisPhoneDevice as onAndroid } from "@/lib/phones/this-phone-device.android";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../../modules/journal-android";

const mockItems = new Map<string, string>();

jest.mock("expo-sqlite/kv-store", () => ({
  __esModule: true,
  default: {
    getItemSync: (key: string) => mockItems.get(key) ?? null,
    setItemSync: (key: string, value: string) => mockItems.set(key, value),
  },
}));

beforeEach(() => mockItems.clear());

describe("deviceSlug", () => {
  it.each([
    ["Alex's Pixel 8", "alex-s-pixel-8"],
    ["  Pixel  ", "pixel"],
    ["!!!", "phone"],
  ])("turns %s into %s", (name, slug) => {
    expect(deviceSlug(name)).toBe(slug);
  });
});

describe("thisPhone", () => {
  it("keeps the id it picked first when the phone is renamed, but shows the new name", () => {
    expect(thisPhone()).toEqual({ device: "example-phone", name: "Example Phone" });

    jest.mocked(JournalAndroid).deviceName.mockReturnValueOnce("Renamed");

    expect(thisPhone()).toEqual({ device: "example-phone", name: "Renamed" });
    expect(storage.getItemSync("screen-time:device")).toBe("example-phone");
  });

  it("is This phone on Android only", () => {
    expect([onAndroid(), offAndroid()]).toEqual(["example-phone", null]);
  });
});
