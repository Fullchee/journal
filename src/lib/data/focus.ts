import { queryOptions, useQuery } from "@tanstack/react-query";

import { FocusStatsBody } from "@/core";

import { apiFetch } from "@/lib/api/api-fetch";

/** The Focus page's stats up to `day`; kept on the device so they show offline. */
const focusStatsQuery = (day: string) =>
  queryOptions({
    queryKey: ["focus-stats", day],
    queryFn: ({ signal }) =>
      apiFetch(`/api/pomodoro/stats?${new URLSearchParams({ day })}`, { signal }, FocusStatsBody),
    meta: { persist: true },
  });

export const useFocusStats = (day: string) => useQuery(focusStatsQuery(day));
