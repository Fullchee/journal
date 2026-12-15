import assert from "node:assert/strict";
import { onRequestGet } from "@worker/api/weekly-review";
import type { Env } from "@worker/lib/env";
import { call } from "@worker/test/helpers/api";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const PROSE = JSON.stringify({
  summary: "A steady week.",
  directions: [{ goal: "Move every day", movement: "walked most mornings" }],
});

/** A database with only the Goals a test adds, and a model that answers `reply`. */
async function envWith(
  reply: () => Promise<{ response?: string }> = () => Promise.resolve({ response: PROSE }),
) {
  const env = makeEnv();
  await sql(env, "DELETE FROM goal_habits");
  await sql(env, "DELETE FROM goals");
  env.AI = { run: reply };

  return env;
}

async function seedWeek(env: Env) {
  await sql(
    env,
    "INSERT INTO check_ins (checked_in_at, zone, score, note) VALUES ('2026-11-09T04:30:00Z', 'Rain', 3, 'late Sunday'), ('2026-11-09T05:30:00Z', 'Sun', 8, 'next Monday'), ('2026-11-02T04:30:00Z', 'Sun', 8, 'previous Sunday')",
  );
  await sql(
    env,
    "INSERT INTO sleep (date, sleep_start, sleep_end, duration_min, sleep_score) VALUES ('2026-11-03', 'a', 'b', 420, 80), ('2026-11-10', 'a', 'b', 300, 40)",
  );
  await sql(
    env,
    "INSERT INTO activity (date, steps) VALUES ('2026-11-04', 9000), ('2026-11-01', 100)",
  );
  await sql(
    env,
    "INSERT INTO habit_checks (date, habit, count) VALUES ('2026-11-05', 'sit', 1), ('2026-11-06', 'sit', -1), ('2026-11-09', 'sit', 1)",
  );
}

interface FlatDay {
  day: string;
  checkIns: { note: string }[];
  sleep: unknown;
  activity: unknown;
  habits: string[];
}

const flat = (days: FlatDay[]) =>
  days.flatMap(({ day, checkIns, sleep, activity, habits }) => [
    ...checkIns.map((c) => `${day} check-in ${c.note}`),
    ...(sleep === null ? [] : [`${day} sleep`]),
    ...(activity === null ? [] : [`${day} activity`]),
    ...habits.map((h) => `${day} habit ${h}`),
  ]);

test("the weekly review needs sign-in, and a stranger gets none", async () => {
  const env = await envWith();

  const signedOut = await call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45", {
    email: null,
  });

  const stranger = await call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45", {
    email: STRANGER,
  });

  assert.equal(signedOut.status, 401);
  assert.equal(stranger.status, 403);
});

for (const week of ["soon", "2026-45", "2027-W53", "2026-W00"])
  test(`a bad week ${week} is a 400`, async () => {
    const res = await call(
      onRequestGet,
      await envWith(),
      `GET /api/weekly-review?week=${encodeURIComponent(week)}`,
    );

    assert.equal(res.status, 400);
  });

test("it returns only that week's rows, by Toronto day, and the saved retro", async () => {
  const env = await envWith();
  await seedWeek(env);
  await sql(
    env,
    "INSERT INTO reflections (period_kind, period, body) VALUES ('week', '2026-W45', 'Saved'), ('week', '2026-W44', 'Older')",
  );

  const body = await expectJson(call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"));

  assert.deepEqual(flat(body.days), [
    "2026-11-03 sleep",
    "2026-11-04 activity",
    "2026-11-05 habit Bedtime meditation (15 min)",
    "2026-11-08 check-in late Sunday",
  ]);
  assert.equal(body.days.length, 7);
  assert.deepEqual(body.existing, { id: 1, body: "Saved" });
});

test("a night shows its length and score only", async () => {
  const env = await envWith();
  await seedWeek(env);

  const { days } = await expectJson(
    call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"),
  );

  assert.deepEqual(days[1].sleep, { date: "2026-11-03", durationMin: 420, sleepScore: 80 });
});

test("a work Reflection for the week never shows as the saved retro", async () => {
  const env = await envWith();
  await sql(
    env,
    "INSERT INTO reflections (track, period_kind, period, body) VALUES ('work', 'week', '2026-W45', 'Shipped DEV-N')",
  );

  assert.equal(
    (await expectJson(call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"))).existing,
    null,
  );
});

test("a good duration Habit is done only on a Day its minutes reach the target", async () => {
  const env = await envWith();
  await sql(env, "UPDATE habits SET record = 'duration', target_minutes = 15 WHERE id = 'sit'");
  await sql(
    env,
    "INSERT INTO habit_durations (habit, date, start_time, minutes) VALUES ('sit', '2026-11-04', '08:00', 10), ('sit', '2026-11-05', '08:00', 15)",
  );

  const body = await expectJson(call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"));

  assert.deepEqual(flat(body.days), ["2026-11-05 habit Bedtime meditation (15 min)"]);
});

test("it drafts one Directions bullet per active Goal with the model's movement", async () => {
  const env = await envWith();
  await sql(
    env,
    "INSERT INTO goals (id, title, why, state) VALUES (1, 'Move every day', 'Energy', 'active'), (2, 'Old goal', '', 'retired'), (3, 'Done goal', '', 'achieved')",
  );
  await sql(env, "INSERT INTO goal_habits (goal_id, habit_id) VALUES (1, 'sit')");

  const body = await expectJson(call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"));

  assert.deepEqual(body.goals, [
    { id: 1, title: "Move every day", why: "Energy", habits: ["Bedtime meditation (15 min)"] },
  ]);
  assert.equal(body.drafted, true);
  assert.equal(body.existing, null);
  assert.match(body.draft, /^- \*\*Move every day\*\*: Energy; walked most mornings$/m);
  assert.doesNotMatch(body.draft, /Old goal|Done goal/);
});

for (const [name, reply] of [
  ["throws", () => Promise.reject(new Error("down"))],
  ["answers bad JSON", () => Promise.resolve({ response: "not json" })],
] as const)
  test(`when the AI ${name}, the data still shows with a skeleton draft`, async () => {
    const env = await envWith(reply);
    await seedWeek(env);

    const body = await expectJson(call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"));

    assert.equal(body.drafted, false);
    assert.equal(flat(body.days).length, 4);
    assert.match(
      body.draft,
      /## Directions[\s\S]*Anything this week the Check-ins didn't capture\?\n$/,
    );
  });

test("an empty week with no Goals never calls the AI", async () => {
  const env = await envWith(() => assert.fail("AI must not run"));

  const body = await expectJson(call(onRequestGet, env, "GET /api/weekly-review?week=2026-W45"));

  assert.equal(body.drafted, false);
  assert.doesNotMatch(body.draft, /Signals/);
});
