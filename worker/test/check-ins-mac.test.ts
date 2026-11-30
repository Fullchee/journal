import assert from "node:assert/strict";
import { onRequestPost as postCheckIn } from "@worker/api/check-ins/mac";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { rows } from "@worker/test/helpers/d1";
import { apiRequest, makeEnv, serviceTokenHeaders, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const CLIENT_ID = "00000000-0000-4000-8000-000000000005";

const lockCheckIn = { score: 3, doing: "Write the rules table", clientId: CLIENT_ID };

test("a lock-screen Check-in saves its zone and the Section's label as doing", async () => {
  const env = makeEnv();

  const res = await worker.fetch(
    apiRequest("POST", "https://x/api/check-ins/mac", {
      headers: serviceTokenHeaders(),
      body: lockCheckIn,
    }),
    env,
  );

  const body = await expectJson(res, 201);

  assert.equal(body.zone, "Rain");
  assert.equal(body.doing, "Write the rules table");
  assert.deepEqual(
    await rows(
      env,
      "SELECT score, zone, doing, note FROM check_ins WHERE client_id = ?",
      CLIENT_ID,
    ),
    [{ score: 3, zone: "Rain", doing: "Write the rules table", note: "" }],
  );
});

test("a replayed lock-screen Check-in returns the saved one", async () => {
  const env = makeEnv();

  const first = await expectJson(
    call(postCheckIn, env, "POST /api/check-ins/mac", { body: lockCheckIn }),
    201,
  );

  const replay = call(postCheckIn, env, "POST /api/check-ins/mac", {
    body: { ...lockCheckIn, score: 8 },
  });

  assert.deepEqual(await expectJson(replay, 200), first);
});

test.each([
  ["a score over 8", { ...lockCheckIn, score: 9 }],
  ["an empty label", { ...lockCheckIn, doing: "" }],
  ["no client id", { score: 3, doing: "Write" }],
])("a lock-screen Check-in with %s is refused", async (_case, body) => {
  const res = await call(postCheckIn, makeEnv(), "POST /api/check-ins/mac", { body });

  assert.equal(res.status, 400);
});

test("a lock-screen Check-in from a stranger is refused", async () => {
  const res = await call(postCheckIn, makeEnv(), "POST /api/check-ins/mac", {
    body: lockCheckIn,
    email: STRANGER,
  });

  assert.equal(res.status, 403);
});
