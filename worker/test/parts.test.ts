import assert from "node:assert/strict";
import { CheckIn, PartBody, PartsBody, SELF, type PartRef } from "@/core";
import {
  onRequestPatch as patchCheckIn,
  onRequestPost as postCheckIn,
} from "@worker/api/check-ins";
import { onRequestDelete, onRequestGet, onRequestPatch, onRequestPost } from "@worker/api/parts";
import type { Env, Json } from "@worker/lib/env";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

// The example Parts the test seed holds, as Parts 1 to 5.
const SEEDED = ["Worry wolf", "Doer", "Inspector", "Skeptic", "Perseverator"];

const DOER = { id: 2, name: "Doer" };
const INSPECTOR = { id: 3, name: "Inspector" };

const listed = async (env: Env) =>
  (await expectJson(call(onRequestGet, env, "GET /api/parts"), 200, PartsBody)).parts;

// A Check-in naming Parts, `daysAgo` days back.
async function checkIn(env: Env, inControl: CheckIn["inControl"], parts: PartRef[], daysAgo = 0) {
  const at = new Date();

  at.setDate(at.getDate() - daysAgo);

  const created = call(postCheckIn, env, "POST /api/check-ins", { body: { score: 5 } });
  const { id } = await expectJson(created, 201, z.object({ id: z.number() }));

  const saved = call(patchCheckIn, env, "PATCH /api/check-ins", {
    body: { id, inControl, parts, checkedInAt: at.toISOString() },
  });

  return expectJson(saved, 200, CheckIn);
}

test("GET lists the seeded Parts with how many Check-ins named each in 30 days", async () => {
  const env = makeEnv();

  await checkIn(env, DOER, [DOER, INSPECTOR]);
  await checkIn(env, SELF, [DOER], 3);
  await checkIn(env, DOER, [], 40);

  const parts = await listed(env);

  assert.deepEqual(
    parts.map((p) => p.name),
    SEEDED,
  );
  assert.deepEqual(
    parts.map((p) => p.recentCheckIns),
    [0, 2, 1, 0, 0],
  );
});

test("a stranger can't list, edit or delete Parts", async () => {
  const env = makeEnv();

  const email = STRANGER;

  assert.equal((await call(onRequestGet, env, "GET /api/parts", { email })).status, 403);
  assert.equal(
    (await call(onRequestPost, env, "POST /api/parts", { body: { name: "Critic" }, email })).status,
    403,
  );
  assert.equal(
    (await call(onRequestPatch, env, "PATCH /api/parts/1", { body: { role: "manager" }, email }))
      .status,
    403,
  );
  assert.equal((await call(onRequestDelete, env, "DELETE /api/parts/5", { email })).status, 403);
});

test("POST creates a Part with the Part form's fields", async () => {
  const env = makeEnv();

  const response = call(onRequestPost, env, "POST /api/parts", {
    body: {
      name: "  Critic ",
      role: "protector",
      wants: " me safe ",
      fears: "being judged",
      feltIn: "jaw",
      description: "Fears mistakes",
    },
  });

  const { part } = await expectJson(response, 201);

  assert.deepEqual(
    [part.name, part.role, part.wants, part.fears, part.feltIn, part.description, part.retired],
    ["Critic", "protector", "me safe", "being judged", "jaw", "Fears mistakes", false],
  );
  assert.equal("age" in part, false);
});

test("POST refuses Self, a blank name, an unknown role and an age", async () => {
  const env = makeEnv();

  const refused: Json[] = [
    { name: "self" },
    { name: " " },
    { name: "X", role: "boss" },
    { name: "Y", age: "7" },
  ];

  for (const body of refused)
    assert.equal((await call(onRequestPost, env, "POST /api/parts", { body })).status, 400);
});

test("POST answers 409 for a name taken in any case", async () => {
  const env = makeEnv();

  assert.equal(
    (await call(onRequestPost, env, "POST /api/parts", { body: { name: "doer" } })).status,
    409,
  );
});

test("GET of one Part gives its recent Check-ins, in control or present, and says it is used", async () => {
  const env = makeEnv();
  const inControl = await checkIn(env, DOER, []);
  const present = await checkIn(env, SELF, [INSPECTOR, DOER]);

  await checkIn(env, SELF, [INSPECTOR]);

  const body = await expectJson(call(onRequestGet, env, "GET /api/parts/2"), 200, PartBody);

  assert.equal(body.part.name, "Doer");
  assert.equal(body.used, true);
  assert.deepEqual(
    body.checkIns.map((c) => c.id).toSorted((a, b) => a - b),
    [inControl.id, present.id].toSorted((a, b) => a - b),
  );
  assert.equal(
    (await expectJson(call(onRequestGet, env, "GET /api/parts/5"), 200, PartBody)).used,
    false,
  );
  assert.equal((await call(onRequestGet, env, "GET /api/parts/99")).status, 404);
});

