import assert from "node:assert/strict";
import { PomodoroDayBody } from "@/core";
import { onRequestPost } from "@worker/api/pomodoro";
import { onRequestGet } from "@worker/api/pomodoro/day";
import type { Env } from "@worker/lib/env";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { apiRequest, makeEnv, serviceTokenHeaders, STRANGER } from "@worker/test/helpers/env";
import { id } from "@worker/test/helpers/ids";
import { expectJson } from "@worker/test/helpers/json";

const section = (n: number, startedAt: string, endedAt: string, device = "mac") => ({
  device,
  sections: [
    {
      clientId: id(n),
      focusPlanId: id(99),
      task: `Task ${n}`,
      label: `Section ${n}`,
      plannedMinutes: 25,
      startedAt,
      endedAt,
      outcome: "done",
    },
  ],
});

const event = (n: number, at: string, type: string, detail = "") => ({
  device: "mac",
  events: [{ clientId: id(n), at, type, detail }],
});

async function seed(env: Env) {
  const uploads = [
    // Uploaded out of order: the reply sorts them.
    section(2, "2026-12-10T13:14:00-05:00", "2026-12-10T13:54:00-05:00", "phone"),
    section(1, "2026-12-10T09:00:00-05:00", "2026-12-10T09:25:00-05:00"),
    // 23:30 on Dec 9 in Toronto, though Dec 10 in UTC.
    section(3, "2026-12-09T23:30:00-05:00", "2026-12-09T23:55:00-05:00"),
    // 00:10 on Dec 11 in Toronto.
    section(4, "2026-12-11T00:10:00-05:00", "2026-12-11T00:35:00-05:00"),
    event(12, "2026-12-10T13:54:00-05:00", "break", "10 min"),
    event(11, "2026-12-10T09:00:00-05:00", "intention", "Write the tests"),
    event(13, "2026-12-09T23:59:00-05:00", "standup-note", "Yesterday's note"),
  ];

  for (const body of uploads) await call(onRequestPost, env, "POST /api/pomodoro", { body });
}

test("GET serves the Day's Sections and events, oldest first", async () => {
  const env = makeEnv();
  await seed(env);

  const body = await expectJson(
    call(onRequestGet, env, "GET /api/pomodoro/day?day=2026-12-10"),
    200,
    PomodoroDayBody,
  );

  assert.deepEqual(body, {
    day: "2026-12-10",
    sections: [
      {
        clientId: id(1),
        device: "mac",
        task: "Task 1",
        label: "Section 1",
        plannedMinutes: 25,
        startedAt: "2026-12-10T14:00:00.000Z",
        endedAt: "2026-12-10T14:25:00.000Z",
        outcome: "done",
      },
      {
        clientId: id(2),
        device: "phone",
        task: "Task 2",
        label: "Section 2",
        plannedMinutes: 25,
        startedAt: "2026-12-10T18:14:00.000Z",
        endedAt: "2026-12-10T18:54:00.000Z",
        outcome: "done",
      },
    ],
    events: [
      {
        clientId: id(11),
        device: "mac",
        at: "2026-12-10T14:00:00.000Z",
        type: "intention",
        detail: "Write the tests",
      },
      {
        clientId: id(12),
        device: "mac",
        at: "2026-12-10T18:54:00.000Z",
        type: "break",
        detail: "10 min",
      },
    ],
  });
});

test("a Mac reads the Day through /mac with a service token", async () => {
  const env = makeEnv();
  await seed(env);

  const res = await worker.fetch(
    apiRequest("GET", "https://x/api/pomodoro/day/mac?day=2026-12-09", {
      headers: serviceTokenHeaders(),
    }),
    env,
  );

  const body = await expectJson(res, 200, PomodoroDayBody);

  assert.deepEqual(
    body.sections.map(({ label }) => label),
    ["Section 3"],
  );
  assert.deepEqual(
    body.events.map(({ type }) => type),
    ["standup-note"],
  );
});

test("GET refuses a bad or missing Day and a stranger", async () => {
  const env = makeEnv();
  const day = "GET /api/pomodoro/day?day=2026-12-10";

  const statuses = await Promise.all([
    call(onRequestGet, env, "GET /api/pomodoro/day?day=2026-02-30"),
    call(onRequestGet, env, "GET /api/pomodoro/day"),
    call(onRequestGet, env, day, { email: STRANGER }),
    call(onRequestGet, env, day, { email: null }),
  ]);

  assert.deepEqual(
    statuses.map((res) => res.status),
    [400, 400, 403, 401],
  );
});
