import { onlineManager } from "@tanstack/react-query";
import { act, screen } from "@testing-library/react-native";

import type { FocusStatsBody, FocusTally } from "@/core";

import { FocusStats } from "@/components/focus-stats";
import { ApiError } from "@/lib/api/errors";

import { fakeApi, pendingApi, reply } from "@test/fake-api";
import { noRetryClient, renderWithQuery } from "@test/query";

const TODAY = "2026-11-12";

const EMPTY: FocusTally = {
  focusMinutes: 0,
  sections: 0,
  onTime: 0,
  plannedMinutes: 0,
  breaksTaken: 0,
  breaksDelayed: 0,
  tamperEvents: 0,
};

const WEEK: FocusTally = {
  focusMinutes: 230,
  sections: 10,
  onTime: 8,
  plannedMinutes: 250,
  breaksTaken: 9,
  breaksDelayed: 2,
  tamperEvents: 1,
};

const STATS: FocusStatsBody = {
  days: [
    { day: TODAY, ...WEEK, focusMinutes: 45 },
    { day: "2026-11-11", ...EMPTY },
  ],
  weeks: [
    { from: "2026-11-09", ...WEEK },
    { from: "2026-11-02", ...EMPTY },
  ],
  sections: [
    {
      label: "Ship the spec",
      plannedMinutes: 25,
      actualMinutes: 25,
      outcome: "missed",
      startedAt: "2026-11-12T15:00:00.000Z",
    },
    {
      label: "Write the rules table",
      plannedMinutes: 25,
      actualMinutes: 20,
      outcome: "done",
      startedAt: "2026-11-12T14:00:00.000Z",
    },
  ],
  tamper: [{ at: "2026-11-12T17:00:00.000Z", type: "tamper-app-killed", detail: "during a Break" }],
};

const serve = (stats: FocusStatsBody | Error) =>
  fakeApi({ [`/api/pomodoro/stats?day=${TODAY}`]: reply(stats) });

afterEach(() => onlineManager.setOnline(true));

it("shows this week, each Day and week, the latest Sections and tamper events", async () => {
  serve(STATS);

  await renderWithQuery(<FocusStats today={TODAY} />);

  expect(await screen.findByText("3 h 50 m focused")).toBeOnTheScreen();
  expect(screen.getAllByText("8 of 10 on time (80%)").length).toBeGreaterThan(0);
  expect(screen.getByText("Planned 4 h 10 m, took 3 h 50 m")).toBeOnTheScreen();
  expect(screen.getByText("9 Breaks taken, 2 delayed by a call")).toBeOnTheScreen();
  expect(screen.getByText("1 tamper event")).toBeOnTheScreen();

  expect(screen.getByText("Today")).toBeOnTheScreen();
  expect(screen.getByText("45 m")).toBeOnTheScreen();
  expect(screen.getByText("Wed, Nov 11")).toBeOnTheScreen();
  expect(screen.getByText("Week of Nov 2")).toBeOnTheScreen();
  expect(screen.getByText("No Sections · No tamper events")).toBeOnTheScreen();

  expect(screen.getByText("Ran out of time")).toBeOnTheScreen();
  expect(screen.getByText("Done")).toBeOnTheScreen();
  expect(screen.getByText("Thu, Nov 12, 10:00 AM · planned 25 m, took 25 m")).toBeOnTheScreen();

  expect(screen.getByText("App killed")).toBeOnTheScreen();
  expect(screen.getByText("Thu, Nov 12, 12:00 PM")).toBeOnTheScreen();
  expect(screen.getByText("during a Break")).toBeOnTheScreen();
});

it("says when no Section or tamper event exists yet", async () => {
  serve({ ...STATS, weeks: [], sections: [], tamper: [] });

  await renderWithQuery(<FocusStats today={TODAY} />);

  expect(await screen.findByText("No Sections yet.")).toBeOnTheScreen();
  expect(screen.getByText("None in the last 8 weeks.")).toBeOnTheScreen();
  expect(screen.queryByText("This week")).toBeNull();
});

it("says it is reading while the stats load", async () => {
  pendingApi();

  await renderWithQuery(<FocusStats today={TODAY} />);

  expect(screen.getByText("Reading focus stats…")).toBeOnTheScreen();
});

it("asks for a connection when the stats fail or the phone is offline", async () => {
  serve(new ApiError(500, null));

  await renderWithQuery(<FocusStats today={TODAY} />, { client: noRetryClient() });

  expect(await screen.findByText("Focus stats need a connection.")).toBeOnTheScreen();
});

it("asks for a connection offline before anything loaded", async () => {
  pendingApi();
  await act(() => onlineManager.setOnline(false));

  await renderWithQuery(<FocusStats today={TODAY} />);

  expect(screen.getByText("Focus stats need a connection.")).toBeOnTheScreen();
});
