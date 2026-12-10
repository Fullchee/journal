// The Day timeline: one Day's Sections, Breaks and events laid out by Toronto's clock, as a calendar day view.

import * as z from "zod/mini";

import { clockLabel, formatMinutes, minuteOfDay, torontoDay, torontoTime } from "./calendar";

/** A finished Section as `/api/pomodoro/day` serves it; instants are UTC ISO strings. */
const DaySection = z.object({
  clientId: z.string(),
  device: z.string(),
  task: z.string(),
  label: z.string(),
  plannedMinutes: z.number(),
  startedAt: z.string(),
  endedAt: z.string(),
  outcome: z.enum(["done", "missed"]),
});

const DayEvent = z.object({
  clientId: z.string(),
  device: z.string(),
  at: z.string(),
  type: z.string(),
  detail: z.string(),
});

/** `/api/pomodoro/day`: the Sections that started on the Day and the events logged on it, oldest first. */
export const PomodoroDayBody = z.object({
  day: z.string(),
  sections: z.array(DaySection),
  events: z.array(DayEvent),
});

export type PomodoroDayBody = z.infer<typeof PomodoroDayBody>;

/** `/api/pomodoro/now`: the shared timeline's Section or Break; the Worker sends more fields than the page reads. */
const Idle = z.object({ state: z.literal("idle") });

const Running = z.object({
  state: z.enum(["section", "break"]),
  label: z.string(),
  startedAt: z.string(),
  endsAt: z.string(),
});

export const PomodoroNowBody = z.object({ now: z.union([Idle, Running]) });

export type PomodoroNow = z.infer<typeof PomodoroNowBody>["now"];

const MINUTE_MS = 60_000;
const HOUR = 60;
const DAY_MINUTES = 24 * HOUR;

// The grid always spans a working day, and grows to hold anything earlier or later.
const FIRST_HOUR = 7 * HOUR;
const LAST_HOUR = 22 * HOUR;

// The Mac logs a Break's length as "10 min"; a Break whose length can't be read gets the shortest one.
const DEFAULT_BREAK_MINUTES = 5;

// A Break's own events: the Break and its extensions draw one block; the Stand-up note shows beside the grid.
const BLOCK_EVENTS = new Set(["break", "break-extended", "standup-note"]);

const elapsedMinutes = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / MINUTE_MS);

const atLabel = (at: string | Date) => clockLabel(torontoTime(at));

/** A span of the Day in minutes after midnight on Toronto's clock; one that runs past midnight stops there. */
function spanOf(startedAt: string, minutes: number) {
  const start = minuteOfDay(startedAt);

  return { start, end: Math.min(start + minutes, DAY_MINUTES) };
}

/** "Call hold" from `call-hold`, "Tamper app killed" from `tamper-app-killed`. */
export function eventName(type: string) {
  const words = type.replaceAll("-", " ");

  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "01:00 PM": the grid's hour labels keep two digits so they line up. */
export const hourLabel = (minutes: number) => clockLabel(formatMinutes(minutes)).padStart(8, "0");

const breakMinutes = (detail: string) =>
  Number(/^(\d+) min/u.exec(detail)?.[1] ?? DEFAULT_BREAK_MINUTES);

type DayEvent = z.infer<typeof DayEvent>;

/** Each Break with its extensions added; the next Section's start ends it early. */
function breaksOf(events: DayEvent[], sectionStarts: number[]) {
  const breaks = events.filter(({ type }) => type === "break");

  return breaks.map((event, index) => {
    const nextBreak = breaks[index + 1]?.at;

    const extended = events.reduce(
      (minutes, { type, at, detail }) =>
        type === "break-extended" && at > event.at && (nextBreak === undefined || at < nextBreak)
          ? minutes + Number(/^\+(\d+)/u.exec(detail)?.[1] ?? 0)
          : minutes,
      0,
    );

    const span = spanOf(event.at, breakMinutes(event.detail) + extended);
    const nextSection = sectionStarts.find((start) => start > span.start);
    const end = Math.min(span.end, nextSection ?? DAY_MINUTES);

    return { key: event.clientId, start: span.start, end, minutes: end - span.start };
  });
}

/** Everything the Day timeline draws for `day`; `now` adds the now line when it falls on the Day. */
export function dayTimeline(
  { day, sections, events }: PomodoroDayBody,
  { running, now }: { running: PomodoroNow | undefined; now: Date },
) {
  const blocks = sections.map((section) => {
    const minutes = elapsedMinutes(section.startedAt, section.endedAt);

    return {
      key: section.clientId,
      ...spanOf(section.startedAt, minutes),
      label: section.label,
      task: section.task,
      outcome: section.outcome,
      startLabel: atLabel(section.startedAt),
      minutes,
    };
  });

  const breaks = breaksOf(
    events,
    blocks.map(({ start }) => start),
  );

  const markers = events
    .filter(({ type }) => !BLOCK_EVENTS.has(type))
    .map((event) => ({
      key: event.clientId,
      minute: minuteOfDay(event.at),
      name: eventName(event.type),
      detail: event.detail,
      timeLabel: atLabel(event.at),
      tamper: event.type.startsWith("tamper-"),
    }));

  const runningSection =
    running?.state === "section" && torontoDay(running.startedAt) === day
      ? {
          ...spanOf(running.startedAt, elapsedMinutes(running.startedAt, running.endsAt)),
          label: running.label,
          startLabel: atLabel(running.startedAt),
          minutes: elapsedMinutes(running.startedAt, running.endsAt),
        }
      : null;

  const nowLine =
    torontoDay(now) === day ? { minute: minuteOfDay(now), label: atLabel(now) } : null;

  const starts = [
    ...blocks.map(({ start }) => start),
    ...breaks.map(({ start }) => start),
    ...markers.map(({ minute }) => minute),
    ...(runningSection ? [runningSection.start] : []),
    ...(nowLine ? [nowLine.minute] : []),
  ];

  const ends = [
    ...blocks.map(({ end }) => end),
    ...breaks.map(({ end }) => end),
    ...(runningSection ? [runningSection.end] : []),
    ...starts,
  ];

  const first = Math.floor(Math.min(FIRST_HOUR, ...starts) / HOUR) * HOUR;
  const last = Math.min(Math.ceil(Math.max(LAST_HOUR, ...ends) / HOUR) * HOUR, DAY_MINUTES);

  return {
    first,
    last,
    hours: Array.from({ length: (last - first) / HOUR }, (_, i) => first + i * HOUR),
    sections: blocks,
    breaks,
    markers,
    running: runningSection,
    now: nowLine,
    standupNote: events.findLast(({ type }) => type === "standup-note")?.detail ?? null,
  };
}

export type DayTimeline = ReturnType<typeof dayTimeline>;
