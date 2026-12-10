import { userEvent } from "@testing-library/react-native";
import { renderRouter, screen } from "expo-router/testing-library";

import { APP_DIR, setupRouteTest } from "@test/route-test";
import type * as RouteMocks from "@test/route-mocks";
import { fakeApi, reply } from "@test/fake-api";

jest.mock("@/lib/data/data-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockDataProvider(),
);

jest.mock("@/lib/auth/auth-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockAuthProvider(),
);

setupRouteTest();

const EMPTY_DAY = (day: string) => reply({ day, sections: [], events: [] });

beforeEach(() => {
  jest.setSystemTime(new Date("2026-12-10T14:43:00-05:00"));
  fakeApi({
    "/api/pomodoro/now": reply({ now: { state: "idle" } }),
    "/api/pomodoro/stats?day=2026-12-10": reply({ days: [], weeks: [], sections: [], tamper: [] }),
    "/api/pomodoro/day?day=2026-12-10": EMPTY_DAY("2026-12-10"),
    "/api/pomodoro/day?day=2026-12-09": reply({
      day: "2026-12-09",
      sections: [
        {
          clientId: "s1",
          device: "mac",
          task: "Ship the Day timeline",
          label: "Write the tests",
          plannedMinutes: 40,
          startedAt: "2026-12-09T13:14:00-05:00",
          endedAt: "2026-12-09T13:54:00-05:00",
          outcome: "done",
        },
      ],
      events: [],
    }),
  });
});

it("opens from the Focus page on today", async () => {
  await renderRouter(APP_DIR, { initialUrl: "/focus" });

  await userEvent.press(await screen.findByText("Day timeline"));

  expect(screen).toHavePathname("/focus/day");
  expect(await screen.findByText("No Sections on this Day.")).toBeOnTheScreen();
  expect(screen.getByText("Today")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Next day" })).toBeDisabled();
});

it("steps back a Day and forward again", async () => {
  await renderRouter(APP_DIR, { initialUrl: "/focus/day" });

  await userEvent.press(await screen.findByRole("button", { name: "Previous day" }));

  expect(await screen.findByText("Write the tests")).toBeOnTheScreen();
  expect(screen.getByText("Wed, Dec 9")).toBeOnTheScreen();
  expect(screen.queryByLabelText("Now, 2:43 PM")).not.toBeOnTheScreen();

  await userEvent.press(screen.getByRole("button", { name: "Next day" }));

  expect(await screen.findByText("Today")).toBeOnTheScreen();
});

it("opens the Day in ?day= and falls back to today for a Day still to come", async () => {
  await renderRouter(APP_DIR, { initialUrl: "/focus/day?day=2026-12-09" });

  expect(await screen.findByText("Write the tests")).toBeOnTheScreen();

  await renderRouter(APP_DIR, { initialUrl: "/focus/day?day=2026-12-11" });

  expect(await screen.findByText("Today")).toBeOnTheScreen();
});
