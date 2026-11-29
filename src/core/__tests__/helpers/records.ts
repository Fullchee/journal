import { isoAt, shiftDay } from "@/core/calendar";
import { MISSED, type HabitRecords } from "@/core/habit-day";
import type { Counts, Skip, Skips } from "@/core/habits-view";
import type { RestPeriod } from "@/core/rest-mode";

/** A Monday, so a 7-character pattern is one tracker week. */
export const PATTERN_START = "2026-10-05";

export const patternDay = (offset: number) => shiftDay(PATTERN_START, offset);

/** Noon in Toronto on `offset` days after PATTERN_START. */
export const patternNoon = (offset: number) => new Date(isoAt(patternDay(offset), 12 * 60));

/** No Days logged, skipped or rested; a test spreads in only the records it checks. */
export const emptyRecords = (over: Partial<HabitRecords> = {}): HabitRecords => ({
  counts: {},
  durations: {},
  skips: {},
  restPeriods: [],
  ...over,
});

const outside: Skip = { cause: "outside", note: "" };
const avoidance: Skip = { cause: "avoidance", note: "" };

interface DayCode {
  count?: number;
  skip?: Skip;
  rest?: boolean;
}

/** What one pattern character stores: a count, a Skip cause and whether it is a Rest day. */
const DAY_CODES = new Map<string, DayCode>([
  ["D", { count: 1 }],
  ["3", { count: 3 }],
  ["x", { count: MISSED }],
  ["o", { count: MISSED, skip: outside }],
  ["a", { count: MISSED, skip: avoidance }],
  ["R", { rest: true }],
  ["Q", { count: 1, rest: true }],
]);

/**
 * One character per day from `start`, spaces ignored: D done, 3 a count of 3, x Not done, o outside Skip,
 * a avoidance Skip, R a Rest day, Q a Rest day done anyway, . nothing logged.
 */
export function recordsFromPattern(
  pattern: string,
  { start = PATTERN_START, habitId = "up" }: { start?: string; habitId?: string } = {},
): HabitRecords {
  const counts: Counts = {};
  const skips: Skips = {};
  const restPeriods: RestPeriod[] = [];
  const days = pattern.replaceAll(" ", "");

  for (let offset = 0; offset < days.length; offset++) {
    const date = shiftDay(start, offset);
    const { count, skip, rest = false } = DAY_CODES.get(days.charAt(offset)) ?? {};

    if (count !== undefined) counts[date] = { [habitId]: count };

    if (skip !== undefined) skips[date] = { [habitId]: skip };

    if (rest) restPeriods.push({ start: date, end: date });
  }

  return { counts, durations: {}, skips, restPeriods };
}
