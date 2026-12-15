import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { AppState, type AppStateStatus } from "react-native";
import notifee, {
  RepeatFrequency,
  TriggerType,
  type TriggerNotification,
} from "react-native-notify-kit";

import type { PhonesBody } from "@/core";

import type * as SilencedAlarms from "@/lib/alarms/silenced-alarms.android";
import { createQueryClient } from "@/lib/data/query-client";
import { phonesQuery } from "@/lib/data/phones";
import * as offAndroid from "@/lib/phones/phone-sync";
import { definePhoneSyncTask, usePhoneSync } from "@/lib/phones/phone-sync.android";
import { fakeApi } from "@test/fake-api";
import { queryWrapper } from "@test/query";

jest.mock("expo-background-task", () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock("expo-task-manager", () => ({ defineTask: jest.fn() }));

jest.mock("@/lib/alarms/silenced-alarms", () =>
  jest.requireActual<typeof SilencedAlarms>("@/lib/alarms/silenced-alarms.android"),
);

jest.mock("expo-sqlite/kv-store", () => {
  const items = new Map<string, string>();

  return {
    __esModule: true,
    default: {
      getItemSync: (key: string) => items.get(key) ?? null,
      setItemSync: (key: string, value: string) => items.set(key, value),
    },
  };
});

// A Friday at noon, local time; tonight's rings are still ahead.
const NOW = new Date(2026, 10, 6, 12, 0);
const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).getTime();

const PHONES: PhonesBody = {
  phones: [
    { device: "example-phone", name: "Example Phone" },
    { device: "work-phone", name: "Work phone" },
  ],
  settings: [
    { habitId: "read", device: "example-phone", time: null },
    { habitId: "walk", device: "work-phone", time: null },
  ],
};

interface Serve {
  silenced?: string[];
  fail?: boolean;
}

const serve = ({ silenced = [], fail = false }: Serve = {}) =>
  fakeApi({
    "POST /api/phones": () => {
      if (fail) throw new Error("offline");

      return { device: "example-phone" };
    },
    "/api/phones": () => PHONES,
    "/api/silenced-alarms": () => ({ day: "2026-11-06", habits: silenced }),
  });

const ring = (id: string, habit: string, timestamp: number): TriggerNotification => ({
  notification: { id, data: { habit } },
  trigger: { type: TriggerType.TIMESTAMP, timestamp, repeatFrequency: RepeatFrequency.DAILY },
});

const mockGetTriggers = jest.spyOn(notifee, "getTriggerNotifications");
const mockCancel = jest.spyOn(notifee, "cancelTriggerNotification");
const mockCreate = jest.spyOn(notifee, "createTriggerNotification");

beforeEach(() => {
  jest.clearAllMocks();
  jest.setSystemTime(NOW);
});

const runTask = () => {
  definePhoneSyncTask();
  const [[, task] = []] = jest.mocked(TaskManager.defineTask).mock.calls;

  return task?.({ data: null, error: null, executionInfo: { eventId: "", taskName: "" } });
};

describe("the Phone sync job", () => {
  it("stops a Habit turned off here and skips tonight's ring of one the other Phone silenced", async () => {
    const { writes } = serve({ silenced: ["nap"] });

    mockGetTriggers.mockResolvedValue([
      ring("1", "read", at(6, 21)),
      ring("2", "nap", at(6, 14)),
      ring("3", "walk", at(6, 18)),
      { ...ring("4", "x", 0), notification: { id: "4", data: {} } },
    ]);

    expect(await runTask()).toBe(BackgroundTask.BackgroundTaskResult.Success);
    expect(writes).toContainEqual({
      path: "/api/phones",
      method: "POST",
      body: { device: "example-phone", name: "Example Phone" },
    });
    expect(mockCancel.mock.calls).toEqual([["1"]]);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0]?.[1]).toMatchObject({ timestamp: at(7, 14) });
  });

  it("reports a failed sync so WorkManager retries", async () => {
    serve({ fail: true });

    expect(await runTask()).toBe(BackgroundTask.BackgroundTaskResult.Failed);
  });
});

const listeners: ((state: AppStateStatus) => void)[] = [];

const renderSync = async () => {
  const client = createQueryClient();

  await renderHook(usePhoneSync, { wrapper: queryWrapper({ client }) });

  return client;
};

describe("usePhoneSync", () => {
  beforeEach(() => {
    listeners.length = 0;
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener);

      return { remove: jest.fn() };
    });
  });

  it("syncs on open and on each return, and schedules the job", async () => {
    const { writes } = serve();
    const client = await renderSync();

    await waitFor(() => expect(client.getQueryData(phonesQuery.queryKey)).toEqual(PHONES));
    expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledWith("phone-sync", {
      minimumInterval: 15,
    });

    await act(() => {
      for (const listener of listeners) listener("background");

      for (const listener of listeners) listener("active");
    });

    await waitFor(() => expect(writes).toHaveLength(2));
  });

  it("keeps the cached Phone settings offline", async () => {
    serve({ fail: true });
    const client = await renderSync();

    await act(() => Promise.resolve());

    expect(client.getQueryData(phonesQuery.queryKey)).toBeUndefined();
  });

  it("does nothing off Android", () => {
    offAndroid.definePhoneSyncTask();
    offAndroid.usePhoneSync();

    expect(TaskManager.defineTask).not.toHaveBeenCalled();
  });
});
