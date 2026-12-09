import { useQuery, type QueryKey } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";

import { blankPart } from "@/core";
import { apiFetch } from "@/lib/api/api-fetch";
import {
  useCreateConnection,
  useEditInteraction,
  useUpdateConnection,
} from "@/lib/data/connections";
import { useDeleteDuration, useHabitTracker, useSaveHabit } from "@/lib/data/habits";
import { useSaveProposedInteraction } from "@/lib/data/interaction-draft";
import { useSaveEntries, useSaveOneOff, useUndoLog } from "@/lib/data/log";
import { useCreateHealthRecord } from "@/lib/data/notes";
import { useCreatePart, useDeletePart, usePart, useUpdatePart } from "@/lib/data/parts";

import type { ResponseBody } from "@test/fake-api";
import { habit, habitsBody } from "@test/fixtures";
import { queryWrapper } from "@test/query";

const { id: _walkId, ...WALK_FIELDS } = habit({ id: "walk", name: "Walk" });
const WALK = { ...WALK_FIELDS, id: "walk" };
const NOTE = { kind: "call", note: "Caught up", minutes: null } as const;

beforeEach(() => jest.mocked(apiFetch).mockClear());

// The first read of each path answers; every later read (the refetch after a save) never lands.
function serveOnceThenHang(answer: (path: string) => ResponseBody) {
  const read = new Set<string>();

  jest.mocked(apiFetch).mockImplementation((path, init) => {
    if (init.method !== undefined) return Promise.resolve(answer(path));

    if (read.has(path)) return new Promise(jest.fn());
    read.add(path);

    return Promise.resolve(answer(path));
  });
}

const watchedReads = () =>
  jest
    .mocked(apiFetch)
    .mock.calls.filter(([path, init]) => path === "/watched" && init.method === undefined);

// Keeps a query on `key` mounted, so an invalidation refetches it instead of only marking it stale.
const useWatched = (key: QueryKey) =>
  useQuery({ queryKey: key, queryFn: () => apiFetch("/watched", {}) });

// Resolves once the save settles; a save that waited on its hanging refetch never would.
async function expectSettlesFirst<Saved>(save: () => Promise<Saved>) {
  const settled = jest.fn();

  void save().then(settled);
  await waitFor(() => expect(settled).toHaveBeenCalled());
}

async function renderHabitSave(posted: ResponseBody) {
  serveOnceThenHang((path) => (path === "/api/habits" ? posted : habitsBody([WALK])));

  const hooks = await renderHook(
    () => ({
      tracker: useHabitTracker(),
      save: useSaveHabit(),
      streaks: useWatched(["habits", "streaks"]),
    }),
    { wrapper: queryWrapper() },
  );

  await waitFor(() => expect(hooks.result.current.streaks.isSuccess).toBe(true));
  await waitFor(() => expect(hooks.result.current.tracker.data).toBeDefined());

  return hooks;
}

describe("useSaveHabit", () => {
  it("resolves an edit before the refetch lands, with the edit already in the tracker", async () => {
    const { result } = await renderHabitSave(undefined);

    await expectSettlesFirst(() => result.current.save.mutateAsync({ ...WALK, name: "Stroll" }));

    expect(result.current.tracker.data?.habits.map(({ name }) => name)).toEqual(["Stroll"]);
  });

  it("adds a new Habit to the tracker at once, so its History can open", async () => {
    const { result } = await renderHabitSave({ id: "swim" });

    await expectSettlesFirst(() =>
      result.current.save.mutateAsync({ ...WALK_FIELDS, name: "Swim" }),
    );

    expect(result.current.tracker.data?.habits.map(({ id }) => id)).toEqual(["walk", "swim"]);
  });

  it("leaves the Streak history alone, since a Habit's fields never change its records", async () => {
    const { result } = await renderHabitSave(undefined);

    await expectSettlesFirst(() => result.current.save.mutateAsync(WALK));

    expect(watchedReads()).toHaveLength(1);
  });
});

