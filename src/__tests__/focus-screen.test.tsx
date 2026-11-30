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

beforeEach(() => jest.setSystemTime(new Date("2026-11-12T10:00:00-05:00")));

it("opens the Focus page on today's stats", async () => {
  fakeApi({
    "/api/pomodoro/stats?day=2026-11-12": reply({ days: [], weeks: [], sections: [], tamper: [] }),
  });

  await renderRouter(APP_DIR, { initialUrl: "/focus" });

  expect(await screen.findByText("No Sections yet.")).toBeOnTheScreen();
});
