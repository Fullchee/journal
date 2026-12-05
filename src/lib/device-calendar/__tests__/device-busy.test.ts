import {
  Availability,
  EventStatus,
  getCalendars,
  listEvents,
  type ExpoCalendar,
  type ExpoCalendarEvent,
} from "expo-calendar";
import { PermissionsAndroid } from "react-native";

import { readPhoneBusy } from "@/lib/device-calendar/device-busy.android";

jest.mock("expo-calendar", () => ({
  ...jest.requireActual<object>("expo-calendar"),
  getCalendars: jest.fn(),
  listEvents: jest.fn(),
}));

// SAFETY: the read hands calendars straight to listEvents and never reads their fields.
const WORK = { id: "work" } as ExpoCalendar;

// SAFETY: deviceBusy reads only these fields of an event.
const phoneEvent = (allDay: boolean) =>
  ({
    startDate: "2026-12-07T14:00:00.000Z",
    endDate: "2026-12-07T15:00:00.000Z",
    allDay,
    status: EventStatus.CONFIRMED,
    availability: Availability.BUSY,
  }) as ExpoCalendarEvent;

const answer = (result: "granted" | "denied") =>
  jest.spyOn(PermissionsAndroid, "request").mockResolvedValue(result);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getCalendars).mockResolvedValue([WORK]);
  jest.mocked(listEvents).mockResolvedValue([phoneEvent(false), phoneEvent(true)]);
});

it("reads the Toronto Day's busy events from every calendar on the phone", async () => {
  answer("granted");

  await expect(readPhoneBusy("2026-12-07")).resolves.toEqual([
    { start: "2026-12-07T14:00:00.000Z", end: "2026-12-07T15:00:00.000Z" },
  ]);
  expect(PermissionsAndroid.request).toHaveBeenCalledWith("android.permission.READ_CALENDAR");
  expect(listEvents).toHaveBeenCalledWith(
    [WORK],
    new Date("2026-12-07T05:00:00.000Z"),
    new Date("2026-12-08T05:00:00.000Z"),
  );
});

it("reads nothing when the owner denies calendar access", async () => {
  answer("denied");

  await expect(readPhoneBusy("2026-12-07")).resolves.toEqual([]);
  expect(getCalendars).not.toHaveBeenCalled();
});

it("reads nothing when the phone's calendar read fails", async () => {
  answer("granted");
  jest.mocked(listEvents).mockRejectedValue(new Error("SecurityException"));

  await expect(readPhoneBusy("2026-12-07")).resolves.toEqual([]);
});
