import assert from "node:assert/strict";
import { onRequestGet, onRequestPut } from "@worker/api/silenced-alarms";
import type { Env } from "@worker/lib/env";
import { call } from "@worker/test/helpers/api";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";
import { rows } from "@worker/test/helpers/d1";

const put = (env: Env, day: string, habits: string[]) =>
  call(onRequestPut, env, "PUT /api/silenced-alarms", { body: { day, habits } });

const read = (env: Env, day: string) =>
  expectJson(call(onRequestGet, env, `GET /api/silenced-alarms?day=${day}`));

test("a Day's silences read back, and a Day with none reads as empty", async () => {
  const env = makeEnv();

  assert.deepEqual(await expectJson(put(env, "2026-12-09", ["up"])), {
    day: "2026-12-09",
    habits: ["up"],
  });
  await put(env, "2026-12-09", ["up", "noscroll"]);

  assert.deepEqual(await read(env, "2026-12-09"), {
    day: "2026-12-09",
    habits: ["up", "noscroll"],
  });
  assert.deepEqual(await read(env, "2026-12-10"), { day: "2026-12-10", habits: [] });
});

test("a new Day's silences drop the earlier Days'", async () => {
  const env = makeEnv();

  await put(env, "2026-12-08", ["up"]);
  await put(env, "2026-12-09", []);

  assert.deepEqual(await rows(env, "SELECT day FROM silenced_alarms"), [{ day: "2026-12-09" }]);
});

test("a bad Day is a 400, and a stranger gets a 403", async () => {
  const env = makeEnv();

  assert.equal((await put(env, "2026-02-30", [])).status, 400);
  assert.equal((await call(onRequestGet, env, "GET /api/silenced-alarms?day=soon")).status, 400);
  assert.equal(
    (
      await call(onRequestGet, env, "GET /api/silenced-alarms?day=2026-12-09", {
        email: STRANGER,
      })
    ).status,
    403,
  );
});
