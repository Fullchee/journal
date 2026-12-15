import { act, renderHook, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";
import notifee, { EventType, type Event, type EventDetail } from "react-native-notify-kit";
import * as z from "zod/mini";

import {
  useNotificationTaps,
  type NotificationTap,
} from "@/lib/notifications/use-notification-taps";

const mockNavigate = jest.fn();

jest.mock("expo-router", () => ({ useRouter: () => ({ navigate: mockNavigate }) }));

const mockInitial = jest.spyOn(notifee, "getInitialNotification");
const mockOnForegroundEvent = jest.spyOn(notifee, "onForegroundEvent");
const mockAddAppStateListener = jest.spyOn(AppState, "addEventListener");

const PageData = z.object({ page: z.string() });

const PageTap = z.object({ notification: z.object({ data: PageData }) });

// Taps on notifications whose `data.page` names a page.
function pressedTap(detail: EventDetail): NotificationTap | null {
  const page = PageTap.safeParse(detail).data?.notification.data.page;

  if (page === undefined) return null;

  return { href: { pathname: "/", params: { page } }, key: page };
}

const pageTap = (page: string) => ({
  pressAction: { id: "default" },
  notification: { id: "1", data: { page } },
});

const press = (page: string, type = EventType.PRESS): Event => ({ type, detail: pageTap(page) });

const mount = () => renderHook(() => useNotificationTaps(pressedTap));

function foregroundHandler() {
  const handler = mockOnForegroundEvent.mock.calls.at(-1)?.[0];

  if (!handler) throw new Error("no foreground handler");

  return handler;
}

function appStateHandler() {
  const handler = mockAddAppStateListener.mock.calls.at(-1)?.[1];

  if (!handler) throw new Error("no AppState handler");

  return handler;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockInitial.mockResolvedValue(null);
});

test("a press opens its page once, however many events report it", async () => {
  await mount();

  await act(() => foregroundHandler()(press("a")));
  await act(() => foregroundHandler()({ type: EventType.ACTION_PRESS, detail: pageTap("a") }));

  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/", params: { page: "a" } });
});

test("taps another planner leaves alone and events other than presses navigate nowhere", async () => {
  await mount();

  await act(() =>
    foregroundHandler()({ type: EventType.PRESS, detail: { notification: { id: "9" } } }),
  );
  await act(() => foregroundHandler()(press("b", EventType.DELIVERED)));

  expect(mockNavigate).not.toHaveBeenCalled();
});

test("a tap that opened the app routes once it starts", async () => {
  mockInitial.mockResolvedValueOnce(pageTap("c"));
  await mount();

  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/", params: { page: "c" } }),
  );
});

test("a tap with the app in the background routes when the app comes back", async () => {
  await mount();
  await waitFor(() => expect(mockInitial).toHaveBeenCalledTimes(1));

  mockInitial.mockResolvedValueOnce(pageTap("d"));
  await act(() => appStateHandler()("background"));
  expect(mockInitial).toHaveBeenCalledTimes(1);

  await act(() => appStateHandler()("active"));

  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: "/", params: { page: "d" } }),
  );
});

test("unmounting stops listening", async () => {
  const unsubscribe = jest.fn();

  mockOnForegroundEvent.mockReturnValueOnce(unsubscribe);
  const hook = await mount();
  const remove = jest.spyOn(mockAddAppStateListener.mock.results.at(-1)?.value, "remove");

  await hook.unmount();

  expect(unsubscribe).toHaveBeenCalled();
  expect(remove).toHaveBeenCalled();
});
