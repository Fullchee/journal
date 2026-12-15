import { authorizeWriter } from "@worker/lib/auth";
import { factsOf, habitsDone, type Habit } from "@/core";
import { writeProse } from "@worker/lib/session-brief-prose";
import { readReschedules } from "@worker/lib/habit-reschedules";
import { readHabits, readNotes, readRecords } from "@worker/lib/habit-records";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import { EVERY_DAY, readSignalDays } from "@worker/lib/period-reads";

// Each record of the `habits`, oldest first.
function recordsOf<Value>(byDate: Record<string, Record<string, Value>>, habits: Habit[]) {
  const found: { habit: Habit; date: string; record: Value }[] = [];

  for (const [date, byHabit] of Object.entries(byDate))
    for (const habit of habits) {
      const record = byHabit[habit.id];

      if (record !== undefined) found.push({ habit, date, record });
    }

  return found.toSorted((a, b) => a.date.localeCompare(b.date));
}

/** Nothing here is stored: a brief is private material. */
export async function onRequestGet({ request, env }: PagesContext) {
  const viewer = await authorizeWriter(request, env);

  if (viewer instanceof Response) return viewer;
  const start = new URL(request.url).searchParams.get("start") ?? "";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start)))
    return json({ error: "invalid start date" }, 400);
  const now = new Date();

  const [{ checkIns, sleep }, habits, records, reschedules, notes] = await Promise.all([
    readSignalDays(env, { from: start, to: EVERY_DAY.to }, ["checkIns", "sleep"]),
    readHabits(env),
    readRecords(env, start, now),
    readReschedules(env),
    readNotes(env, start),
  ]);

  // Active only, as on Today: a backlogged One-off is not overdue.
  const oneOffs = habits.filter(({ target, active }) => target.type === "once" && active);

  const facts = factsOf(start, now, {
    checkIns,
    sleep: sleep.map(({ date, durationMin, sleepScore }) => ({ date, durationMin, sleepScore })),
    habitsDone: habitsDone(habits, records, start, "9999-12-31"),
    oneOffs: {
      habits: oneOffs.map(({ id, name, startDate }) => ({ id, name, startDate })),
      // Every answer, however old: an answer before the window still closes a One-off.
      checks: recordsOf(records.counts, oneOffs).map(({ habit, date, record }) => ({
        habit: habit.id,
        date,
        count: record,
      })),
      reschedules,
    },
    skips: recordsOf(records.skips, habits).map(({ habit, date, record }) => ({
      name: habit.name,
      date,
      ...record,
    })),
    notes: recordsOf(notes, habits).flatMap(({ habit, date, record }) =>
      record.map((note) => ({ name: habit.name, date, note })),
    ),
  });

  // The prose reads Check-ins; One-offs alone are listed as facts.

  return json({ facts, prose: facts.rows.length === 0 ? null : await writeProse(env.AI, facts) });
}
