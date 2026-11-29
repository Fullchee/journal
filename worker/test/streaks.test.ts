import assert from "node:assert/strict";
import { Counts, DayNotes, MISSED, RestPeriod, Skips } from "@/core";
import { onRequestPost as postHabits } from "@worker/api/habits";
import { onRequestGet, onRequestPost } from "@worker/api/streaks";
import type { Env } from "@worker/lib/env";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { freezeEachTestAt } from "@worker/test/helpers/clock";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

// 15:00 UTC is 10:00 in Toronto.
const TODAY = "2026-11-10";

freezeEachTestAt(TODAY, "15:00");

const Body = z.object({
  counts: Counts,
  skips: Skips,
  restPeriods: z.array(RestPeriod),
  notes: DayNotes,
});

const restPeriodsOf = async (env: Env) =>
  (await expectJson(call(onRequestGet, env, "GET /api/streaks"), 200, Body)).restPeriods;

test("GET returns every Habit's full history and the Rest periods", async () => {
  const env = makeEnv();

  const check = (date: string, count: number, cause?: string) =>
    call(postHabits, env, "POST /api/habits", {
      body: {
        type: "check",
        date,
        habit: "up",
        on: true,
        count,
        ...(cause !== undefined && { cause }),
      },
    });

  await check("2020-01-01", 1);
  await check("2026-11-09", MISSED, "outside");
  await call(onRequestPost, env, "POST /api/streaks", { body: { type: "start-rest", days: 3 } });

  const body = await expectJson(call(onRequestGet, env, "GET /api/streaks"), 200, Body);

  assert.equal(body.counts["2020-01-01"]?.["up"], 1);
  assert.equal(body.skips["2026-11-09"]?.["up"]?.cause, "outside");
  assert.deepEqual(body.restPeriods, [{ start: TODAY, end: "2026-11-12" }]);
  assert.deepEqual(body.notes, {});
});

test("a stranger gets a 403 for Streaks and can't start Rest mode", async () => {
  const env = makeEnv();

  assert.equal(
    (await call(onRequestGet, env, "GET /api/streaks", { email: STRANGER })).status,
    403,
  );
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/streaks", {
        body: { type: "start-rest", days: 3 },
        email: STRANGER,
      })
    ).status,
    403,
  );
});

test("Rest mode runs 1 to 30 days from today", async () => {
  const env = makeEnv();

  assert.equal(
    (await call(onRequestPost, env, "POST /api/streaks", { body: { type: "start-rest", days: 0 } }))
      .status,
    400,
  );
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/streaks", {
        body: { type: "start-rest", days: 31 },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/streaks", {
        body: { type: "start-rest", days: 30 },
      })
    ).status,
    204,
  );
  assert.deepEqual(await restPeriodsOf(env), [{ start: TODAY, end: "2026-12-09" }]);
});

test("a second Rest mode can't start while one runs", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/streaks", { body: { type: "start-rest", days: 1 } });

  assert.equal(
    (await call(onRequestPost, env, "POST /api/streaks", { body: { type: "start-rest", days: 5 } }))
      .status,
    400,
  );
});

test("ending Rest mode the day it started removes it", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/streaks", { body: { type: "start-rest", days: 5 } });

  assert.equal(
    (await call(onRequestPost, env, "POST /api/streaks", { body: { type: "end-rest" } })).status,
    204,
  );
  assert.deepEqual(await restPeriodsOf(env), []);
});

test("ending Rest mode early keeps the days up to yesterday", async () => {
  const env = makeEnv();
  await sql(
    env,
    "INSERT INTO rest_periods (start_date, end_date) VALUES ('2026-11-07', '2026-11-20')",
  );

  assert.equal(
    (await call(onRequestPost, env, "POST /api/streaks", { body: { type: "end-rest" } })).status,
    204,
  );
  assert.deepEqual(await restPeriodsOf(env), [{ start: "2026-11-07", end: "2026-11-09" }]);
  assert.equal(
    (await call(onRequestPost, env, "POST /api/streaks", { body: { type: "start-rest", days: 2 } }))
      .status,
    204,
  );
});

test("ending Rest mode when none runs is refused", async () => {
  assert.equal(
    (await call(onRequestPost, makeEnv(), "POST /api/streaks", { body: { type: "end-rest" } }))
      .status,
    400,
  );
});
