// The Pomodoro lock's rows as the Worker stores them: finished Sections and timeline events, from any device.

import * as z from "zod/mini";

/** A finished Section; instants are UTC ISO strings. */
export const PomodoroSection = z.object({
  clientId: z.string(),
  device: z.string(),
  task: z.string(),
  label: z.string(),
  plannedMinutes: z.number(),
  startedAt: z.string(),
  endedAt: z.string(),
  outcome: z.enum(["done", "missed"]),
});

export type PomodoroSection = z.infer<typeof PomodoroSection>;

/** One timeline event: a Break, a call hold, a tamper event, a Stand-up note and the like. */
export const PomodoroEvent = z.object({
  clientId: z.string(),
  device: z.string(),
  at: z.string(),
  type: z.string(),
  detail: z.string(),
});

export type PomodoroEvent = z.infer<typeof PomodoroEvent>;

const MINUTE_MS = 60_000;

/** The whole minutes from one instant to another. */
export const elapsedMinutes = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / MINUTE_MS);

/** "Call hold" from `call-hold`, "Tamper app killed" from `tamper-app-killed`. */
export function eventName(type: string) {
  const words = type.replaceAll("-", " ");

  return words.charAt(0).toUpperCase() + words.slice(1);
}
