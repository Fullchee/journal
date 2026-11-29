// Typed fixtures for app tests: each factory returns a valid row and takes the fields a test cares about.
import { torontoDay, type CheckIn, type Connection, type Habit, type TimedHabit } from "@/core";
import { makeCheckIn } from "@/core/__tests__/helpers/check-in";
import { makeConnection } from "@/core/__tests__/helpers/connection";
import { makeHabit, makeTimedHabit } from "@/core/__tests__/helpers/habit";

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
