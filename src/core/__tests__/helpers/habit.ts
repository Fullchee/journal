import type { Habit, Target, TimedHabit } from "@/core/habits-view";

/**
 * A tracked daily good Habit with every field filled, so a test overrides only what it checks.
 * The app and ui fixtures build on it, so a new Habit field is added here once.
 */
export const makeHabit = (over: Partial<Habit> = {}): Habit => ({
  id: "up",
  name: "Up",
  description: "",
  usualWhen: "",
  places: [],
  kind: "good",
  trees: [],
  treeAskFrom: null,
  priority: "normal",
  active: true,
  autoLogged: false,
  optOutFrom: null,
  usualMinutes: null,
  startDate: "",
  cueType: "",
  stackedAfter: null,
  record: "check",
  targetMinutes: null,
  goals: [],
  alarm: null,
  seasons: [],
  seasonQuietUntil: null,
  tinyVersion: "",
  target: { type: "daily", count: 7, days: [] },
  ...over,
});

/** Targets by Frequency, so a test names the type and the count it checks. */
export const target = {
  daily: (): Target => ({ type: "daily", count: 7, days: [] }),
  weekly: (count: number): Target => ({ type: "weekly", count, days: [] }),
  monthly: (count: number): Target => ({ type: "monthly", count, days: [] }),
  interval: (count: number): Target => ({ type: "interval", count, days: [] }),
  once: (): Target => ({ type: "once", count: 1, days: [] }),
};

/** A Timed Habit: logged as Duration entries against `targetMinutes`. */
export const makeTimedHabit = (over: Partial<TimedHabit> = {}): TimedHabit => ({
  ...makeHabit(over),
  targetMinutes: 30,
  ...over,
  record: "duration",
});
