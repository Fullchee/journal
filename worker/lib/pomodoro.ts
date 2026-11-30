import { DEVICE_NAME } from "@/core";
import * as z from "zod/mini";

const MAX_LABEL = 200;
const MAX_INSTANT = 64;

/** Section length is fixed by the lock's rules: no setting or password moves it. */
const MIN_SECTION_MINUTES = 10;
const MAX_SECTION_MINUTES = 45;

export const Device = z.string().check(z.regex(DEVICE_NAME));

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
