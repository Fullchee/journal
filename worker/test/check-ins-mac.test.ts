import assert from "node:assert/strict";
import { onRequestPost as postCheckIn } from "@worker/api/check-ins/mac";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { rows } from "@worker/test/helpers/d1";
import { accessJwt, apiRequest, makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const serviceToken = { "Cf-Access-Jwt-Assertion": accessJwt({ common_name: "abc123.access" }) };

const CLIENT_ID = "00000000-0000-4000-8000-000000000005";

const lockCheckIn = { score: 3, doing: "Write the rules table", clientId: CLIENT_ID };

test("a lock-screen Check-in saves its zone and the Section's label as doing", async () => {
  const env = makeEnv();

  const res = await worker.fetch(
    apiRequest("POST", "https://x/api/check-ins/mac", { headers: serviceToken, body: lockCheckIn }),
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

test("a lock-screen Check-in needs a score, a label and a client id", async () => {
  const env = makeEnv();

  for (const body of [
    { ...lockCheckIn, score: 9 },
    { ...lockCheckIn, doing: "" },
    { score: 3, doing: "Write" },
  ]) {
    assert.equal(
      (await call(postCheckIn, env, "POST /api/check-ins/mac", { body })).status,
      400,
      JSON.stringify(body),
    );
  }

  const stranger = await call(postCheckIn, env, "POST /api/check-ins/mac", {
    body: lockCheckIn,
    email: STRANGER,
  });

  assert.equal(stranger.status, 403);
});
