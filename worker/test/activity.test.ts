import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "@worker/api/activity";
import type { Env, Json } from "@worker/lib/env";
import { call } from "@worker/test/helpers/api";
import { accessJwt, makeEnv, type RequestBody } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const serviceHeaders = { "Cf-Access-Jwt-Assertion": accessJwt({ common_name: "abc123.access" }) };

const day = (date: string, extra: Record<string, Json | undefined> = {}) => ({
  date,
  steps: 8000,
  moderate_min: 20,
  vigorous_min: 5,
  resting_hr: 55,
  avg_stress: 30,
  ...extra,
});

const list = async (env: Env) =>
  (await expectJson(call(onRequestGet, env, "GET /api/activity"))).activity;

test("the service token stores days and reads them back newest first", async () => {
  const env = makeEnv();

  const res = call(onRequestPost, env, "POST /api/activity", {
    body: { rows: [day("2026-11-01"), day("2026-11-02")] },
    headers: serviceHeaders,
  });

  assert.deepEqual(await expectJson(res), { upserted: 2 });

  const { activity } = await expectJson(
    call(onRequestGet, env, "GET /api/activity", { headers: serviceHeaders }),
  );

  assert.deepEqual(
    activity.map((r: { date: string }) => r.date),
    ["2026-11-02", "2026-11-01"],
  );
  assert.deepEqual(activity[0], {
    date: "2026-11-02",
    steps: 8000,
    moderateMin: 20,
    vigorousMin: 5,
    restingHr: 55,
    avgStress: 30,
  });
});

test("posting a date again replaces that day", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/activity", {
    body: { rows: [day("2026-11-01")] },
    headers: serviceHeaders,
  });
  await call(onRequestPost, env, "POST /api/activity", {
    body: { rows: [day("2026-11-01", { steps: 12_000 })] },
    headers: serviceHeaders,
  });
  const activity = await list(env);
  assert.equal(activity.length, 1);
  assert.equal(activity[0].steps, 12_000);
});

test("missing or null metrics are stored as null", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/activity", {
    body: {
      rows: [day("2026-11-01", { resting_hr: null, avg_stress: undefined })],
    },
    headers: serviceHeaders,
  });
  const [row] = await list(env);
  assert.equal(row.restingHr, null);
  assert.equal(row.avgStress, null);
});

test("missing minutes are stored as null", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/activity", {
    body: {
      rows: [day("2026-11-01", { moderate_min: undefined, vigorous_min: undefined })],
    },
    headers: serviceHeaders,
  });
  const [row] = await list(env);
  assert.equal(row.moderateMin, null);
  assert.equal(row.vigorousMin, null);
});

test("a request with neither Access email nor token is rejected", async () => {
  const body = { rows: [day("2026-11-01")] };
  const res = await call(onRequestPost, makeEnv(), "POST /api/activity", { body, email: null });
  assert.equal(res.status, 401);
});

const invalid: [string, RequestBody][] = [
  ["a body that is not JSON", "not json"],
  ["an empty rows list", { rows: [] }],
  ["a null row", { rows: [null] }],
  ["a bad date", { rows: [day("11/01/2026")] }],
  ["missing steps", { rows: [day("2026-11-01", { steps: undefined })] }],
  ["negative steps", { rows: [day("2026-11-01", { steps: -1 })] }],
  ["fractional minutes", { rows: [day("2026-11-01", { moderate_min: 1.5 })] }],
  ["stress above 100", { rows: [day("2026-11-01", { avg_stress: 101 })] }],
];

for (const [name, body] of invalid) {
  test(`POST rejects ${name} and stores nothing`, async () => {
    const env = makeEnv();
    assert.equal(
      (
        await call(onRequestPost, env, "POST /api/activity", {
          body,
          headers: serviceHeaders,
        })
      ).status,
      400,
    );
    assert.deepEqual(await list(env), []);
  });
}
