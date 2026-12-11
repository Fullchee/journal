import { ClientId } from "@worker/lib/uuid";
import * as z from "zod/mini";

const MAX_LABEL = 200;
const MAX_INSTANT = 64;

const MIN_SECTION_MINUTES = 10;

/** An extension adds 30 minutes and a call hold runs past the planned end, so only a day bounds a Section. */
const MAX_SECTION_MINUTES = 24 * 60;

export const Label = z.string().check(z.minLength(1), z.maxLength(MAX_LABEL));

export const PlannedMinutes = z.int().check(z.gte(MIN_SECTION_MINUTES), z.lte(MAX_SECTION_MINUTES));

/**
 * Devices stamp events with their wall clock; an instant with no offset would read as UTC on the Worker, so one is
 * required. Instants compare as text, so the year has exactly four digits.
 */
export const Instant = z.pipe(
  z.string().check(
    z.maxLength(MAX_INSTANT),
    z.regex(/^\d{4}-.*(?:Z|[+-]\d{2}:\d{2})$/u),
    z.refine((at) => !Number.isNaN(Date.parse(at))),
  ),
  z.transform((at) => new Date(at).toISOString()),
);

const MAX_TASK = 200;

const Task = z.string().check(z.maxLength(MAX_TASK));

/** A finished Section as a device sends it; `focusPlanId` says whether its plan is required. */
export const section = <Plan extends z.ZodMiniType>(focusPlanId: Plan) =>
  z
    .object({
      clientId: ClientId,
      focusPlanId,
      task: z._default(Task, ""),
      label: Label,
      plannedMinutes: PlannedMinutes,
      startedAt: Instant,
      endedAt: Instant,
      outcome: z.enum(["done", "missed"]),
    })
    .check(z.refine(({ startedAt, endedAt }) => endedAt >= startedAt));
