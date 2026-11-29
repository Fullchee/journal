import { act, renderHook, waitFor } from "@testing-library/react-native";

import { useLogDraft } from "@/hooks/use-log-draft";
import { createQueryClient } from "@/lib/data/query-client";

import { fakeApi } from "@test/fake-api";
import { habit, habitsBody } from "@test/fixtures";
import { queryWrapper } from "@test/query";

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

beforeEach(() => {
  mockPush.mockReset();
  mockReplace.mockReset();
});

// Today's composer and the Check-in push the form on top instead of swapping a modal for it.
it("pushes the form for a draft with a problem when not replacing", async () => {
  const { writes } = fakeApi({
    "/api/habits": () => habitsBody([habit()]),
    "POST /api/log/draft": () => ({ type: "entries", entries: [{ habit: null }] }),
  });

  const client = createQueryClient();

  const { result } = await renderHook(() => useLogDraft(), { wrapper: queryWrapper({ client }) });

  await waitFor(() => expect(client.isFetching()).toBe(0));
  await act(() => result.current.open("something"));

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/log-entry",
    params: { text: "something", draft: JSON.stringify([{ habit: null }]) },
  });
  expect(mockReplace).not.toHaveBeenCalled();
  expect(writes.map(({ path }) => path)).toEqual(["/api/log/draft"]);
});

it("opens the form with times the owner picked over the model's", async () => {
  fakeApi({
    "/api/habits": () => habitsBody([habit()]),
    "POST /api/log/draft": () => ({ type: "entries", entries: [{ habit: null, minutes: 20 }] }),
  });

  const client = createQueryClient();

  const { result } = await renderHook(() => useLogDraft(), { wrapper: queryWrapper({ client }) });
  const span = { date: "2026-11-03", start_time: "14:00", minutes: 90 };

  await waitFor(() => expect(client.isFetching()).toBe(0));
  await act(() => result.current.open("walked", span));

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/log-entry",
    params: {
      text: "walked",
      draft: JSON.stringify([
        { habit: null, minutes: 90, date: "2026-11-03", start_time: "14:00" },
      ]),
    },
  });
});
