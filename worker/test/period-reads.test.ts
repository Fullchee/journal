import assert from "node:assert/strict";
import { EVERY_DAY, readSignalDays } from "@worker/lib/period-reads";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";

const WEEK = { from: "2026-11-02", to: "2026-11-08" };

test("a Signal Day comes back whole, oldest first, from the first Day to the last inclusive", async () => {
  const env = makeEnv();
  await sql(
    env,
    "INSERT INTO sleep (date, sleep_start, sleep_end, duration_min, sleep_score) VALUES ('2026-11-08', '2026-11-07T23:00', '2026-11-08T07:00', 480, NULL), ('2026-11-02', '2026-11-01T22:00', '2026-11-02T06:00', 470, 81), ('2026-11-09', 'a', 'b', 300, 40), ('2026-11-01', 'a', 'b', 300, 40)",
  );
  await sql(
    env,
    "INSERT INTO activity (date, steps, moderate_min, vigorous_min, resting_hr, avg_stress) VALUES ('2026-11-04', 9000, 30, 10, 58, 22), ('2026-11-03', 4000, NULL, NULL, NULL, NULL), ('2026-11-09', 100, 1, 1, 1, 1)",
  );

  const { sleep, activity } = await readSignalDays(env, WEEK, ["sleep", "activity"]);

  assert.deepEqual(sleep, [
    {
      date: "2026-11-02",
      sleepStart: "2026-11-01T22:00",
      sleepEnd: "2026-11-02T06:00",
      durationMin: 470,
      sleepScore: 81,
    },
    {
      date: "2026-11-08",
      sleepStart: "2026-11-07T23:00",
      sleepEnd: "2026-11-08T07:00",
      durationMin: 480,
      sleepScore: null,
    },
  ]);
  assert.deepEqual(activity, [
    {
      date: "2026-11-03",
      steps: 4000,
      moderateMin: null,
      vigorousMin: null,
      restingHr: null,
      avgStress: null,
    },
    {
      date: "2026-11-04",
      steps: 9000,
      moderateMin: 30,
      vigorousMin: 10,
      restingHr: 58,
      avgStress: 22,
    },
  ]);
});

test("a Screen time Day sums every device", async () => {
  const env = makeEnv();
  await sql(
    env,
    "INSERT INTO screen_time (device, day, minutes) VALUES ('pixel', '2026-11-03', 90), ('mac', '2026-11-03', 30), ('pixel', '2026-11-02', 10), ('pixel', '2026-11-09', 500)",
  );

  const { screenTime } = await readSignalDays(env, WEEK, ["screenTime"]);

  assert.deepEqual(screenTime, [
    { day: "2026-11-02", minutes: 10 },
    { day: "2026-11-03", minutes: 120 },
  ]);
});

test("Check-ins come from Toronto midnight on the first Day to Toronto midnight after the last", async () => {
  const env = makeEnv();
  // Toronto is UTC-5 in November: 05:00Z is midnight there.
  await sql(
    env,
    "INSERT INTO check_ins (checked_in_at, zone, score, note) VALUES ('2026-11-02T04:59:00Z', 'Sun', 8, 'Sunday before'), ('2026-11-02T05:00:00Z', 'Sun', 8, 'first minute'), ('2026-11-09T04:59:00Z', 'Rain', 3, 'last minute'), ('2026-11-09T05:00:00Z', 'Rain', 3, 'Monday after')",
  );

  const { checkIns } = await readSignalDays(env, WEEK, ["checkIns"]);

  assert.deepEqual(
    checkIns.map(({ note }) => note),
    ["last minute", "first minute"],
  );
});

test("only the Signals asked for are read", async () => {
  const signals = await readSignalDays(makeEnv(), EVERY_DAY, ["sleep"]);

  assert.deepEqual(Object.keys(signals), ["sleep"]);
});
