import { cleanNote, clockLabel, isMinutes, isRealDate } from "@/core";
import type { LogContext } from "./log-plan";
import type { ModelItem } from "./log-thread";

/** Why a field fails, as a question that names the Habit. */
type Problem = (habit: string) => string;

export type Verdict<Value> = { value: Value } | { problem: Problem };

/**
 * One verdict per field of a proposed entry. A field left out has none, except `minutes`: a
 * `duration` Habit always needs them. A bad `count` or `note` never needs a question, so it reads as
 * left out or empty.
 */
export interface EntryReading {
  date?: Verdict<string>;
  start_time?: Verdict<string>;
  minutes: Verdict<number>;
  count?: number;
  note: string;
}

const TIME = /^(\d{1,2}):([0-5]\d)$/;

/** "8:00" and "08:00" both read as "08:00"; anything else is null. */
export function readTime(value: string) {
  const match = TIME.exec(value);

  const [, hour = "", minute = ""] = match ?? [];

  return match === null || Number(hour) > 23 ? null : `${hour.padStart(2, "0")}:${minute}`;
}

export const askStart: Problem = (habit) => `What time did ${habit} start?`;

const askDay: Problem = (habit) => `Which day was ${habit}?`;

const askMinutes: Problem = (habit) => `How many minutes of ${habit}?`;

function dateVerdict(date: string, { today }: LogContext): Verdict<string> {
  return isRealDate(date) && date <= today ? { value: date } : { problem: askDay };
}

function startVerdict(start: string, day: string, ctx: LogContext): Verdict<string> {
  const startTime = readTime(start);

  if (startTime === null) return { problem: askStart };

  if (day === ctx.today && startTime > ctx.time)
    return {
      problem: (habit) => `${clockLabel(startTime)} today hasn't come yet. ${askStart(habit)}`,
    };

  return { value: startTime };
}

/** A verdict's value, or undefined when the field was left out or fails. */
export const valueOf = <Value>(verdict: Verdict<Value> | undefined) =>
  verdict !== undefined && "value" in verdict ? verdict.value : undefined;

const countOf = (count: number | undefined) =>
  count !== undefined && Number.isSafeInteger(count) && count >= 1 ? { count } : {};

/** Reads a proposed entry against today; the draft drops a failing field, and Save asks about it. */
export function readEntry(item: ModelItem, ctx: LogContext): EntryReading {
  const { date, start_time: start, minutes, count, note = "" } = item;
  const dateRead = date === undefined ? {} : { date: dateVerdict(date, ctx) };
  // A missing or failing date reads as today, as in the log form.
  const day = valueOf(dateRead.date) ?? ctx.today;

  return {
    ...dateRead,
    ...(start !== undefined && { start_time: startVerdict(start, day, ctx) }),
    minutes: isMinutes(minutes) ? { value: minutes } : { problem: askMinutes },
    ...countOf(count),
    note: cleanNote(note),
  };
}
