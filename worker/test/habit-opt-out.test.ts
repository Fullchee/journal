import assert from "node:assert/strict";
import { Counts, Habit } from "@/core";
import { onRequestGet, onRequestPost } from "@worker/api/habits";
import { onRequestGet as getStreaks } from "@worker/api/streaks";
import type { Env, Json } from "@worker/lib/env";
import { readHabitsDone } from "@worker/lib/habits-done";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { freezeEachTestAt } from "@worker/test/helpers/clock";
import { makeEnv } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

// A Saturday; 15:00 UTC is 10:00 in Toronto, an hour after practice starts.
const SATURDAY = "2026-11-14";
const LAST_SATURDAY = "2026-11-07";

freezeEachTestAt(SATURDAY, "15:00");

const HabitsBody = z.object({ habits: z.array(Habit) });

const read = (env: Env) =>
  expectJson(
    call(onRequestGet, env, "GET /api/habits?view=tracker&since=2026-11-01"),
    200,
    HabitsBody,
  );

const PRACTICE = {
  type: "habit",
  name: "Dragon boat",
  startDate: "2026-11-01",
  target: { type: "days", count: 7, days: [6] },
  alarm: { time: "09:00", kind: "alarm", sound: "default" },
  optOutFrom: "2026-11-01",
};

const TIMED = { ...PRACTICE, record: "duration", targetMinutes: 60, usualMinutes: 120 };

const create = async (env: Env, body: Json) => {
  const created = call(onRequestPost, env, "POST /api/habits", { body });

  return (await expectJson(created, 201, z.object({ id: z.string() }))).id;
};

const habitOf = async (env: Env, id: string) =>
  (await read(env)).habits.find((habit) => habit.id === id);

test("an Opt-out Duration Habit saves its usual length", async () => {
  const env = makeEnv();
  const habit = await habitOf(env, await create(env, TIMED));
  assert.deepEqual([habit?.optOutFrom, habit?.usualMinutes], ["2026-11-01", 120]);
});

test("an Opt-out Duration Habit needs a usual length", async () => {
  const res = await call(onRequestPost, makeEnv(), "POST /api/habits", {
    body: { ...TIMED, usualMinutes: null },
  });

  assert.equal(res.status, 400);
});

test("a Habit that can't be Opt-out saves without it, and a Habit that isn't timed drops its usual length", async () => {
  const env = makeEnv();

  const id = await create(env, {
    ...PRACTICE,
    usualMinutes: 30,
    target: { type: "weekly", count: 2, days: [] },
  });

  const habit = await habitOf(env, id);
  assert.deepEqual([habit?.optOutFrom, habit?.usualMinutes], [null, null]);
});

test("a counted check day is stored as done, for Streaks and the period close too", async () => {
  const env = makeEnv();
  const id = await create(env, PRACTICE);

  const streaks = call(getStreaks, env, "GET /api/streaks");
  const { counts } = await expectJson(streaks, 200, z.object({ counts: Counts }));

  assert.deepEqual([counts[LAST_SATURDAY]?.[id], counts[SATURDAY]?.[id]], [1, 1]);
  assert.deepEqual(
    (await readHabitsDone(env, LAST_SATURDAY))
      .filter(({ name }) => name === "Dragon boat")
      .map(({ date }) => date),
    [LAST_SATURDAY, SATURDAY],
  );
});
