import { act, renderHook, waitFor } from "@testing-library/react-native";
import { isoAt, reviewPeriodsOf } from "@/core";
import notifee, { AlarmType, EventType, TriggerType, type Event } from "react-native-notify-kit";

import { NetworkError } from "@/lib/api/errors";
import { createQueryClient } from "@/lib/data/query-client";
import { REVIEW_STATUS_KEY, reviewStatusQuery } from "@/lib/data/review-status";
import { useReviewReminders } from "@/lib/review-reminders/use-review-reminders.android";

import { fakeApi, reply, type ApiRequest } from "@test/fake-api";
import { streaksBody } from "@test/fixtures";
import { queryWrapper } from "@test/query";

const mockNavigate = jest.fn();

jest.mock("expo-router", () => ({ useRouter: () => ({ navigate: mockNavigate }) }));

const mockCreateTrigger = jest.spyOn(notifee, "createTriggerNotification");
const mockCancelTriggers = jest.spyOn(notifee, "cancelTriggerNotifications");
const mockCreateChannel = jest.spyOn(notifee, "createChannel");
const mockInitial = jest.spyOn(notifee, "getInitialNotification");
const mockOnForegroundEvent = jest.spyOn(notifee, "onForegroundEvent");

// A Thursday; the Sunday after it is 2026-12-13.
const TODAY = "2026-12-10";
const NINE_PM = 21 * 60;

const asked: string[] = [];

// Rest mode Days are the planner's concern, tested in `src/core`.
function serve(done: string[] = []) {
  fakeApi({
    "/api/review-status": ({ url }: ApiRequest) => {
      asked.push(url.searchParams.get("periods") ?? "");

      return { done };
    },
    "/api/streaks": reply(streaksBody({})),
  });
}

async function mount() {
  serve();
  const client = createQueryClient();

  const hook = await renderHook(useReviewReminders, { wrapper: queryWrapper({ client }) });

  return { client, hook };
}

const scheduled = () => mockCreateTrigger.mock.calls.map(([n, trigger]) => ({ n, trigger }));

beforeEach(() => {
  jest.clearAllMocks();
  asked.length = 0;
  mockInitial.mockResolvedValue(null);
  jest.useFakeTimers({ now: new Date(isoAt(TODAY, 9 * 60)), advanceTimers: true });
});

afterEach(() => jest.useRealTimers());

describe("planning", () => {
  test("schedules a 9 PM reminder tonight and on the next seven evenings", async () => {
    await mount();

    await waitFor(() => expect(scheduled()).toHaveLength(8));

    expect(asked[0]).toBe("2026,2026-Q4,2026-W50,2026-12-10");
    expect(mockCreateChannel).toHaveBeenCalledWith(
      expect.objectContaining({ id: "review-reminder", name: "Review reminders" }),
    );
    expect(mockCancelTriggers).toHaveBeenCalledWith(
      Array.from({ length: 8 }, (_, slot) => String(2_140_000_002 + slot)),
    );

    expect(scheduled()[0]?.n).toMatchObject({
      id: "2140000002",
      title: "Close the day",
      data: { review: "day", period: TODAY },
      android: {
        channelId: "review-reminder",
        autoCancel: true,
        pressAction: { id: "default", launchActivity: "default" },
      },
    });
    expect(scheduled()[0]?.trigger).toEqual({
      type: TriggerType.TIMESTAMP,
      timestamp: Date.parse(isoAt(TODAY, NINE_PM)),
      alarmManager: { type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE },
    });
  });

  test("saving a review re-plans without it", async () => {
    const { client } = await mount();

    await waitFor(() => expect(scheduled()).toHaveLength(8));
    mockCreateTrigger.mockClear();
    serve([TODAY]);

    await act(() => client.invalidateQueries({ queryKey: REVIEW_STATUS_KEY }));

    await waitFor(() => expect(scheduled()).toHaveLength(7));
    expect(scheduled().map(({ n }) => n.data?.["period"])).not.toContain(TODAY);
  });

  test("a failed status load keeps the last plan", async () => {
    fakeApi({
      "/api/review-status": reply(new NetworkError("offline")),
      "/api/streaks": reply(streaksBody({})),
    });
    const client = createQueryClient();
    const { queryKey } = reviewStatusQuery(reviewPeriodsOf(TODAY));

    await renderHook(useReviewReminders, { wrapper: queryWrapper({ client }) });

    await waitFor(() =>
      expect(client.getQueryState(queryKey)?.fetchFailureCount).toBeGreaterThan(0),
    );
    expect(mockCancelTriggers).not.toHaveBeenCalled();
  });
});

const reminderPress = (review: string, period: string, type = EventType.PRESS): Event => ({
  type,
  detail: { notification: { id: "2140000002", data: { review, period } } },
});

function foregroundHandler() {
  const handler = mockOnForegroundEvent.mock.calls.at(-1)?.[0];

  if (!handler) throw new Error("no foreground handler");

  return handler;
}

describe("presses", () => {
  test.each([
    ["day", "2026-11-01", "/evening-review"],
    ["week", "2026-W44", { pathname: "/weekly-review", params: { week: "2026-W44" } }],
    [
      "quarter",
      "2026-Q3",
      { pathname: "/close-period", params: { kind: "quarter", period: "2026-Q3" } },
    ],
    ["year", "2025", { pathname: "/close-period", params: { kind: "year", period: "2025" } }],
  ])("a tap on a %s reminder opens its review, once per tap", async (review, period, href) => {
    await mount();

    await act(() => foregroundHandler()(reminderPress(review, period)));
    await act(() => foregroundHandler()(reminderPress(review, period)));

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(href);
  });

  test("other notifications and events are left to their own handlers", async () => {
    await mount();

    await act(() =>
      foregroundHandler()({
        type: EventType.PRESS,
        detail: { notification: { id: "2140000000", data: { checkInPrompt: TODAY } } },
      }),
    );
    await act(() => foregroundHandler()(reminderPress("day", "2026-11-02", EventType.DELIVERED)));

    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
