import assert from "node:assert/strict";
import { PhonesBody } from "@/core";
import * as habits from "@worker/api/habits";
import * as phones from "@worker/api/phones";
import * as settings from "@worker/api/phones/settings";
import type { Env } from "@worker/lib/env";
import { call } from "@worker/test/helpers/api";
import { freezeDate, freezeEachTestAt } from "@worker/test/helpers/clock";
import { makeEnv, STRANGER, type RequestBody } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

freezeEachTestAt("2026-12-09", "15:00");

const register = (env: Env, device: string, name: string) =>
  call(phones.onRequestPost, env, "POST /api/phones", { body: { device, name } });

const put = (env: Env, body: RequestBody) =>
  call(settings.onRequestPut, env, "PUT /api/phones/settings", { body });

const list = (env: Env) =>
  expectJson(call(phones.onRequestGet, env, "GET /api/phones"), 200, PhonesBody);

test("a registered Phone is listed with the Phone settings on it", async () => {
  const env = makeEnv();

  assert.deepEqual(await expectJson(register(env, "pixel-8", "Pixel 8")), { device: "pixel-8" });
  await register(env, "work-phone", "Work phone");
  await put(env, { habitId: "up", device: "work-phone", setting: { time: null } });
  await put(env, { habitId: "noscroll", device: "pixel-8", setting: { time: "06:30" } });

  assert.deepEqual(await list(env), {
    phones: [
      { device: "pixel-8", name: "Pixel 8" },
      { device: "work-phone", name: "Work phone" },
    ],
    settings: [
      { habitId: "up", device: "work-phone", time: null },
      { habitId: "noscroll", device: "pixel-8", time: "06:30" },
    ],
  });
});

test("a new setting replaces the old one, and a null setting drops it", async () => {
  const env = makeEnv();

  await register(env, "pixel-8", "Pixel 8");
  await put(env, { habitId: "up", device: "pixel-8", setting: { time: "06:30" } });
  await put(env, { habitId: "up", device: "pixel-8", setting: { time: null } });

  assert.deepEqual((await list(env)).settings, [{ habitId: "up", device: "pixel-8", time: null }]);

  const cleared = put(env, { habitId: "up", device: "pixel-8", setting: null });

  assert.deepEqual(await expectJson(cleared), { habitId: "up", device: "pixel-8", setting: null });
  assert.deepEqual((await list(env)).settings, []);
});

test("a Phone unseen for 30 Days drops off with its settings, and comes back as it was", async () => {
  const env = makeEnv();

  freezeDate(Date.parse("2026-11-01T15:00:00Z"));
  await register(env, "old-phone", "Old phone");
  await put(env, { habitId: "up", device: "old-phone", setting: { time: null } });
  freezeDate(Date.parse("2026-12-09T15:00:00Z"));

  assert.deepEqual(await list(env), { phones: [], settings: [] });

  await register(env, "old-phone", "Old phone");

  assert.deepEqual((await list(env)).settings, [
    { habitId: "up", device: "old-phone", time: null },
  ]);
});

test("deleting a Habit drops its Phone settings", async () => {
  const env = makeEnv();

  await register(env, "pixel-8", "Pixel 8");
  await put(env, { habitId: "up", device: "pixel-8", setting: { time: null } });
  await call(habits.onRequestPost, env, "POST /api/habits", {
    body: { type: "delete-habit", id: "up" },
  });

  assert.deepEqual((await list(env)).settings, []);
});

test("a setting for an unknown Habit or Phone is a 404", async () => {
  const env = makeEnv();

  await register(env, "pixel-8", "Pixel 8");

  for (const body of [
    { habitId: "nope", device: "pixel-8", setting: { time: null } },
    { habitId: "up", device: "ghost", setting: { time: null } },
  ]) {
    assert.equal((await put(env, body)).status, 404);
  }
});

test("bad bodies are a 400, and a stranger gets a 403", async () => {
  const env = makeEnv();

  assert.equal((await register(env, "Pixel 8", "Pixel 8")).status, 400);
  assert.equal(
    (await put(env, { habitId: "up", device: "pixel-8", setting: { time: "25:00" } })).status,
    400,
  );
  assert.equal(
    (await call(phones.onRequestGet, env, "GET /api/phones", { email: STRANGER })).status,
    403,
  );
});
