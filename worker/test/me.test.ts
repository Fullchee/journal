import assert from "node:assert/strict";
import { onRequestGet } from "@worker/api/me";
import { call } from "@worker/test/helpers/api";
import { makeEnv, OWNER, STRANGER } from "@worker/test/helpers/env";

const statusFor = async (email: string | null) =>
  (await call(onRequestGet, makeEnv(), "GET /api/me", { email })).status;

test("GET /api/me lets the owner in", async () => {
  assert.equal(await statusFor(OWNER), 204);
});

test("GET /api/me forbids a stranger", async () => {
  assert.equal(await statusFor(STRANGER), 403);
});

test("GET /api/me rejects a request without an Access token", async () => {
  assert.equal(await statusFor(null), 401);
});
