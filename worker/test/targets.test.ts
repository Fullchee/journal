import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TargetsBody } from "@/core";
import { onRequestGet } from "@worker/api/targets";
import { onRequestDelete, onRequestPut } from "@worker/api/targets/goal";
import { onRequestPost } from "@worker/api/targets/review";
import { onRequestDelete as deleteNote } from "@worker/api/notes";
import type { Env, Json } from "@worker/lib/env";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { freezeDate, freezeEachTestAt } from "@worker/test/helpers/clock";
import { rows, sql } from "@worker/test/helpers/d1";
import { apiRequest, makeEnv, OWNER, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

// A Thursday: the week is 9 to 15 Nov.
freezeEachTestAt("2026-11-12", "15:00");

const put = (env: Env, goalId: string, body: Json, email: string | null = OWNER) =>
  call(onRequestPut, env, `PUT /api/targets/${goalId}`, { body, email, params: { goalId } });

// The seeded Goal 1 holds the Target these remove and answer.
const remove = (env: Env, email: string | null = OWNER) =>
  call(onRequestDelete, env, "DELETE /api/targets/1", { email, params: { goalId: "1" } });

const answer = (env: Env, body: Json, email: string | null = OWNER) =>
  call(onRequestPost, env, "POST /api/targets/1/review", { body, email, params: { goalId: "1" } });

const WEEKLY = { measure: "minutes", number: 150, direction: "minimum", period: "week" };

async function seedCardio(env: Env) {
  await sql(env, "INSERT INTO goals (id, title) VALUES (20, 'Cardio')");
  await sql(
    env,
    "INSERT INTO habits (id, name, record, target_minutes) VALUES ('run', 'Run', 'duration', 30)",
  );
  await sql(env, "INSERT INTO goal_habits (goal_id, habit_id) VALUES (20, 'run')");
  await sql(
    env,
    "INSERT INTO habit_durations (habit, date, start_time, minutes) VALUES ('run', '2026-11-10', '07:00', 45), ('run', '2026-11-03', '07:00', 30)",
  );
}

test("PUT sets a Goal's Target and GET shows its progress", async () => {
  const env = makeEnv();
  await seedCardio(env);

  assert.equal((await put(env, "20", WEEKLY)).status, 204);

  const { targets } = await expectJson(
    call(onRequestGet, env, "GET /api/targets?day=2026-11-12"),
    200,
    TargetsBody,
  );

  assert.deepEqual(
    targets.map(({ title, habits, current, previous }) => [
      title,
      habits,
      current.value,
      previous?.value,
    ]),
    [["Cardio", ["run"], 45, 30]],
  );
});

test("GET marks a Pillar Goal's Target with its pillar", async () => {
  const env = makeEnv();
  await sql(
    env,
    "INSERT INTO goals (id, title, pillar) VALUES (21, 'Sleep', 'sleep'), (22, 'Move', NULL)",
  );
  await put(env, "21", { ...WEEKLY, measure: "sleep", number: 420 });
  await put(env, "22", WEEKLY);

  const { targets } = await expectJson(
    call(onRequestGet, env, "GET /api/targets?day=2026-11-12"),
    200,
    TargetsBody,
  );

  assert.deepEqual(
    targets.map(({ title, pillar }) => [title, pillar]),
    [
      ["Sleep", "sleep"],
      ["Move", null],
    ],
  );
});

test("GET reads the Signals a Target measures", async () => {
  const env = makeEnv();
  await sql(
    env,
    "INSERT INTO goals (id, title) VALUES (21, 'Sleep'), (22, 'Move'), (23, 'Screens')",
  );
  await put(env, "21", { ...WEEKLY, measure: "sleep", number: 420 });
  await put(env, "22", { ...WEEKLY, measure: "intensity-minutes" });
  await put(env, "23", { ...WEEKLY, measure: "screen-time", direction: "limit", number: 180 });
  await sql(
    env,
    "INSERT INTO screen_time (device, day, minutes) VALUES ('phone', '2026-11-10', 100), ('laptop', '2026-11-10', 60), ('phone', '2026-11-11', 140)",
  );
  await sql(
    env,
    "INSERT INTO sleep (date, sleep_start, sleep_end, duration_min) VALUES ('2026-11-10', 'a', 'b', 400), ('2026-11-11', 'a', 'b', 440)",
  );
  await sql(
    env,
    "INSERT INTO activity (date, steps, moderate_min, vigorous_min) VALUES ('2026-11-10', 1000, 20, 10)",
  );

  const { targets } = await expectJson(
    call(onRequestGet, env, "GET /api/targets?day=2026-11-12"),
    200,
    TargetsBody,
  );

  assert.deepEqual(
    targets.map(({ goalId, current }) => [goalId, current.value]),
    [
      [21, 420],
      [22, 40],
      [23, 150],
    ],
  );
});

test("a focus time Target sums the Sections' minutes on each Toronto Day", async () => {
  const env = makeEnv();
  await sql(env, "INSERT INTO goals (id, title) VALUES (24, 'Deep work')");
  await put(env, "24", { ...WEEKLY, measure: "focus-time", number: 600 });
  // 23:30 Toronto on Sunday the 8th is Monday in UTC; it counts last week.
  await sql(
    env,
    `INSERT INTO pomodoro_sections (client_id, device, focus_plan_id, label, planned_minutes, started_at, ended_at, outcome)
     VALUES ('a', 'mac', 'p', 'Spec', 25, '2026-11-10T15:00:00.000Z', '2026-11-10T15:25:00.000Z', 'done'),
       ('b', 'mac', 'p', 'Spec', 45, '2026-11-11T15:00:00.000Z', '2026-11-11T15:45:00.000Z', 'missed'),
       ('c', 'mac', 'p', 'Spec', 30, '2026-11-09T04:30:00.000Z', '2026-11-09T05:00:00.000Z', 'done')`,
  );

  const { targets } = await expectJson(
    call(onRequestGet, env, "GET /api/targets?day=2026-11-12"),
    200,
    TargetsBody,
  );

  assert.deepEqual(
    targets.map(({ current, previous }) => [current.value, previous?.value]),
    [[70, 30]],
  );
});

test("PUT keeps a deadline Target's start while its period stays, and restarts it on a new period", async () => {
  const env = makeEnv();
  await seedCardio(env);
  const deadline = { ...WEEKLY, period: "deadline", deadline: "2026-12-31" };

  await put(env, "20", deadline);
  freezeDate(Date.parse("2026-11-20T15:00:00Z"));
  await put(env, "20", { ...deadline, number: 300 });

  assert.deepEqual(await rows(env, "SELECT start, number FROM goal_targets"), [
    { start: "2026-11-12", number: 300 },
  ]);

  await put(env, "20", WEEKLY);

  assert.deepEqual(await rows(env, "SELECT start, deadline FROM goal_targets"), [
    { start: "2026-11-20", deadline: null },
  ]);
});

test("PUT refuses a bad Target, a deadline without a date, or a missing Goal", async () => {
  const env = makeEnv();

  assert.equal((await put(env, "1", { ...WEEKLY, measure: "km" })).status, 400);
  assert.equal((await put(env, "1", { ...WEEKLY, period: "deadline" })).status, 400);
  assert.equal((await put(env, "1", { ...WEEKLY, number: 0 })).status, 400);
  assert.equal((await put(env, "999", WEEKLY)).status, 404);
});

test("DELETE removes the Target and keeps the Goal", async () => {
  const env = makeEnv();
  await put(env, "1", WEEKLY);

  assert.equal((await remove(env)).status, 204);
  assert.equal((await remove(env)).status, 404);
  assert.deepEqual(await rows(env, "SELECT COUNT(*) AS n FROM goals WHERE id = 1"), [{ n: 1 }]);
});

test("deleting a Goal deletes its Target", async () => {
  const env = makeEnv();
  await put(env, "1", WEEKLY);

  await call(deleteNote, env, "DELETE /api/notes/goals/1", {
    params: { type: "goals", id: ["1"] },
  });

  assert.deepEqual(await rows(env, "SELECT COUNT(*) AS n FROM goal_targets"), [{ n: 0 }]);
});

const targetRow = (env: Env) =>
  rows(env, "SELECT number, reviewed_through AS through FROM goal_targets WHERE goal_id = 1");

describe("Weekly review answers", () => {
  test("Keep records the period answered and keeps the number", async () => {
    const env = makeEnv();
    await put(env, "1", WEEKLY);

    assert.equal((await answer(env, { answer: "keep", through: "2026-11-08" })).status, 204);
    assert.deepEqual(await targetRow(env), [{ number: 150, through: "2026-11-08" }]);
  });

  test("Adjust changes the number", async () => {
    const env = makeEnv();
    await put(env, "1", WEEKLY);

    await answer(env, { answer: "adjust", through: "2026-11-08", number: 100 });

    assert.deepEqual(await targetRow(env), [{ number: 100, through: "2026-11-08" }]);
  });

  test("Let go drops the number and keeps the Goal", async () => {
    const env = makeEnv();
    await put(env, "1", WEEKLY);

    await answer(env, { answer: "let-go", through: "2026-11-08" });

    assert.deepEqual(await targetRow(env), [{ number: null, through: "2026-11-08" }]);
  });

  test("Achieved marks the Goal achieved, at a deadline only", async () => {
    const env = makeEnv();
    await put(env, "1", WEEKLY);

    assert.equal((await answer(env, { answer: "achieved", through: "2026-11-08" })).status, 404);

    await put(env, "1", { ...WEEKLY, period: "deadline", deadline: "2026-11-08" });
    await answer(env, { answer: "achieved", through: "2026-11-08" });

    assert.deepEqual(await rows(env, "SELECT state FROM goals WHERE id = 1"), [
      { state: "achieved" },
    ]);
  });

  test("an answer needs a Target and a valid body", async () => {
    const env = makeEnv();

    assert.equal((await answer(env, { answer: "keep", through: "2026-11-08" })).status, 404);
    assert.equal((await answer(env, { answer: "adjust", through: "2026-11-08" })).status, 400);
  });
});

test("GET refuses a malformed day", async () => {
  assert.equal((await call(onRequestGet, makeEnv(), "GET /api/targets?day=today")).status, 400);
});

test("every Target route refuses a stranger", async () => {
  const env = makeEnv();

  assert.equal(
    (await call(onRequestGet, env, "GET /api/targets?day=2026-11-12", { email: STRANGER })).status,
    403,
  );
  assert.equal((await put(env, "1", WEEKLY, STRANGER)).status, 403);
  assert.equal((await remove(env, STRANGER)).status, 403);
  assert.equal((await answer(env, { answer: "keep" }, STRANGER)).status, 403);
});

test("the router sends /api/targets paths to their handlers", async () => {
  const env = makeEnv();

  const send = (method: string, pathname: string, body?: Json) =>
    worker.fetch(apiRequest(method, `https://x${pathname}`, { email: OWNER, body }), env);

  assert.equal((await send("PUT", "/api/targets/1", WEEKLY)).status, 204);
  assert.equal((await send("GET", "/api/targets?day=2026-11-12")).status, 200);
  assert.equal(
    (await send("POST", "/api/targets/1/review", { answer: "keep", through: "2026-11-08" })).status,
    204,
  );
});

test("the migration carries the sleep and activity guidelines into their Pillar Goals' Targets", () => {
  const dir = path.join(__dirname, "../migrations");
  const migration = "0006_goal_targets.sql";

  const earlier = readdirSync(dir)
    .filter((file) => file < migration)
    .toSorted((a, b) => a.localeCompare(b));

  const db = new DatabaseSync(":memory:");

  for (const file of earlier) db.exec(readFileSync(path.join(dir, file), "utf8"));
  db.exec(
    "INSERT INTO goals (id, title, pillar) VALUES (1, 'Sleep well', 'sleep'), (2, 'Move', 'activity'), (3, 'Calm', 'stress')",
  );
  db.exec(readFileSync(path.join(dir, migration), "utf8"));

  // Copied into the test realm: node:sqlite builds rows in the outer one, which fail strict deepEqual.
  const stored = db
    .prepare(
      "SELECT goal_id, measure, number, direction, period FROM goal_targets ORDER BY goal_id",
    )
    .all();

  const rows = Array.from(stored, (row) => ({ ...row }));

  assert.deepEqual(rows, [
    { goal_id: 1, measure: "sleep", number: 420, direction: "minimum", period: "week" },
    {
      goal_id: 2,
      measure: "intensity-minutes",
      number: 150,
      direction: "minimum",
      period: "week",
    },
  ]);
});
