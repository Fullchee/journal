import { ActivityRow, BriefSleepNight, isoAt, shiftDay, type CloseGoal } from "@/core";
import { readCheckIns } from "@worker/lib/check-in-store";
import type { Env } from "@worker/lib/env";
import { readHabitsDone } from "@worker/lib/habits-done";
import * as z from "zod/mini";

/**
 * Every Goal in the tree active by day `asOf`, children included, with the Habits that serve it.
 * `since` is a month or a day; a Goal picked for next year waits until its month.
 */
export async function readActiveGoals(env: Env, asOf: string): Promise<CloseGoal[]> {
  const [goals, links] = await Promise.all([
    env.DB.prepare(
      "SELECT id, title, why FROM goals WHERE state = 'active' AND (since IS NULL OR substr(since, 1, 7) <= ?) ORDER BY title",
    )
      .bind(asOf.slice(0, 7))
      .all<{ id: number; title: string; why: string }>(),
    env.DB.prepare(
      "SELECT gh.goal_id AS goalId, h.name AS name FROM goal_habits gh JOIN habits h ON h.id = gh.habit_id ORDER BY h.name",
    )
      .bind()
      .all<{ goalId: number; name: string }>(),
  ]);

  return goals.results.map(({ id, title, why }) => ({
    id,
    title,
    why,
    habits: links.results.filter((l) => l.goalId === id).map((l) => l.name),
  }));
}

const SleepNight = z.extend(BriefSleepNight, { sleepStart: z.string(), sleepEnd: z.string() });

/** A Day's screen-on minutes, summed across devices. */
const ScreenTimeDay = z.object({ day: z.string(), minutes: z.number() });

interface DayRange {
  from: string;
  to: string;
}

/** Every Day a Signal table holds; its last Day stops short of 9999-12-31, whose next midnight no ISO string holds. */
export const EVERY_DAY: DayRange = { from: "0001-01-01", to: "9999-12-30" };

async function readDays<Row>(
  env: Env,
  sql: string,
  { from, to }: DayRange,
  Row: z.ZodMiniType<Row>,
) {
  const { results } = await env.DB.prepare(sql).bind(from, to).all();

  return z.array(Row).parse(results);
}

const readers = {
  sleep: (env: Env, range: DayRange) =>
    readDays(
      env,
      "SELECT date, sleep_start AS sleepStart, sleep_end AS sleepEnd, duration_min AS durationMin, sleep_score AS sleepScore FROM sleep WHERE date BETWEEN ? AND ? ORDER BY date",
      range,
      SleepNight,
    ),
  activity: (env: Env, range: DayRange) =>
    readDays(
      env,
      "SELECT date, steps, moderate_min AS moderateMin, vigorous_min AS vigorousMin, resting_hr AS restingHr, avg_stress AS avgStress FROM activity WHERE date BETWEEN ? AND ? ORDER BY date",
      range,
      ActivityRow,
    ),
  screenTime: (env: Env, range: DayRange) =>
    readDays(
      env,
      "SELECT day, SUM(minutes) AS minutes FROM screen_time WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day",
      range,
      ScreenTimeDay,
    ),
  // A Check-in's Day is its Toronto Day (ADR 0013), so the read runs from Toronto midnight to Toronto midnight.
  checkIns: (env: Env, { from, to }: DayRange) =>
    readCheckIns(
      env,
      "WHERE checked_in_at >= ? AND checked_in_at < ?",
      isoAt(from),
      isoAt(shiftDay(to, 1)),
    ),
};

type SignalDays = { [Kind in keyof typeof readers]: Awaited<ReturnType<(typeof readers)[Kind]>> };

/**
 * The `signals` asked for on each Day from `from` to `to`, inclusive: Signal Days oldest first, Check-ins newest first.
 * Only those are read, so a caller that needs one table reads one.
 */
export async function readSignalDays<Kind extends keyof SignalDays>(
  env: Env,
  range: DayRange,
  signals: readonly Kind[],
): Promise<Pick<SignalDays, Kind>> {
  const read = await Promise.all(
    signals.map(async (signal) => [signal, await readers[signal](env, range)] as const),
  );

  // SAFETY: `read` holds one entry for each Kind in `signals`, read by that Kind's reader.
  return Object.fromEntries(read) as Pick<SignalDays, Kind>;
}

/** The Signals a Weekly review or a close reads from `from` to `to`, inclusive, with the Habits done. */
export async function readSignals(env: Env, from: string, to: string) {
  const [signals, habitsDone] = await Promise.all([
    readSignalDays(env, { from, to }, ["checkIns", "sleep", "activity"]),
    readHabitsDone(env, from, to),
  ]);

  return {
    checkIns: signals.checkIns,
    sleep: signals.sleep.map(({ date, durationMin, sleepScore }) => ({
      date,
      durationMin,
      sleepScore,
    })),
    activity: signals.activity,
    habitsDone,
  };
}
