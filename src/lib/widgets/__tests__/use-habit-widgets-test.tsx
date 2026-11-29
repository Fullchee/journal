import { renderHook, waitFor } from "@testing-library/react-native";
import { torontoDay } from "@/core";

import { useHabitWidgets } from "@/lib/widgets/use-habit-widgets.android";
import { useHabitWidgets as useWebHabitWidgets } from "@/lib/widgets/use-habit-widgets";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../../modules/journal-android";
import { fakeApi, reply } from "@test/fake-api";
import { habit } from "@test/fixtures";
import { queryWrapper } from "@test/query";

beforeEach(() => jest.clearAllMocks());

it("pushes today's open Habits to Android once the Habits load", async () => {
  fakeApi({
    "/api/habits": reply({ habits: [habit({ id: "walk", name: "Walk" })] }),
  });

  await renderHook(useHabitWidgets, { wrapper: queryWrapper() });

  await waitFor(() => expect(JournalAndroid.setHabits).toHaveBeenCalled());
  expect(JSON.parse(jest.mocked(JournalAndroid.setHabits).mock.calls[0]![0])).toEqual({
    date: torontoDay(new Date()),
    due: [{ id: "walk", name: "Walk", tick: true, places: [], time: null, priority: "normal" }],
    places: [],
    timed: null,
  });
});

it("pushes nothing off Android", async () => {
  await renderHook(useWebHabitWidgets);

  expect(JournalAndroid.setHabits).not.toHaveBeenCalled();
});
