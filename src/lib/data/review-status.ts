import { queryOptions } from "@tanstack/react-query";
import * as z from "zod/mini";

import { apiFetch } from "@/lib/api/api-fetch";

const ReviewStatusBody = z.object({ done: z.array(z.string()) });

/** Every save of a review invalidates this prefix, so the reminders re-plan without the reviewed period. */
export const REVIEW_STATUS_KEY = ["review-status"];

/** Which of `periods` are reviewed; persisted so a cold start offline still skips them. */
export const reviewStatusQuery = (periods: string[]) =>
  queryOptions({
    queryKey: [...REVIEW_STATUS_KEY, periods],
    queryFn: ({ signal }) =>
      apiFetch(
        `/api/review-status?${new URLSearchParams({ periods: periods.join(",") })}`,
        { signal },
        ReviewStatusBody,
      ),
    meta: { persist: true },
  });
