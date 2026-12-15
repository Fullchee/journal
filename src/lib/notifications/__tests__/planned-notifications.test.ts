import { waitFor } from "@testing-library/react-native";
import notifee, {
  AlarmType,
  AndroidImportance,
  AuthorizationStatus,
  TriggerType,
  type Notification,
} from "react-native-notify-kit";

import {
  exactAt,
  notificationPlanner,
  type PlannedTrigger,
} from "@/lib/notifications/planned-notifications.android";

const mockCreateChannels = jest.spyOn(notifee, "createChannels");
const mockCancelTriggers = jest.spyOn(notifee, "cancelTriggerNotifications");
const mockCreateTrigger = jest.spyOn(notifee, "createTriggerNotification");
const mockHeldIds = jest.spyOn(notifee, "getTriggerNotificationIds");
const mockGetNotificationSettings = jest.spyOn(notifee, "getNotificationSettings");
const mockRequestPermission = jest.spyOn(notifee, "requestPermission");

const CHANNEL = { id: "test", name: "Test", importance: AndroidImportance.DEFAULT };

const AT = "2026-11-14T12:30:00-05:00";

const planned = (id: number): PlannedTrigger => [{ id: String(id), title: "Hi" }, exactAt(AT)];

/** A planner that owns `ids` and schedules one trigger per id in its plan. */
const fixedPlanner = (ids: number[]) =>
  notificationPlanner<number[]>({
    ids,
    channels: [CHANNEL],
    triggers: (plan) => plan.map((id) => planned(id)),
  });

const createdIds = () => mockCreateTrigger.mock.calls.map(([n]: [Notification, unknown]) => n.id);

beforeEach(() => jest.clearAllMocks());

test("a replan creates the channels, replaces the planner's own ids and schedules its triggers", async () => {
  await fixedPlanner([101, 102])([101]);

  expect(mockCreateChannels).toHaveBeenCalledWith([CHANNEL]);
  expect(mockCancelTriggers).toHaveBeenCalledWith(["101", "102"]);
  expect(mockCreateTrigger).toHaveBeenCalledWith(
    { id: "101", title: "Hi" },
    {
      type: TriggerType.TIMESTAMP,
      timestamp: Date.parse(AT),
      alarmManager: { type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE },
    },
  );
});

test("a replan waits for the one before it", async () => {
  const replan = fixedPlanner([201, 202]);
  const held = Promise.withResolvers<undefined>();

  mockCreateChannels.mockReturnValueOnce(held.promise);
  const first = replan([201]);
  const second = replan([202]);

  await waitFor(() => expect(mockCreateChannels).toHaveBeenCalledTimes(1));
  expect(createdIds()).toEqual([]);

  held.resolve(undefined);
  await Promise.all([first, second]);

  expect(createdIds()).toEqual(["201", "202"]);
});

test("a failed replan doesn't stop the next one", async () => {
  const replan = fixedPlanner([301]);

  mockCreateChannels.mockRejectedValueOnce(new Error("no channel"));
  const failed = replan([301]);

  await expect(failed).rejects.toThrow("no channel");
  await replan([301]);

  expect(createdIds()).toEqual(["301"]);
});

test("the unclaimed planner cancels every held id but other planners' and the ones its plan keeps", async () => {
  fixedPlanner([401, 402]);
  const afterReplan = jest.fn();

  const replan = notificationPlanner<{ kept: string[] }>({
    unclaimedExcept: ({ kept }) => kept,
    channels: [CHANNEL],
    triggers: () => [planned(7)],
    afterReplan,
  });

  mockHeldIds.mockResolvedValueOnce(["7", "401", "402", "postponed-walk", "postponed-gone"]);

  await replan({ kept: ["postponed-walk"] });

  expect(mockCancelTriggers).toHaveBeenCalledWith(["7", "postponed-gone"]);
  expect(createdIds()).toEqual(["7"]);
  expect(afterReplan).toHaveBeenCalledWith({ kept: ["postponed-walk"] });
});

describe("notification permission", () => {
  const restoreAnswered = jest.fn<undefined, []>();

  beforeEach(async () => {
    const answered = await notifee.getNotificationSettings();

    mockGetNotificationSettings.mockResolvedValue({
      ...answered,
      authorizationStatus: AuthorizationStatus.NOT_DETERMINED,
    });
    restoreAnswered.mockImplementation(() => {
      mockGetNotificationSettings.mockResolvedValue(answered);
    });
  });

  afterEach(() => restoreAnswered());

  test("is asked before the first trigger", async () => {
    await fixedPlanner([501])([501]);

    const [asked] = mockRequestPermission.mock.invocationCallOrder;

    expect(asked).toBeLessThan(Math.min(...mockCreateTrigger.mock.invocationCallOrder));
  });

  test("waits while the plan is empty", async () => {
    await fixedPlanner([601])([]);

    expect(mockRequestPermission).not.toHaveBeenCalled();
  });

  test("is asked once: an answered Android isn't asked again", async () => {
    restoreAnswered();

    await fixedPlanner([701])([701]);

    expect(mockGetNotificationSettings).toHaveBeenCalled();
    expect(mockRequestPermission).not.toHaveBeenCalled();
  });
});
