import assert from "node:assert/strict";
import { onRequestGet as getTasks } from "@worker/api/plan/tasks";
import { onRequestPost as postTriage } from "@worker/api/plan/triage";
import { insertHabit } from "@worker/lib/habit-records";
import { makeHabit } from "@/core/__tests__/helpers/habit";
import { call } from "@worker/test/helpers/api";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER, type RequestBody } from "@worker/test/helpers/env";
import { urlOf } from "@worker/test/helpers/fetch";
import { expectJson } from "@worker/test/helpers/json";

const BODY =
  "## 🌧 Rain — cope\n\n### Reach for\n\n- **Protect the base** — bedtime.\n\n## ☀️ Sun — thrive\n";

const todoistTask = {
  id: "t1",
  content: "Pay rent",
  project_id: "p",
  section_id: null,
  priority: 1,
  labels: [],
  due: null,
};

const calls: { url: string; method: string }[] = [];

const accessFetch = fetch;

// Todoist answers the filter with one task and accepts every write; Access certs still come from the helper.
jest
  .spyOn(globalThis, "fetch")
  .mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = urlOf(input);

    if (!url.startsWith("https://api.todoist.com")) return accessFetch(url, init);

    calls.push({ url, method: init.method ?? "GET" });

    return url.includes("/tasks/filter")
      ? Response.json({ results: [todoistTask], next_cursor: null })
      : new Response(null, { status: 204 });
  });

afterEach(() => {
  calls.length = 0;
});

const seeded = async (zone: "Rain" | "Sun") => {
  const env = makeEnv();

  await insertHabit(
    env,
    makeHabit({ id: "practice-storm-to-sun", name: "Storm to Sun", description: BODY }),
  );
  await sql(
    env,
    "INSERT INTO check_ins (checked_in_at, zone, score) VALUES (?, ?, ?)",
    "2026-11-06T12:00:00.000Z",
    zone,
    zone === "Rain" ? 3 : 7,
  );

  return env;
};

const TASKS = "GET /api/plan/tasks?day=2026-11-07";

test("tasks come with the latest zone and its reminders", async () => {
  const body = await expectJson(call(getTasks, await seeded("Rain"), TASKS));

  assert.equal(body.zone, "Rain");
  assert.equal(body.reminders, "- **Protect the base** — bedtime.");
  assert.deepEqual(
    body.tasks.map((t: { id: string }) => t.id),
    ["t1"],
  );
});

test("tasks come with the day's pending, planned Work Plan actions in rank order", async () => {
  const env = makeEnv();
  const day = "2026-11-07";

  await env.DB.batch([
    env.DB.prepare("INSERT INTO tickets (key, title) VALUES ('APP-7', 'Faster search')").bind(),
    ...["2026-11-06", day].map((planned) =>
      env.DB.prepare(
        "INSERT INTO plans (day, plan_date, written_at, planned_size, size_rule) VALUES (?, ?, ?, 2, 'fixed-2')",
      ).bind(planned, planned, `${planned}T17:00:00-05:00`),
    ),
    ...[
      [day, "fix:web#2", 1, "APP-7", 0, "pending"],
      [day, "merge:web#1", 0, null, 0, "pending"],
      [day, "merge:web#3", 2, null, 1, "pending"],
      [day, "merge:web#4", 3, null, 0, "done"],
      ["2026-11-06", "merge:web#5", 0, null, 0, "pending"],
    ].map((row) =>
      env.DB.prepare(
        "INSERT INTO plan_actions (day, id, position, kind, ticket, pr, url, if_time, status) VALUES (?, ?, ?, 'merge', ?, 'web#1', NULL, ?, ?)",
      ).bind(...row),
    ),
  ]);

  const body = await expectJson(call(getTasks, env, TASKS));

  assert.deepEqual(
    body.workPlan.map((t: { id: string; content: string }) => [t.id, t.content]),
    [
      ["merge:web#1", "Merge web#1"],
      ["fix:web#2", "Merge web#1: APP-7 Faster search"],
    ],
  );
});

test("tasks need a valid day to plan", async () => {
  const env = await seeded("Rain");

  const res = await call(getTasks, env, "GET /api/plan/tasks?day=tomorrow");

  assert.equal(res.status, 400);
});

test("a Sun check-in shows no reminders", async () => {
  const body = await expectJson(call(getTasks, await seeded("Sun"), TASKS));

  assert.equal(body.reminders, "");
});

test("no check-in means no zone and no reminders", async () => {
  const env = makeEnv();
  const body = await expectJson(call(getTasks, env, TASKS));

  assert.equal(body.zone, null);
  assert.equal(body.reminders, "");
});

test("tasks need an Access sign-in", async () => {
  assert.equal((await call(getTasks, await seeded("Rain"), TASKS, { email: null })).status, 401);
});

test("a stranger can't read the owner's tasks", async () => {
  assert.equal(
    (await call(getTasks, await seeded("Rain"), TASKS, { email: STRANGER })).status,
    403,
  );
  assert.equal(calls.length, 0);
});

test("triage postpones and drops the chosen tasks", async () => {
  const res = await call(postTriage, await seeded("Rain"), "POST /api/plan/triage", {
    body: {
      postpone: ["a"],
      drop: ["b"],
      postponeTo: "2026-11-08",
    },
  });

  assert.equal(res.status, 200);
  assert.deepEqual(
    calls.map((c) => [c.method, c.url.split("/v1", 2)[1]]),
    [
      ["POST", "/tasks/a"],
      ["POST", "/tasks/b/close"],
    ],
  );
});

test("a non-owner cannot triage", async () => {
  const res = await call(postTriage, await seeded("Rain"), "POST /api/plan/triage", {
    body: { postpone: [], drop: ["b"], postponeTo: "2026-11-08" },
    email: STRANGER,
  });

  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

for (const [name, body] of [
  ["a bad date", { postpone: ["a"], drop: [], postponeTo: "tomorrow" }],
  ["non-string ids", { postpone: [1], drop: [], postponeTo: "2026-11-08" }],
  ["a task in both lists", { postpone: ["a"], drop: ["a"], postponeTo: "2026-11-08" }],
  ["a missing list", { postponeTo: "2026-11-08" }],
] satisfies [string, RequestBody][])
  test(`triage rejects ${name} and writes nothing`, async () => {
    const res = await call(postTriage, await seeded("Rain"), "POST /api/plan/triage", { body });

    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  });

test("tasks carry the model's proposals, or null when it fails", async () => {
  const env = await seeded("Rain");
  const reply = { tasks: [{ id: "t1", disposition: "drop", reason: "Stale", minutes: 15 }] };

  env.AI = { run: () => Promise.resolve({ response: JSON.stringify(reply) }) };
  assert.deepEqual((await expectJson(call(getTasks, env, TASKS))).proposals, {
    t1: { disposition: "drop", reason: "Stale", minutes: 15 },
  });

  env.AI = { run: () => Promise.resolve({ response: "" }) };
  assert.equal((await expectJson(call(getTasks, env, TASKS))).proposals, null);
});
