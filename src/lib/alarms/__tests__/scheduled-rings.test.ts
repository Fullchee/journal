import notifee, {
  AlarmType,
  RepeatFrequency,
  TriggerType,
  type TriggerNotification,
} from "react-native-notify-kit";

import { CHANNEL, type AlarmTrigger, type PlannedNotification, type UpcomingRing } from "@/core";

import {
  decodeRing,
  postponeRing,
  rewriteRings,
  toNotifyKit,
  upcomingNotices,
} from "@/lib/alarms/scheduled-rings";

const CHANNELS = { sound: "alarms-sound", song: null };
const SIX_PM = new Date(2026, 10, 6, 18, 0).getTime();
const DAILY: AlarmTrigger = { timestamp: SIX_PM, repeat: "day" };

const planned = (notification: Partial<PlannedNotification["notification"]>) => ({
  notification: {
    id: 70,
    title: "Walk",
    body: "",
    channelId: CHANNEL.alarm,
    autoCancel: false,
    schedule: { allowWhileIdle: true },
    ...notification,
  },
  trigger: DAILY,
});

const upcomingRing: UpcomingRing = {
  ringId: 70,
  habitId: "walk",
  title: "Walk",
  body: "Rings at 6:00 PM",
  actions: [{ id: "done", title: "Done" }],
  trigger: DAILY,
  showNowForMs: 60_000,
};

const mockGetTriggers = jest.spyOn(notifee, "getTriggerNotifications");
const mockCancel = jest.spyOn(notifee, "cancelTriggerNotification");
const mockCreate = jest.spyOn(notifee, "createTriggerNotification");

beforeEach(() => jest.clearAllMocks());

describe("decodeRing reads back what the encoders write", () => {
  test("an `alarm` kind ring is ringing", () => {
    const [shown] = toNotifyKit(planned({ habitId: "walk" }), CHANNELS);

    expect(decodeRing(shown)).toEqual({ id: "70", habitId: "walk", isRinging: true });
  });

  test("a persistent reminder is a Habit notification that doesn't ring", () => {
    const [shown] = toNotifyKit(
      planned({ habitId: "walk", channelId: CHANNEL.persistent }),
      CHANNELS,
    );

    expect(decodeRing(shown)).toEqual({ id: "70", habitId: "walk", isRinging: false });
  });

  test("an upcoming-alarm notice names the ring it comes before", () => {
    const { dueNow, scheduled } = upcomingNotices([upcomingRing]);
    const expected = { id: "upcoming-70", habitId: "walk", ringId: "70", isRinging: false };

    expect(dueNow.map((notice) => decodeRing(notice))).toEqual([expected]);
    expect(scheduled.map(([notice]) => decodeRing(notice))).toEqual([expected]);
  });

  test("a Connection reminder is no Habit notification", () => {
    const [shown] = toNotifyKit(planned({ channelId: CHANNEL.persistent }), CHANNELS);

    expect(decodeRing(shown)).toBeNull();
    expect(decodeRing({ data: { habit: "walk" } })).toBeNull();
  });
});

test("a postponed ring is its Habit's one copy, 10 minutes from now, that decodes as the same Habit", async () => {
  jest.setSystemTime(SIX_PM);
  const [shown] = toNotifyKit(planned({ habitId: "walk" }), CHANNELS);

  await postponeRing(shown, "walk");

  const [copy, trigger] = mockCreate.mock.calls[0] ?? [];

  expect(copy && decodeRing(copy)).toEqual({
    id: "postponed-walk",
    habitId: "walk",
    isRinging: true,
  });
  expect(trigger).toEqual({
    type: TriggerType.TIMESTAMP,
    timestamp: SIX_PM + 10 * 60_000,
    alarmManager: { type: AlarmType.SET_ALARM_CLOCK },
  });
});

const held = (id: string, habit: string, repeat: AlarmTrigger["repeat"]): TriggerNotification => {
  const [notification, trigger] = toNotifyKit(
    { ...planned({ habitId: habit }), trigger: { timestamp: SIX_PM, repeat } },
    CHANNELS,
  );

  return { notification: { ...notification, id }, trigger };
};

describe("rewriteRings", () => {
  test("hands each held Habit ring and its trigger to `decide`, then keeps, cancels or moves it", async () => {
    const moved = held("2", "nap", "week");

    mockGetTriggers.mockResolvedValue([held("1", "read", "day"), moved, held("3", "walk", null)]);

    const decide = jest.fn(({ habitId }: { habitId: string }) => {
      if (habitId === "read") return "cancel" as const;

      return habitId === "nap" ? { timestamp: SIX_PM + 1, repeat: "week" as const } : "keep";
    });

    await rewriteRings(decide);

    expect(decide.mock.calls.map(([ring]) => ring)).toEqual([
      { id: "1", habitId: "read", isRinging: true, trigger: DAILY },
      { id: "2", habitId: "nap", isRinging: true, trigger: { timestamp: SIX_PM, repeat: "week" } },
      { id: "3", habitId: "walk", isRinging: true, trigger: { timestamp: SIX_PM, repeat: null } },
    ]);
    expect(mockCancel.mock.calls).toEqual([["1"]]);
    expect(mockCreate.mock.calls).toEqual([
      [
        moved.notification,
        {
          type: TriggerType.TIMESTAMP,
          timestamp: SIX_PM + 1,
          repeatFrequency: RepeatFrequency.WEEKLY,
          alarmManager: { type: AlarmType.SET_ALARM_CLOCK },
        },
      ],
    ]);
  });

  test("leaves notifications that aren't Habit rings on timestamp triggers alone", async () => {
    mockGetTriggers.mockResolvedValue([
      { ...held("1", "read", "day"), notification: { id: "1", data: {} } },
      { ...held("2", "nap", "day"), trigger: { type: TriggerType.INTERVAL, interval: 60 } },
    ]);
    const decide = jest.fn(() => "cancel" as const);

    await rewriteRings(decide);

    expect(decide).not.toHaveBeenCalled();
    expect(mockCancel).not.toHaveBeenCalled();
  });
});
