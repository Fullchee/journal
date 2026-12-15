import assert from "node:assert/strict";
import { onRequestPost } from "@worker/api/pomodoro";
import type { Env } from "@worker/lib/env";
import { readPomodoro } from "@worker/lib/focus-sections";
import { call } from "@worker/test/helpers/api";
import { makeEnv } from "@worker/test/helpers/env";
import { id } from "@worker/test/helpers/ids";

const section = (n: number, startedAt: string) => ({
  clientId: id(n),
  focusPlanId: id(99),
  task: `Task ${n}`,
  label: `Section ${n}`,
  plannedMinutes: 25,
  startedAt,
  endedAt: new Date(Date.parse(startedAt) + 25 * 60_000).toISOString(),
  outcome: "done",
});

const event = (n: number, at: string) => ({ clientId: id(n), at, type: "break", detail: "" });

async function seed(env: Env) {
  await call(onRequestPost, env, "POST /api/pomodoro", {
    body: {
      device: "mac",
      // Uploaded out of order: the read sorts them.
      sections: [
        section(3, "2026-12-11T00:10:00-05:00"),
        section(2, "2026-12-10T13:00:00-05:00"),
        // 23:30 on Dec 9 in Toronto, though Dec 10 in UTC.
        section(1, "2026-12-09T23:30:00-05:00"),
      ],
      events: [
        event(13, "2026-12-11T00:00:00-05:00"),
        event(12, "2026-12-10T00:00:00-05:00"),
        event(11, "2026-12-09T23:59:00-05:00"),
      ],
    },
  });
}

const labels = ({ sections, events }: Awaited<ReturnType<typeof readPomodoro>>) => [
  sections.map(({ label }) => label),
  events.map(({ clientId }) => clientId),
];

test("readPomodoro reads the Sections and events from the first Toronto Day to the last, oldest first", async () => {
  const env = makeEnv();
  await seed(env);

  const read = await readPomodoro(env, { from: "2026-12-10", to: "2026-12-10" });

  assert.deepEqual(labels(read), [["Section 2"], [id(12)]]);
  assert.deepEqual(read.sections[0], {
    clientId: id(2),
    device: "mac",
    task: "Task 2",
    label: "Section 2",
    plannedMinutes: 25,
    startedAt: "2026-12-10T18:00:00.000Z",
    endedAt: "2026-12-10T18:25:00.000Z",
    outcome: "done",
  });
  assert.deepEqual(read.events[0], {
    clientId: id(12),
    device: "mac",
    at: "2026-12-10T05:00:00.000Z",
    type: "break",
    detail: "",
  });
});

test("readPomodoro with no last Day reads every later Day", async () => {
  const env = makeEnv();
  await seed(env);

  assert.deepEqual(labels(await readPomodoro(env, { from: "2026-12-09" })), [
    ["Section 1", "Section 2", "Section 3"],
    [id(11), id(12), id(13)],
  ]);
});
