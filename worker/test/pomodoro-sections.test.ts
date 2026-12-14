import assert from "node:assert/strict";
import { onRequestPost as upload } from "@worker/api/pomodoro";
import { onRequestPost } from "@worker/api/pomodoro/sections";
import type { Env, Json } from "@worker/lib/env";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { rows } from "@worker/test/helpers/d1";
import { apiRequest, makeEnv, serviceTokenHeaders, STRANGER } from "@worker/test/helpers/env";
import { id } from "@worker/test/helpers/ids";

// A Section the Mac made on the Day timeline: it has no plan.
const UNPLANNED = {
  clientId: id(1),
  task: "Ship",
  label: "Code",
  plannedMinutes: 25,
  startedAt: "2026-12-10T09:00:00-05:00",
  endedAt: "2026-12-10T09:25:00-05:00",
  outcome: "done",
};

const SECTION = { ...UNPLANNED, focusPlanId: id(9) };

const STORED = `SELECT client_id AS clientId, device, focus_plan_id AS focusPlanId, task, label,
  planned_minutes AS plannedMinutes, started_at AS startedAt, ended_at AS endedAt FROM pomodoro_sections`;

interface StoredRow {
  device: string;
  focusPlanId: string;
}

const edit = (env: Env, body: Json) =>
  call(onRequestPost, env, "POST /api/pomodoro/sections", { body });

test("a save replaces a Section's text and times but keeps the device and plan that recorded it", async () => {
  const env = makeEnv();
  await call(upload, env, "POST /api/pomodoro", { body: { device: "phone", sections: [SECTION] } });

  const res = await edit(env, {
    device: "mac",
    saved: [
      {
        ...UNPLANNED,
        label: "Review",
        task: "",
        startedAt: "2026-12-10T09:05:00-05:00",
      },
    ],
  });

  assert.equal(res.status, 200);
  assert.deepEqual(await rows(env, STORED), [
    {
      clientId: id(1),
      device: "phone",
      focusPlanId: id(9),
      task: "",
      label: "Review",
      plannedMinutes: 25,
      startedAt: "2026-12-10T14:05:00.000Z",
      endedAt: "2026-12-10T14:25:00.000Z",
    },
  ]);
});

test("a save of a new Section adds it under the device that made it, as its own plan", async () => {
  const env = makeEnv();

  await edit(env, {
    device: "mac",
    saved: [{ ...UNPLANNED, clientId: id(2) }],
  });

  assert.deepEqual(
    (await rows<StoredRow>(env, STORED)).map(({ device, focusPlanId }) => ({
      device,
      focusPlanId,
    })),
    [{ device: "mac", focusPlanId: id(2) }],
  );
});

test("a deleted Section stays deleted through a replayed upload and a stale save", async () => {
  const env = makeEnv();
  const body = { device: "mac", sections: [SECTION] };
  await call(upload, env, "POST /api/pomodoro", { body });

  await edit(env, { device: "mac", deleted: [id(1)] });
  await call(upload, env, "POST /api/pomodoro", { body });
  await edit(env, { device: "mac", saved: [SECTION] });

  assert.deepEqual(await rows(env, STORED), []);
});

test("a Mac edits through /mac with a service token", async () => {
  const env = makeEnv();

  const res = await worker.fetch(
    apiRequest("POST", "https://x/api/pomodoro/sections/mac", {
      headers: serviceTokenHeaders(),
      body: { device: "mac", saved: [SECTION] },
    }),
    env,
  );

  assert.equal(res.status, 200);
  assert.equal((await rows(env, STORED)).length, 1);
});

test("POST refuses an empty or backwards edit and a stranger", async () => {
  const backwards = { ...SECTION, endedAt: "2026-12-10T08:00:00-05:00" };

  const env = makeEnv();

  const statuses = await Promise.all([
    edit(env, { device: "mac" }),
    edit(env, { device: "mac", saved: [backwards] }),
    edit(env, { device: "mac", deleted: ["not-a-uuid"] }),
    call(onRequestPost, env, "POST /api/pomodoro/sections", {
      body: { device: "mac", deleted: [id(1)] },
      email: STRANGER,
    }),
  ]);

  assert.deepEqual(
    statuses.map((res) => res.status),
    [400, 400, 400, 403],
  );
});