test("renaming a Part renames it on every past Check-in", async () => {
  const env = makeEnv();
  const first = await checkIn(env, DOER, [INSPECTOR]);
  const second = await checkIn(env, SELF, [DOER]);

  const response = call(onRequestPatch, env, "PATCH /api/parts/2", { body: { name: "Achiever" } });

  assert.equal((await expectJson(response)).part.name, "Achiever");

  const { part, checkIns } = await expectJson(
    call(onRequestGet, env, "GET /api/parts/2"),
    200,
    PartBody,
  );

  const byId = new Map(checkIns.map((c) => [c.id, c]));

  assert.equal(part.name, "Achiever");
  assert.deepEqual(byId.get(first.id)?.inControl, { id: 2, name: "Achiever" });
  assert.deepEqual(byId.get(second.id)?.parts, [{ id: 2, name: "Achiever" }]);
});

test("a rename to a taken name answers 409 and changes nothing", async () => {
  const env = makeEnv();

  const renamed = await call(onRequestPatch, env, "PATCH /api/parts/2", {
    body: { name: "Inspector" },
  });

  assert.equal(renamed.status, 409);
  assert.equal(
    (await expectJson(call(onRequestGet, env, "GET /api/parts/2"), 200, PartBody)).part.name,
    "Doer",
  );
});

test("PATCH edits the Part form's fields and the protector role", async () => {
  const env = makeEnv();

  const { part } = await expectJson(
    call(onRequestPatch, env, "PATCH /api/parts/2", {
      body: { role: "protector", wants: "rest", fears: "chaos", feltIn: "chest" },
    }),
  );

  assert.deepEqual(
    [part.role, part.wants, part.fears, part.feltIn],
    ["protector", "rest", "chaos", "chest"],
  );
});

test("retiring keeps the Part, its page and its Check-ins", async () => {
  const env = makeEnv();
  const named = await checkIn(env, DOER, []);

  const { part } = await expectJson(
    call(onRequestPatch, env, "PATCH /api/parts/2", { body: { retired: true } }),
  );

  assert.equal(part.retired, true);
  const body = await expectJson(call(onRequestGet, env, "GET /api/parts/2"), 200, PartBody);

  assert.deepEqual(
    body.checkIns.map((c) => c.id),
    [named.id],
  );
});

test("PATCH refuses an empty or unknown change and a missing Part", async () => {
  const env = makeEnv();

  const refused: [string, Json, number][] = [
    ["PATCH /api/parts/2", {}, 400],
    ["PATCH /api/parts/2", { colour: "red" }, 400],
    ["PATCH /api/parts/2", { age: "7" }, 400],
    ["PATCH /api/parts/99", { role: "exile" }, 404],
  ];

  for (const [request, body, status] of refused)
    assert.equal((await call(onRequestPatch, env, request, { body })).status, status);
});

test("DELETE removes a Part no Check-in names", async () => {
  const env = makeEnv();

  assert.equal((await call(onRequestDelete, env, "DELETE /api/parts/5")).status, 204);
  assert.equal((await call(onRequestGet, env, "GET /api/parts/5")).status, 404);
});

test("DELETE refuses a Part a Check-in names, in control or present", async () => {
  const env = makeEnv();

  await checkIn(env, DOER, [INSPECTOR]);

  assert.equal((await call(onRequestDelete, env, "DELETE /api/parts/2")).status, 409);
  assert.equal((await call(onRequestDelete, env, "DELETE /api/parts/3")).status, 409);
  assert.equal((await call(onRequestGet, env, "GET /api/parts/2")).status, 200);
});

test("DELETE of a missing Part is not found", async () => {
  assert.equal((await call(onRequestDelete, makeEnv(), "DELETE /api/parts/99")).status, 404);
});

test("an unknown path under /api/parts is not found", async () => {
  const env = makeEnv();

  const response = await call(onRequestGet, env, "GET /api/parts/1/x", {
    params: { id: ["1", "x"] },
  });

  const posted = await call(onRequestPost, env, "POST /api/parts/1", { body: { name: "X" } });

  assert.equal(response.status, 404);
  assert.equal(posted.status, 404);

  const deleted = await call(onRequestDelete, env, "DELETE /api/parts");
  const patched = await call(onRequestPatch, env, "PATCH /api/parts", { body: { role: "exile" } });

  assert.equal(deleted.status, 404);
  assert.equal(patched.status, 404);
});
