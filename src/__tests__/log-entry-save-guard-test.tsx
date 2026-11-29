import { renderRouter, screen } from "expo-router/testing-library";
import { userEvent } from "@testing-library/react-native";
import type * as React from "react";
import type * as ReactNative from "react-native";

import { createQueryClient } from "@/lib/data/query-client";

import { APP_DIR, setupRouteTest } from "@test/route-test";
import type * as RouteMocks from "@test/route-mocks";
import { fakeApi } from "@test/fake-api";
import { habit } from "@test/fixtures";

jest.mock("@/lib/data/data-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockDataProvider(),
);

jest.mock("@/lib/auth/auth-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockAuthProvider(),
);

// The real footer disables Save while the form isn't ready, so only a stand-in can press it then.
jest.mock("@/components/log-save-footer", () => ({
  LogSaveFooter: ({ onSave }: { onSave: () => void }) =>
    jest
      .requireActual<typeof React>("react")
      .createElement(jest.requireActual<typeof ReactNative>("react-native").Pressable, {
        role: "button",
        "aria-label": "Press Save",
        onPress: onSave,
      }),
}));

setupRouteTest({ client: createQueryClient });

it("sends nothing when Save is pressed before the form is ready", async () => {
  const { writes } = fakeApi({
    "/api/habits": () => ({
      habits: [habit()],
      goals: [],
      counts: {},
      durations: {},
    }),
  });

  await renderRouter(APP_DIR, { initialUrl: "/log-entry" });
  await userEvent.press(await screen.findByRole("button", { name: "Press Save" }));

  expect(writes).toEqual([]);
});
