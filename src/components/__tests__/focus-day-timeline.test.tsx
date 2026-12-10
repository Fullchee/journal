import { onlineManager } from "@tanstack/react-query";
import { act, screen } from "@testing-library/react-native";

import type { PomodoroDayBody } from "@/core";

import { FocusDayTimeline } from "@/components/focus-day-timeline";
import { ApiError } from "@/lib/api/errors";

import { fakeApi, pendingApi, reply, type ResponseBody } from "@test/fake-api";
import { noRetryClient, renderWithQuery } from "@test/query";

const TODAY = "2026-12-10";

const section = (
  clientId: string,
  startedAt: string,
  endedAt: string,
  over: Partial<PomodoroDayBody["sections"][number]> = {},
) => ({
  clientId,
  device: "mac",
  task: "Ship the Day timeline",
  label: "Write the tests",
  plannedMinutes: 40,
  startedAt,
  endedAt,
  outcome: "done" as const,
  ...over,
});

const event = (clientId: string, at: string, type: string, detail = "") => ({
  clientId,
  device: "mac",
  at,
  type,
  detail,
});

const DAY: PomodoroDayBody = {
  day: TODAY,
  sections: [
    section("s1", "2026-12-10T13:14:00-05:00", "2026-12-10T13:54:00-05:00"),
    section("s2", "2026-12-10T10:00:00-05:00", "2026-12-10T10:25:00-05:00", {
      label: "Read the spec",
      task: "Skim the API",
      outcome: "missed",
    }),
    section("s3", "2026-12-10T11:00:00-05:00", "2026-12-10T11:25:00-05:00", {
      label: "Inbox",
      task: "",
    }),
  ],
  events: [
    event("e1", "2026-12-10T13:14:00-05:00", "intention", "Write the tests"),
    event("e2", "2026-12-10T13:54:00-05:00", "break", "10 min"),
    event("e3", "2026-12-10T14:10:00-05:00", "tamper-app-killed"),
    event("e4", "2026-12-10T14:20:00-05:00", "standup-note", "Shipped the Day timeline"),
  ],
};

const RUNNING = {
  state: "section",
  label: "Review the PR",
  startedAt: "2026-12-10T14:30:00-05:00",
  endsAt: "2026-12-10T15:10:00-05:00",
};

const IDLE = { state: "idle" };

function serve(day: PomodoroDayBody | Error, now: ResponseBody = IDLE) {
  fakeApi({
    [`/api/pomodoro/day?day=${TODAY}`]: reply(day),
    "/api/pomodoro/now": reply({ now }),
  });
}

beforeEach(() => jest.setSystemTime(new Date("2026-12-10T14:43:00-05:00")));

afterEach(() => onlineManager.setOnline(true));

it("draws done and missed Sections, the Break, markers and the Stand-up note", async () => {
  serve(DAY);

  await renderWithQuery(<FocusDayTimeline day={TODAY} />);

  expect(await screen.findByText("Shipped the Day timeline")).toBeOnTheScreen();
  expect(screen.getByLabelText("Write the tests, 1:14 PM, 40min, done")).toBeOnTheScreen();
  expect(screen.getByText("1:14 PM")).toBeOnTheScreen();
  expect(screen.getByText("Ship the Day timeline")).toBeOnTheScreen();
  expect(screen.getByText("40min")).toBeOnTheScreen();
  expect(screen.getByText("10:00 AM · Missed")).toBeOnTheScreen();
  expect(screen.getByText("Skim the API")).toBeOnTheScreen();
  expect(screen.getByLabelText("Inbox, 11:00 AM, 25min, done")).toBeOnTheScreen();
  expect(screen.getByLabelText("Break, 10min")).toBeOnTheScreen();
  expect(screen.getByLabelText("Intention, 1:14 PM: Write the tests")).toBeOnTheScreen();
  expect(screen.getByLabelText("Tamper app killed, 2:10 PM")).toBeOnTheScreen();
  expect(screen.getByText("01:00 PM")).toBeOnTheScreen();
  expect(screen.queryByText("No Sections on this Day.")).not.toBeOnTheScreen();
});

it("stripes the running Section and moves the now line each minute", async () => {
  serve({ day: TODAY, sections: [], events: [] }, RUNNING);

  await renderWithQuery(<FocusDayTimeline day={TODAY} />);

  expect(await screen.findByLabelText("Running: Review the PR, 2:30 PM, 40min")).toBeOnTheScreen();
  expect(screen.getByText("2:43 PM")).toBeOnTheScreen();

  await act(() => jest.advanceTimersByTime(60_000));

  expect(screen.getByLabelText("Now, 2:44 PM")).toBeOnTheScreen();
});

it("says when the Day holds nothing", async () => {
  serve({ day: TODAY, sections: [], events: [] });

  await renderWithQuery(<FocusDayTimeline day={TODAY} />);

  expect(await screen.findByText("No Sections on this Day.")).toBeOnTheScreen();
});

it("says it is reading while the Day loads", async () => {
  pendingApi();

  await renderWithQuery(<FocusDayTimeline day={TODAY} />);

  expect(screen.getByText("Reading the Day…")).toBeOnTheScreen();
});

it("asks for a connection when the Day fails or the phone is offline", async () => {
  serve(new ApiError(500, null));

  await renderWithQuery(<FocusDayTimeline day={TODAY} />, { client: noRetryClient() });

  expect(await screen.findByText("The Day timeline needs a connection.")).toBeOnTheScreen();
});

it("asks for a connection offline before anything loaded", async () => {
  pendingApi();
  await act(() => onlineManager.setOnline(false));

  await renderWithQuery(<FocusDayTimeline day={TODAY} />);

  expect(screen.getByText("The Day timeline needs a connection.")).toBeOnTheScreen();
});
