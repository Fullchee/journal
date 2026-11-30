import { renderRouter, screen } from "expo-router/testing-library";
import { userEvent } from "@testing-library/react-native";

import { setAuthStatus, setOnline, signIn, signOut } from "@test/route-mocks";
import { APP_DIR, setupRouteTest } from "@test/route-test";
import type * as RouteMocks from "@test/route-mocks";

jest.mock("@/lib/data/data-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockDataProvider(),
);

jest.mock("@/lib/auth/auth-provider", () =>
  jest.requireActual<typeof RouteMocks>("@test/route-mocks").mockAuthProvider(),
);

setupRouteTest();

beforeEach(() => {
  setAuthStatus("signed-out");
  jest.clearAllMocks();
});

it("sends a signed-out user from a deep link to sign in", async () => {
  await renderRouter(APP_DIR, { initialUrl: "/habits" });

  expect(screen).toHavePathname("/sign-in");
  await userEvent.press(screen.getByRole("button", { name: "Sign in" }));
  expect(signIn).toHaveBeenCalled();
});

it("tells anyone but the owner the app is the owner's", async () => {
  setAuthStatus("not-owner");
  await renderRouter(APP_DIR);

  expect(screen.getByText("This app is for the owner")).toBeOnTheScreen();
  await userEvent.press(screen.getByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalled();
});

it("disables sign in offline", async () => {
  setOnline(false);
  await renderRouter(APP_DIR);

  expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
  expect(screen.getByText("Offline. Signing in needs a connection.")).toBeOnTheScreen();
});

it("shows nothing while the stored session loads", async () => {
  setAuthStatus("loading");
  await renderRouter(APP_DIR);

  expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
});

it("keeps a signed-in owner out of the sign-in screen", async () => {
  setAuthStatus("signed-in");
  await renderRouter(APP_DIR, { initialUrl: "/sign-in" });

  expect(screen).not.toHavePathname("/sign-in");
});
