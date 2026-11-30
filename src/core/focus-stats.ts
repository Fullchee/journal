// The Focus page: what the Pomodoro lock's Sections and events add up to, per Day and per week.

import * as z from "zod/mini";

import { daysFrom, mondayOf, shiftDay, torontoDay } from "./calendar";
import { hoursLabel } from "./goal-target";

/** A finished Section as the Macs upload it; instants are UTC ISO strings. */
export const FocusSection = z.object({
  label: z.string(),
  plannedMinutes: z.number(),
  startedAt: z.string(),
  endedAt: z.string(),
  outcome: z.enum(["done", "missed"]),
});

export type FocusSection = z.infer<typeof FocusSection>;

/** One timeline event: a Break, a call hold or a tamper event. */
export const FocusEvent = z.object({ at: z.string(), type: z.string(), detail: z.string() });

export type FocusEvent = z.infer<typeof FocusEvent>;

const MINUTE_MS = 60_000;

/** The minutes a Section ran, start to end; a Section counts on the Day it started. */
const actualMinutes = ({ startedAt, endedAt }: FocusSection) =>
  Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS);

/** Each Day's focus minutes: every Section's run time, done or missed, on the Day it started. */
export function focusMinutesByDay(sections: FocusSection[]) {
  const byDay = new Map<string, number>();

  for (const section of sections) {
    const day = torontoDay(section.startedAt);

    byDay.set(day, (byDay.get(day) ?? 0) + actualMinutes(section));
  }

  return [...byDay].map(([day, minutes]) => ({ day, minutes }));
}

// The Mac logs `rested` when idle or sleep ends a Section, a Break taken; a call hold delays the Break after it.
const BREAK_EVENTS = new Map<string, "taken" | "delayed">([
  ["break", "taken"],
  ["rested", "taken"],
  ["call-hold", "delayed"],
]);

const isTamper = ({ type }: FocusEvent) => type.startsWith("tamper-");

const Tally = z.object({
  focusMinutes: z.number(),
  sections: z.number(),
  onTime: z.number(),
  plannedMinutes: z.number(),
  breaksTaken: z.number(),
  breaksDelayed: z.number(),
  tamperEvents: z.number(),
});

export type FocusTally = z.infer<typeof Tally>;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** What the Sections and events on `days` add up to. */
function tally(sections: FocusSection[], events: FocusEvent[], days: string[]): FocusTally {
  const held = sections.filter(({ startedAt }) => days.includes(torontoDay(startedAt)));
  const happened = events.filter(({ at }) => days.includes(torontoDay(at)));

  const breaks = (kind: "taken" | "delayed") =>
    happened.filter(({ type }) => BREAK_EVENTS.get(type) === kind).length;

  return {
    focusMinutes: sum(held.map((section) => actualMinutes(section))),
    sections: held.length,
    onTime: held.filter(({ outcome }) => outcome === "done").length,
    plannedMinutes: sum(held.map(({ plannedMinutes }) => plannedMinutes)),
    breaksTaken: breaks("taken"),
    breaksDelayed: breaks("delayed"),
    tamperEvents: happened.filter((event) => isTamper(event)).length,
  };
}

const SHOWN_DAYS = 7;
const SHOWN_WEEKS = 8;
const SHOWN_ROWS = 10;

/** The first Day the Focus page reads around `day`: the Monday of its oldest week. */
export const focusReadFrom = (day: string) => shiftDay(mondayOf(day), -7 * (SHOWN_WEEKS - 1));

const FocusDay = z.object({ day: z.string(), ...Tally.shape });

const FocusWeek = z.object({ from: z.string(), ...Tally.shape });

const RecentSection = z.object({
  label: z.string(),
  plannedMinutes: z.number(),
  actualMinutes: z.number(),
  outcome: FocusSection.shape.outcome,
  startedAt: z.string(),
});

/** The Focus page: the last 7 Days and 8 weeks, newest first, then the latest Sections and tamper events. */
export const FocusStatsBody = z.object({
  days: z.array(FocusDay),
  weeks: z.array(FocusWeek),
  sections: z.array(RecentSection),
  tamper: z.array(FocusEvent),
});

export type FocusStatsBody = z.infer<typeof FocusStatsBody>;

const newestFirst = (a: string, b: string) => b.localeCompare(a);

/** The Focus page's stats for the Days up to `day`; later rows are left out. */
export function focusStats(
  { sections, events }: { sections: FocusSection[]; events: FocusEvent[] },
  day: string,
): FocusStatsBody {
  const upTo = sections.filter(({ startedAt }) => torontoDay(startedAt) <= day);
  const until = events.filter(({ at }) => torontoDay(at) <= day);

  const days = Array.from({ length: SHOWN_DAYS }, (_, back) => shiftDay(day, -back)).map(
    (shown) => ({ day: shown, ...tally(upTo, until, [shown]) }),
  );

  const weeks = Array.from({ length: SHOWN_WEEKS }, (_, back) =>
    shiftDay(mondayOf(day), -7 * back),
  ).map((from) => ({ from, ...tally(upTo, until, daysFrom(from, shiftDay(from, 6))) }));

  return {
    days,
    weeks,
    sections: upTo
      .toSorted((a, b) => newestFirst(a.startedAt, b.startedAt))
      .slice(0, SHOWN_ROWS)
      .map((section) => ({
        label: section.label,
        plannedMinutes: section.plannedMinutes,
        actualMinutes: actualMinutes(section),
        outcome: section.outcome,
        startedAt: section.startedAt,
      })),
    tamper: until
      .filter((event) => isTamper(event))
      .toSorted((a, b) => newestFirst(a.at, b.at))
      .slice(0, SHOWN_ROWS),
  };
}

const PERCENT = 100;

/** "8 of 10 on time (80%)", or "No Sections" when none ran. */
export function onTimeLabel({ sections, onTime }: FocusTally) {
  if (sections === 0) return "No Sections";

  return `${onTime} of ${sections} on time (${Math.round((onTime / sections) * PERCENT)}%)`;
}

/** "9 Breaks taken, 2 delayed by a call". */
export const breaksLabel = ({ breaksTaken, breaksDelayed }: FocusTally) =>
  `${breaksTaken} ${breaksTaken === 1 ? "Break" : "Breaks"} taken, ${breaksDelayed} delayed by a call`;

/** "Planned 4 h 10 m, took 3 h 50 m". */
export const plannedLabel = ({ plannedMinutes, focusMinutes }: FocusTally) =>
  `Planned ${hoursLabel(plannedMinutes)}, took ${hoursLabel(focusMinutes)}`;

/** "No tamper events", "1 tamper event" or "3 tamper events". */
export function tamperLabel({ tamperEvents }: FocusTally) {
  if (tamperEvents === 0) return "No tamper events";

  return `${tamperEvents} tamper ${tamperEvents === 1 ? "event" : "events"}`;
}

/** "App killed" from `tamper-app-killed`. */
export function tamperName(type: string) {
  const words = type.replace(/^tamper-/u, "").replaceAll("-", " ");

  return words.charAt(0).toUpperCase() + words.slice(1);
}
