import { queryOptions, useMutation } from "@tanstack/react-query";
import * as z from "zod/mini";

import {
  Busy,
  PlanTask,
  Proposal,
  ZONES,
  blocksBody,
  type PoolPlan,
  type triageBody,
} from "@/core";

import { apiFetch } from "@/lib/api/api-fetch";
import { ApiError, isRetryable, type ApiErrorBody } from "@/lib/api/errors";
import { readPhoneBusy } from "@/lib/device-calendar/device-busy";

/** What GET /api/plan/tasks returns; `proposals` is null when the model is unreachable. */
const Proposals = z.record(z.string(), Proposal);

const PlanBody = z.object({
  zone: z.nullable(z.enum(ZONES)),
  reminders: z.string(),
  tasks: z.array(PlanTask),
  /** The planned day's Work Plan actions: already sized at the day's close, so they skip triage. */
  workPlan: z.array(PlanTask),
  proposals: z.nullable(Proposals),
});

export type PlanBody = z.infer<typeof PlanBody>;

const NotConnected = z.object({ status: z.literal("not-connected") });

const Unreachable = z.object({ status: z.literal("unreachable") });

type CalendarFailure = z.infer<typeof NotConnected> | z.infer<typeof Unreachable>;

const BusyBody = z.discriminatedUnion("status", [
  NotConnected,
  Unreachable,
  z.object({ status: z.literal("ok"), busy: z.array(Busy) }),
]);

export type BusyBody = z.infer<typeof BusyBody>;

export const BlocksResult = z.discriminatedUnion("status", [
  NotConnected,
  Unreachable,
  z.object({ status: z.literal("ok"), events: z.number(), tasks: z.number() }),
]);

export type BlocksResult = z.infer<typeof BlocksResult>;

const RETRY_DELAY_MS = 500;

// The screen has its own Try again, so one quick retry covers a blip and the error shows within a second.
const ONE_QUICK_RETRY = {
  retry: (failures: number, error: Error) => failures < 1 && isRetryable(error),
  retryDelay: RETRY_DELAY_MS,
};

/** Planning is online only, so tasks and busy times are fetched fresh on every visit and never stored. */
export const planTasksQuery = (day: string) =>
  queryOptions({
    queryKey: ["plan", "tasks", day],
    queryFn: ({ signal }) =>
      apiFetch(`/api/plan/tasks?${new URLSearchParams({ day })}`, { signal }, PlanBody),
    gcTime: 0,
    ...ONE_QUICK_RETRY,
  });

// Phone calendars (such as the work account) add busy time only on top of a Google read that worked.
async function readBusy(day: string, signal: AbortSignal): Promise<BusyBody> {
  const google = await apiFetch(
    `/api/plan/busy?${new URLSearchParams({ day })}`,
    { signal },
    BusyBody,
  );

  if (google.status !== "ok") return google;

  return { ...google, busy: [...google.busy, ...(await readPhoneBusy(day))] };
}

export const busyQuery = (day: string) =>
  queryOptions({
    queryKey: ["plan", "busy", day],
    queryFn: ({ signal }) => readBusy(day, signal),
    gcTime: 0,
    ...ONE_QUICK_RETRY,
  });

// Online-only writes fail at once instead of queueing like a capture.
const ONLINE_ONLY = { retry: false, networkMode: "always" } as const;

export function useTriage() {
  return useMutation({
    ...ONLINE_ONLY,
    mutationFn: (body: ReturnType<typeof triageBody>) =>
      apiFetch("/api/plan/triage", { method: "POST", body }),
  });
}

const isCalendarFailure = (body: ApiErrorBody | null): body is CalendarFailure =>
  body?.status === "not-connected" || body?.status === "unreachable";

interface WriteBlocks {
  day: string;
  pools: PoolPlan[];
}

// The server answers an unreachable calendar with a 502 that still names the failure.
async function writeBlocks({ day, pools }: WriteBlocks) {
  try {
    return await apiFetch(
      "/api/plan/blocks",
      { method: "POST", body: blocksBody(day, pools) },
      BlocksResult,
    );
  } catch (error) {
    if (error instanceof ApiError && isCalendarFailure(error.body)) return error.body;
    throw error;
  }
}

export function useWriteBlocks() {
  return useMutation({ ...ONLINE_ONLY, mutationFn: writeBlocks });
}
