import { queryOptions, useQuery } from "@tanstack/react-query";

import { FocusStatsBody, PomodoroDayBody, PomodoroNowBody } from "@/core";

import { apiFetch } from "@/lib/api/api-fetch";

// The shared timeline changes when a Section starts or ends, so the Day timeline reads it again each minute.
const NOW_REFRESH_MS = 60_000;

/** The Focus page's stats up to `day`; kept on the device so they show offline. */
const focusStatsQuery = (day: string) =>
  queryOptions({
    queryKey: ["focus-stats", day],
    queryFn: ({ signal }) =>
      apiFetch(`/api/pomodoro/stats?${new URLSearchParams({ day })}`, { signal }, FocusStatsBody),
    meta: { persist: true },
  });

export const useFocusStats = (day: string) => useQuery(focusStatsQuery(day));

/** One Day's Sections and events for the Day timeline; kept on the device so they show offline. */
export const usePomodoroDay = (day: string) =>
  useQuery({
    queryKey: ["focus-day", day],
    queryFn: ({ signal }) =>
      apiFetch(`/api/pomodoro/day?${new URLSearchParams({ day })}`, { signal }, PomodoroDayBody),
    meta: { persist: true },
  });

/** The running Section or Break; never kept on the device, where an old copy would draw a Section that ended. */
export const usePomodoroNow = () =>
  useQuery({
    queryKey: ["pomodoro-now"],
    queryFn: async ({ signal }) => {
      const { now } = await apiFetch("/api/pomodoro/now", { signal }, PomodoroNowBody);

      return now;
    },
    refetchInterval: NOW_REFRESH_MS,
  });
