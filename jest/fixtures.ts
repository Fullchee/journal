// Typed fixtures for app tests: each factory returns a valid row and takes the fields a test cares about.
import {
  torontoDay,
  type CheckIn,
  type Circle,
  type Connection,
  type Habit,
  type TimedHabit,
} from "@/core";
import { makeCheckIn } from "@/core/__tests__/helpers/check-in";
import { makeConnection } from "@/core/__tests__/helpers/connection";
import { makeHabit, makeTimedHabit } from "@/core/__tests__/helpers/habit";
import { emptyRecords } from "@/core/__tests__/helpers/records";

import type { HabitsBody } from "@/lib/data/habits";
import type { StreakHistory } from "@/lib/data/streaks";

const WALK = { id: "walk", name: "Walk", startDate: "2026-01-01" };

export const habit = (over: Partial<Habit> = {}): Habit => makeHabit({ ...WALK, ...over });

export const timedHabit = (over: Partial<TimedHabit> = {}): TimedHabit =>
  makeTimedHabit({ ...WALK, ...over });

// The score is spread in with `over`, not passed to makeCheckIn, so the zone stays Sun unless a test sets it.
export const checkIn = (over: Partial<CheckIn> = {}): CheckIn => ({
  ...makeCheckIn({ checkedInAt: new Date().toISOString() }),
  ...over,
});

const daysAgo = (days: number) => {
  const at = new Date();

  at.setDate(at.getDate() - days);

  return at;
};

export const connection = (over: Partial<Connection> = {}): Connection =>
  makeConnection({
    id: 3,
    name: "Mom",
    circles: ["Family"],
    cadenceDays: 7,
    lastContactedOn: torontoDay(daysAgo(30)),
    ...over,
  });

export const circle = (over: Partial<Circle> = {}): Circle => ({
  id: 1,
  name: "Boat 2020",
  habitId: null,
  followsFrom: null,
  members: [],
  ...over,
});

/** GET /api/habits with `since`: the Habits and their recent records, none logged unless a test passes some. */
export const habitsBody = (habits: Habit[], over: Partial<HabitsBody> = {}): HabitsBody => ({
  habits,
  counts: {},
  durations: {},
  skips: {},
  ...over,
});

/** GET /api/streaks: every Habit's history, empty unless a test passes the records it checks. */
export const streaksBody = (over: Partial<StreakHistory> = {}): StreakHistory => ({
  ...emptyRecords(),
  notes: {},
  ...over,
});
