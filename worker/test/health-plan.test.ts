import assert from "node:assert/strict";
import { onRequestGet, onRequestPut } from "@worker/api/health-plan";
import { call } from "@worker/test/helpers/api";
import { rows } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

test("an unwritten plan reads as empty", async () => {
  const { item } = await expectJson(call(onRequestGet, makeEnv(), "GET /api/health-plan"));
  assert.deepEqual(item, { body: "", updatedAt: null });
});

test("the owner writes the plan, then rewrites it, and it stays one row", async () => {
  const env = makeEnv();
  const first = await call(onRequestPut, env, "PUT /api/health-plan", { body: { body: "first" } });
  assert.equal(first.status, 200);

  const { item } = await expectJson(
    call(onRequestPut, env, "PUT /api/health-plan", { body: { body: "second" } }),
  );

  assert.equal(item.body, "second");
  assert.notEqual(item.updatedAt, undefined);

  const [count] = await rows<{ n: number }>(env, "SELECT COUNT(*) AS n FROM health_plan");

  assert.equal(count?.n, 1);
});

test("a non-owner can neither read nor change the plan", async () => {
  const env = makeEnv();
  await call(onRequestPut, env, "PUT /api/health-plan", { body: { body: "plan" } });
  assert.equal(
    (await call(onRequestGet, env, "GET /api/health-plan", { email: STRANGER })).status,
    403,
  );
  assert.equal(
    (
      await call(onRequestPut, env, "PUT /api/health-plan", {
        body: { body: "x" },
        email: STRANGER,
      })
    ).status,
    403,
  );
});

test("an invalid body is rejected and nothing is stored", async () => {
  const env = makeEnv();
  const numeric = call(onRequestPut, env, "PUT /api/health-plan", { body: { body: 5 } });
  assert.equal((await numeric).status, 400);

  const long = call(onRequestPut, env, "PUT /api/health-plan", {
    body: { body: "x".repeat(90_001) },
  });

  assert.equal((await long).status, 413);

  assert.equal((await expectJson(call(onRequestGet, env, "GET /api/health-plan"))).item.body, "");
});

test("requests without the Access header are rejected", async () => {
  assert.equal(
    (await call(onRequestGet, makeEnv(), "GET /api/health-plan", { email: null })).status,
    401,
  );
});
