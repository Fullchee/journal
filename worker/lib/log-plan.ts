import {
  clockLabel,
  formatDay,
  formatMinutes,
  isRealDate,
  minutesLabel,
  minutesOf,
  shiftDay,
  type Habit,
} from "@/core";
import { askStart, readEntry, type EntryReading } from "./log-entry";
import type { ModelItem } from "./log-thread";

/** What the log box knows about a Habit; the model sees the same fields. */
export type LogHabit = Pick<Habit, "id" | "name" | "kind" | "record" | "targetMinutes">;

/** `today` and `time` are Toronto wall-clock, like habit_checks.date and alarm_time. */
export interface LogContext {
  habits: LogHabit[];
  today: string;
  time: string;
}

/** One checked write. A `check` Habit's count is always 1; a `count` Habit's count is what to add. An empty note is none. */
export type Write =
  | {
      record: "duration";
      habit: LogHabit;
      date: string;
      startTime: string;
      minutes: number;
      endedNow: boolean;
      note: string;
    }
  | { record: "check" | "count"; habit: LogHabit; date: string; count: number; note: string };

/** Why an entry can't be saved, as a question to the owner. */
export interface Ask {
  type: "ask";
  text: string;
}

export type Plan = Ask | { type: "write"; writes: Write[] };

const MINUTES_PER_DAY = 1440;

export const ASK_AGAIN: Ask = {
  type: "ask",
  text: "I couldn't tell what to log. Name the Habit and say how long or how many times.",
};

const ask = (text: string): Ask => ({ type: "ask", text });

const timeOf = (minute: number) => formatMinutes(minute % MINUTES_PER_DAY);

export const spanLabel = ({ startTime, minutes }: { startTime: string; minutes: number }) =>
  `${clockLabel(startTime)}–${clockLabel(timeOf(minutesOf(startTime) + minutes))}`;

/** "today", "yesterday" or "Tue, Nov 3". */
export function dayLabel(date: string, today: string) {
  if (date === today) return "today";

  if (date === shiftDay(today, -1)) return "yesterday";

  return formatDay(date, { weekday: "short", month: "short", day: "numeric" });
}

const unknownHabit = (name: string) =>
  ask(name === "" ? "Which Habit was that?" : `Which Habit is "${name}"?`);

function durationWrite(
  habit: LogHabit,
  date: string,
  { start_time: start, minutes: minutesRead, note }: EntryReading,
  ctx: LogContext,
): Write | Ask {
  if ("problem" in minutesRead) return ask(minutesRead.problem(habit.name));
  const minutes = minutesRead.value;

  if (start !== undefined)
    return "problem" in start
      ? ask(start.problem(habit.name))
      : {
          record: "duration",
          habit,
          date,
          startTime: start.value,
          minutes,
          endedNow: false,
          note,
        };

  // "Ended just now" only means something today.
  if (date !== ctx.today) return ask(askStart(habit.name));
  const startMinute = minutesOf(ctx.time) - minutes;

  // An entry that started before midnight belongs to the day it started, like any entry that runs past midnight.
  return startMinute >= 0
    ? {
        record: "duration",
        habit,
        date,
        startTime: timeOf(startMinute),
        minutes,
        endedNow: true,
        note,
      }
    : {
        record: "duration",
        habit,
        date: shiftDay(date, -1),
        startTime: timeOf(startMinute + MINUTES_PER_DAY),
        minutes,
        endedNow: true,
        note,
      };
}

function resolveItem(item: ModelItem | null, ctx: LogContext): Write | Ask {
  if (item === null) return ASK_AGAIN;
  const habit = ctx.habits.find((h) => h.id === item.habit);

  if (!habit) return unknownHabit(item.habit ?? "");
  const reading = readEntry(item, ctx);
  const { date = { value: ctx.today } } = reading;

  if ("problem" in date) return ask(date.problem(habit.name));

  if (habit.record === "duration") return durationWrite(habit, date.value, reading, ctx);

  return {
    record: habit.record,
    habit,
    date: date.value,
    count: habit.record === "check" ? 1 : (reading.count ?? 1),
    note: reading.note,
  };
}

/** Every item must check out; the first that doesn't becomes the question, and nothing is written. */
export function resolveItems(items: (ModelItem | null)[] | undefined, ctx: LogContext): Plan {
  if (items === undefined || items.length === 0) return ASK_AGAIN;
  const writes: Write[] = [];

  for (const item of items) {
    const resolved = resolveItem(item, ctx);

    if ("type" in resolved) return resolved;
    writes.push(resolved);
  }

  return { type: "write", writes };
}

const wordsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "short",
});

/** "Saturday 14 Nov": a One-off is planned ahead, so its day is named in full rather than as "today". */
export function dayInWords(date: string) {
  const p = Object.fromEntries(
    wordsFormat.formatToParts(new Date(`${date}T00:00:00Z`)).map((part) => [part.type, part.value]),
  );

  return `${p["weekday"]} ${p["day"]} ${p["month"]}`;
}

/** A One-off is due from its date on, so a date before today is a log of something done, not a plan. */
export const isDueDate = (date: string | undefined, today: string): date is string =>
  date !== undefined && isRealDate(date) && date >= today;

/** `dayTotal` is the day's minutes for a `duration` Habit and the day's count otherwise, after this write. */
export function receiptLine(write: Write, dayTotal: number, today: string) {
  const { habit, date } = write;
  const day = dayLabel(date, today);

  if (write.record !== "duration")
    return write.record === "check"
      ? `Logged ${habit.name} for ${day}.`
      : `Logged ${habit.name}: +${write.count} (${day} ${dayTotal}).`;

  const bar = habit.targetMinutes === null ? "" : ` of ${minutesLabel(habit.targetMinutes)}`;
  const ended = write.endedNow ? ", ended just now" : "";

  return `Logged ${habit.name}: ${minutesLabel(write.minutes)} at ${clockLabel(write.startTime)}${ended} (${day} ${minutesLabel(dayTotal)}${bar}).`;
}