it("useUpdatePart shows the saved Part before the refetch lands", async () => {
  let name = "Critic";

  serveOnceThenHang(() => ({
    part: { ...blankPart(name), id: 7, retired: false },
    checkIns: [],
    used: false,
  }));

  const { result } = await renderHook(() => ({ part: usePart(7), update: useUpdatePart(7) }), {
    wrapper: queryWrapper(),
  });

  await waitFor(() => expect(result.current.part.data).toBeDefined());
  name = "Inner critic";

  await expectSettlesFirst(() => result.current.update.mutateAsync({ name: "Inner critic" }));

  expect(result.current.part.data?.part.name).toBe("Inner critic");
});

// Each save succeeds while the refetch it starts is still in flight.
it.each<[string, QueryKey, () => { isSuccess: boolean; save: () => void }]>([
  [
    "useSaveEntries",
    ["habits", "list"],
    () => {
      const { mutate, isSuccess } = useSaveEntries();

      return { isSuccess, save: () => mutate({ text: "walked", log: [] }) };
    },
  ],
  [
    "useSaveOneOff",
    ["habits", "list"],
    () => {
      const { mutate, isSuccess } = useSaveOneOff();

      return {
        isSuccess,
        save: () =>
          mutate({
            text: "dentist",
            one_off: { name: "Dentist", date: "2026-11-09", usual_when: "" },
          }),
      };
    },
  ],
  [
    "useUndoLog",
    ["habits", "list"],
    () => {
      const { mutate, isSuccess } = useUndoLog();

      return { isSuccess, save: () => mutate(3) };
    },
  ],
  [
    "useDeleteDuration",
    ["habits", "list"],
    () => {
      const { mutate, isSuccess } = useDeleteDuration();

      return {
        isSuccess,
        save: () =>
          mutate({
            id: 3,
            habit: "walk",
            name: "Walk",
            date: "2026-11-09",
            startTime: "08:00",
            minutes: 20,
          }),
      };
    },
  ],
  [
    "useCreatePart",
    ["parts"],
    () => {
      const { mutate, isSuccess } = useCreatePart();

      return { isSuccess, save: () => mutate(blankPart("Critic")) };
    },
  ],
  [
    "useDeletePart",
    ["parts"],
    () => {
      const { mutate, isSuccess } = useDeletePart(7);

      return { isSuccess, save: () => mutate() };
    },
  ],
  [
    "useCreateConnection",
    ["connections"],
    () => {
      const { mutate, isSuccess } = useCreateConnection();

      return { isSuccess, save: () => mutate({ name: "Sam", dates: [], contactId: null }) };
    },
  ],
  [
    "useEditInteraction",
    ["connections"],
    () => {
      const { mutate, isSuccess } = useEditInteraction();

      return { isSuccess, save: () => mutate({ id: 3, edit: { ...NOTE, day: "2026-11-09" } }) };
    },
  ],
  [
    "useUpdateConnection",
    ["connections"],
    () => {
      const { mutate, isSuccess } = useUpdateConnection();

      return { isSuccess, save: () => mutate({ id: 3, patch: { name: "Sam" } }) };
    },
  ],
  [
    "useSaveProposedInteraction",
    ["connections"],
    () => {
      const { mutate, isSuccess } = useSaveProposedInteraction();

      return {
        isSuccess,
        save: () => mutate({ ...NOTE, connectionIds: [3], day: "2026-11-09", followUp: "" }),
      };
    },
  ],
  [
    "useCreateHealthRecord",
    ["notes", "health-records"],
    () => {
      const { mutate, isSuccess } = useCreateHealthRecord();

      return { isSuccess, save: () => mutate({ title: "Blood test", body: "" }) };
    },
  ],
])("%s resolves before its refetch lands", async (_name, key, useSave) => {
  serveOnceThenHang(() => ({ parts: [], part: blankPart(), item: { id: 3 }, id: 3 }));

  const { result } = await renderHook(() => ({ watched: useWatched(key), save: useSave() }), {
    wrapper: queryWrapper(),
  });

  await waitFor(() => expect(result.current.watched.isSuccess).toBe(true));
  // A save that waited on its hanging refetch would never report success.
  result.current.save.save();
  await waitFor(() => expect(result.current.save.isSuccess).toBe(true));

  expect(watchedReads()).toHaveLength(2);
});
