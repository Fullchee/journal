import storage from "expo-sqlite/kv-store";
import { SdkAvailabilityStatus, getSdkStatus, readRecords } from "react-native-health-connect";
import * as z from "zod/mini";

import {
  canRead,
  linkStore,
  oneReadAtATime,
  readAll,
  ready,
} from "@/lib/health/health-connect.android";

jest.mock("expo-sqlite/kv-store", () => {
  const items = new Map<string, string>();

  return {
    __esModule: true,
    default: {
      getItem: jest.fn((key: string) => Promise.resolve(items.get(key) ?? null)),
      setItem: jest.fn((key: string, value: string) => {
        items.set(key, value);

        return Promise.resolve();
      }),
      removeItem: jest.fn((key: string) => {
        items.delete(key);

        return Promise.resolve();
      }),
    },
  };
});

jest.mock("react-native-health-connect", () => ({
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_AVAILABLE: 3 },
  getSdkStatus: jest.fn(),
  initialize: jest.fn(() => Promise.resolve(true)),
  readRecords: jest.fn(),
}));

const ORIGIN = "com.example.tracker";

const TIME_RANGE = { operator: "after", startTime: "2026-11-01T05:00:00.000Z" } as const;

beforeEach(() => {
  jest.mocked(readRecords).mockReset();
});

describe("ready", () => {
  it("initializes Health Connect when it is installed and current", async () => {
    jest.mocked(getSdkStatus).mockResolvedValue(SdkAvailabilityStatus.SDK_AVAILABLE);

    expect(await ready()).toBe(true);
  });

  it("is false when Health Connect is missing or outdated", async () => {
    jest.mocked(getSdkStatus).mockResolvedValue(SdkAvailabilityStatus.SDK_UNAVAILABLE);

    expect(await ready()).toBe(false);
  });
});

describe("canRead", () => {
  it("needs read access to that record type", () => {
    const granted = [
      { accessType: "write", recordType: "Steps" },
      { accessType: "read", recordType: "SleepSession" },
    ];

    expect(canRead("Steps", granted)).toBe(false);
    expect(canRead("SleepSession", granted)).toBe(true);
  });
});

describe("readAll", () => {
  it("reads every page from one origin", async () => {
    const steps = (startTime: string) => ({
      recordType: "Steps",
      startTime,
      endTime: startTime,
      count: 9000,
      metadata: { dataOrigin: ORIGIN },
    });

    const morning = steps("2026-11-02T08:00:00-05:00");
    const evening = steps("2026-11-02T20:00:00-05:00");

    jest
      .mocked(readRecords)
      .mockResolvedValueOnce({ records: [morning], pageToken: "next" })
      .mockResolvedValueOnce({ records: [evening], pageToken: "" });

    expect(await readAll("Steps", { origin: ORIGIN, timeRange: TIME_RANGE })).toEqual([
      morning,
      evening,
    ]);
    expect(jest.mocked(readRecords).mock.calls).toEqual([
      ["Steps", { timeRangeFilter: TIME_RANGE, dataOriginFilter: [ORIGIN] }],
      ["Steps", { timeRangeFilter: TIME_RANGE, dataOriginFilter: [ORIGIN], pageToken: "next" }],
    ]);
  });
});

describe("linkStore", () => {
  const links = linkStore(z.object({ habit: z.string() }), (rule: string) => `test:${rule}`);

  beforeEach(() => links.remove("steps"));

  it("keeps a link under its key until it is removed", async () => {
    await links.set("steps", { habit: "walk" });

    expect(await links.get("steps")).toEqual({ habit: "walk" });
    expect(await storage.getItem("test:steps")).toBe('{"habit":"walk"}');
    expect(await links.get("sleep")).toBeNull();

    await links.remove("steps");

    expect(await links.get("steps")).toBeNull();
  });

  it.each([
    ["not_json", "{"],
    ["wrong_shape", '{"habit":3}'],
  ])("treats an unreadable stored link as none: %s", async (_id, text) => {
    await storage.setItem("test:steps", text);

    expect(await links.get("steps")).toBeNull();
  });
});

describe("oneReadAtATime", () => {
  it("shares the read in flight, then starts a fresh one once it settles", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const read = jest.fn((_habit: string) => promise);
    const readOnce = oneReadAtATime(read);

    const first = readOnce("walk");

    expect(readOnce("walk")).toBe(first);
    resolve(undefined);
    await first;
    await readOnce("rest");

    expect(read.mock.calls).toEqual([["walk"], ["rest"]]);
  });

  it("swallows a failed read, so the next one can start", async () => {
    const read = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(undefined);

    const readOnce = oneReadAtATime(read);

    await expect(readOnce()).resolves.toBeUndefined();
    await readOnce();

    expect(read).toHaveBeenCalledTimes(2);
  });
});
