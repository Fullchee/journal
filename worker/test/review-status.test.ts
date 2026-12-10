import assert from "node:assert/strict";
import { onRequestGet } from "@worker/api/review-status";
import { call } from "@worker/test/helpers/api";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";
import * as z from "zod/mini";

const Done = z.object({ done: z.array(z.string()) });

async function envWithReviews() {
  const env = makeEnv();
  await env.DB.exec(`
    INSERT INTO evening_reviews (date) VALUES ('2026-12-09'), ('2026-12-10');
    INSERT INTO reflections (period_kind, period, body) VALUES ('week', '2026-W50', 'Week'), ('year', '2025', 'Last year');
    INSERT INTO reflections (track, period_kind, period, body) VALUES ('work', 'quarter', '2026-Q4', 'Work quarter');
  `);

  return env;
}

const ask = async (env: ReturnType<typeof makeEnv>, periods: string) =>
  call(onRequestGet, env, `GET /api/review-status?periods=${periods}`);

test("lists the asked Days the Evening review confirmed and the asked periods with a Growth Reflection", async () => {
  const env = await envWithReviews();

  const body = await expectJson(ask(env, "2026-12-10,2026-W50,2026-Q4,2026"), 200, Done);

  assert.deepEqual(body.done, ["2026-12-10", "2026-W50"]);
});

test("a work Reflection never marks a period done", async () => {
  const env = await envWithReviews();

  assert.deepEqual((await expectJson(ask(env, "2026-Q4"), 200, Done)).done, []);
});

for (const periods of ["", ",", "1,2,3,4,5,6,7,8,9"])
  test(`periods "${periods}" is a 400`, async () => {
    assert.equal((await ask(makeEnv(), periods)).status, 400);
  });

test("forbids a stranger", async () => {
  const response = await call(onRequestGet, makeEnv(), "GET /api/review-status?periods=2026", {
    email: STRANGER,
  });

  assert.equal(response.status, 403);
});

test("a request without periods is a 400", async () => {
  assert.equal((await call(onRequestGet, makeEnv(), "GET /api/review-status")).status, 400);
});
