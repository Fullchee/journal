import { dehydrate, type QueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import type { PoolPlan, SizedTask } from "@/core";

import { apiFetch } from "@/lib/api/api-fetch";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { shouldPersistQuery } from "@/lib/data/data-provider";
import { busyQuery, planTasksQuery, BlocksResult, useWriteBlocks } from "@/lib/data/plan";
import { createQueryClient } from "@/lib/data/query-client";
import { readPhoneBusy } from "@/lib/device-calendar/device-busy";

import { queryWrapper } from "@test/query";

jest.mock("@/lib/device-calendar/device-busy", () => ({ readPhoneBusy: jest.fn() }));

const task = (id: string, content: string): SizedTask => ({
  id,
  content,
  projectId: "p",
  sectionId: null,
  priority: 1,
  dueDate: null,
  minutes: 30,
  source: "todoist",
});

const POOLS: PoolPlan[] = [
  {
    pool: "personal",
    placed: [
      { start: 600, end: 630, block: { tasks: [task("2", "Laundry")], minutes: 30 } },
      {
        start: 420,
        end: 480,
        block: { tasks: [task("1", "Run"), task("3", "Stretch")], minutes: 60 },
      },
    ],
    unplaced: [],
    over: 0,
  },
  { pool: "job", placed: [], unplaced: [], over: 0 },
];

// Only the hook tests make a client.
const clients: QueryClient[] = [];

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.unmount();
    client.clear();
  }
});

function setup() {
  const client = createQueryClient();
  clients.push(client);

  return { client, wrapper: queryWrapper({ client }) };
}

describe("useWriteBlocks", () => {
  afterEach(() => jest.mocked(apiFetch).mockReset());

  it("writes the blocks to the calendar and keeps nothing offline", async () => {
    jest.mocked(apiFetch).mockResolvedValue({ status: "ok", events: 2, tasks: 3 });
    const { client, wrapper } = setup();
    const { result } = await renderHook(useWriteBlocks, { wrapper });

    await act(() => result.current.mutateAsync({ day: "2026-11-07", pools: POOLS }));

    expect(jest.mocked(apiFetch).mock.calls).toMatchObject([
      ["/api/plan/blocks", { method: "POST", body: { day: "2026-11-07" } }, BlocksResult],
    ]);
    expect(dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery }).queries).toEqual([]);
  });

  it("returns the calendar failure the server sends with a 502", async () => {
    jest.mocked(apiFetch).mockRejectedValue(new ApiError(502, { status: "unreachable" }));
    const { wrapper } = setup();
    const { result } = await renderHook(useWriteBlocks, { wrapper });

    const answer = await act(() => result.current.mutateAsync({ day: "2026-11-07", pools: POOLS }));

    expect(answer).toEqual({ status: "unreachable" });
  });

  it("fails at once when the request never arrives", async () => {
    jest.mocked(apiFetch).mockRejectedValue(new NetworkError(null));
    const { wrapper } = setup();
    const { result } = await renderHook(useWriteBlocks, { wrapper });

    await expect(
      act(() => result.current.mutateAsync({ day: "2026-11-07", pools: POOLS })),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});

describe("busyQuery", () => {
  const GOOGLE = { start: "2026-11-07T14:00:00.000Z", end: "2026-11-07T15:00:00.000Z" };
  const PHONE = { start: "2026-11-07T18:00:00.000Z", end: "2026-11-07T19:00:00.000Z" };

  beforeEach(() => {
    jest.mocked(readPhoneBusy).mockReset();
    jest.mocked(readPhoneBusy).mockResolvedValue([PHONE]);
  });
  afterEach(() => jest.mocked(apiFetch).mockReset());

  it("adds the phone's busy times to Google's", async () => {
    jest.mocked(apiFetch).mockResolvedValue({ status: "ok", busy: [GOOGLE] });
    const { client } = setup();

    await expect(client.query(busyQuery("2026-11-07"))).resolves.toEqual({
      status: "ok",
      busy: [GOOGLE, PHONE],
    });
    expect(readPhoneBusy).toHaveBeenCalledWith("2026-11-07");
  });

  it.each(["not-connected", "unreachable"] as const)(
    "keeps Google's %s without reading the phone, since phone calendars never stand in for it",
    async (status) => {
      jest.mocked(apiFetch).mockResolvedValue({ status });
      const { client } = setup();

      await expect(client.query(busyQuery("2026-11-07"))).resolves.toEqual({ status });
      expect(readPhoneBusy).not.toHaveBeenCalled();
    },
  );
});

it("never persists the task list", async () => {
  jest
    .mocked(apiFetch)
    .mockResolvedValue({ zone: null, reminders: "", tasks: [], workPlan: [], proposals: null });
  const { client } = setup();

  await client.query(planTasksQuery("2026-11-07"));

  expect(dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery }).queries).toEqual([]);
});
