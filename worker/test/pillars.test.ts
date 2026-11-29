import assert from "node:assert/strict";
import { PillarBarsBody, type PillarBar } from "@/core";
import { onRequestGet } from "@worker/api/pillars";
import type { Env } from "@worker/lib/env";
import { call } from "@worker/test/helpers/api";
import { freezeEachTestAt } from "@worker/test/helpers/clock";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

freezeEachTestAt("2026-11-16", "15:00");

// The window is 9 to 15 Nov.
const END = "2026-11-15";

const WEEK = ["09", "10", "11", "12", "13", "14", "15"].map((d) => `2026-11-${d}`);

async function seedPillars(env: Env) {
  await sql(
    env,
    "INSERT INTO goals (title, pillar) VALUES ('Restorative sleep', 'sleep'), ('Physical activity', 'activity'), ('Social connection', 'connection'), ('Stress management', 'stress')",
  );

  for (const day of WEEK) {
    await sql(
      env,
      "INSERT INTO sleep (date, sleep_start, sleep_end, duration_min) VALUES (?, 'a', 'b', 450)",
      day,
    );
    await sql(
      env,
      "INSERT INTO activity (date, steps, moderate_min, vigorous_min) VALUES (?, 5000, 30, 0)",
      day,
    );
  }

  // Two workouts on one Day count once; another Habit's entries never count.
  await sql(
    env,
    "INSERT INTO habits (id, name, record) VALUES ('lift', 'Lift', 'duration'), ('walk', 'Walk', 'duration')",
  );
  await sql(
    env,
    "INSERT INTO habit_durations (habit, date, start_time, minutes) VALUES ('lift', '2026-11-10', '07:00', 60), ('lift', '2026-11-10', '18:00', 30), ('lift', '2026-11-13', '07:00', 45), ('walk', '2026-11-11', '07:00', 30)",
  );
  await sql(env, "INSERT INTO interactions (day, kind) VALUES ('2026-11-12', 'in-person')");
}

const shown = (bar: PillarBar) => (bar.state === "scored" ? bar.value : bar.message);

test("GET scores each pillar Goal from the window's rows", async () => {
  const env = { ...makeEnv(), HEVY_HABIT: "lift" };
  await seedPillars(env);

  const { bars } = await expectJson(
    call(onRequestGet, env, `GET /api/pillars?end=${END}`),
    200,
    PillarBarsBody,
  );

  assert.deepEqual(
    bars.map((bar) => [bar.pillar, bar.state, shown(bar)]),
    [
      ["sleep", "scored", "7 h 30 m a night"],
      ["activity", "scored", "210 of 150 min · 2 of 2 strength days"],
      ["connection", "scored", "In person on 1 day"],
      ["stress", "none", "Link a Habit to see this"],
    ],
  );
});

test("GET counts no strength Days when no Habit logs Hevy", async () => {
  const env = makeEnv();
  await seedPillars(env);

  const { bars } = await expectJson(
    call(onRequestGet, env, `GET /api/pillars?end=${END}`),
    200,
    PillarBarsBody,
  );

  assert.match(
    bars
      .filter(({ pillar }) => pillar === "activity")
      .map((bar) => shown(bar))
      .join(""),
    /0 of 2 strength days/,
  );
});

test("each pillar belongs to at most one Goal and is one of the six", async () => {
  const env = makeEnv();
  await sql(env, "INSERT INTO goals (title, pillar) VALUES ('Nutrition', 'nutrition')");

  await assert.rejects(sql(env, "INSERT INTO goals (title, pillar) VALUES ('Food', 'nutrition')"));
  await assert.rejects(sql(env, "INSERT INTO goals (title, pillar) VALUES ('Fun', 'fun')"));
});

test("GET refuses a missing or malformed end", async () => {
  const response = await call(onRequestGet, makeEnv(), "GET /api/pillars?end=yesterday");

  assert.equal(response.status, 400);
});

test("GET refuses a stranger", async () => {
  const response = await call(onRequestGet, makeEnv(), `GET /api/pillars?end=${END}`, {
    email: STRANGER,
  });

  assert.equal(response.status, 403);
});
