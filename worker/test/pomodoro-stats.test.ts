import assert from "node:assert/strict";
import { FocusStatsBody } from "@/core";
import { onRequestPost } from "@worker/api/pomodoro";
import { onRequestGet } from "@worker/api/pomodoro/stats";
import type { Env } from "@worker/lib/env";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { apiRequest, makeEnv, OWNER, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const section = (n: number, startedAt: string, endedAt: string, outcome = "done") => ({
  clientId: id(n),
  focusPlanId: id(99),
  label: `Section ${n}`,
  plannedMinutes: 25,
  startedAt,
  endedAt,
  outcome,
});

async function seed(env: Env) {
  await call(onRequestPost, env, "POST /api/pomodoro", {
    body: {
      device: "mac",
      sections: [
        section(1, "2026-11-12T09:00:00-05:00", "2026-11-12T09:25:00-05:00"),
        section(2, "2026-11-11T10:00:00-05:00", "2026-11-11T10:20:00-05:00", "missed"),
        // Before the 8 weeks the page reads.
        section(3, "2026-09-01T10:00:00-04:00", "2026-09-01T10:25:00-04:00"),
      ],
      events: [
        { clientId: id(10), at: "2026-11-12T09:25:00-05:00", type: "break" },
        { clientId: id(11), at: "2026-11-11T10:20:00-05:00", type: "call-hold" },
        {
          clientId: id(12),
          at: "2026-11-12T11:00:00-05:00",
          type: "tamper-app-killed",
          detail: "during a Break",
        },
      ],
    },
  });
}

test("GET tallies the uploaded Sections and events up to the Day", async () => {
  const env = makeEnv();
  await seed(env);

  const stats = await expectJson(
    call(onRequestGet, env, "GET /api/pomodoro/stats?day=2026-11-12"),
    200,
    FocusStatsBody,
  );

  assert.deepEqual(stats.weeks[0], {
    from: "2026-11-09",
    focusMinutes: 45,
    sections: 2,
    onTime: 1,
    plannedMinutes: 50,
    breaksTaken: 1,
    breaksDelayed: 1,
    tamperEvents: 1,
  });
  assert.deepEqual(
    stats.sections.map(({ label }) => label),
    ["Section 1", "Section 2"],
  );
  assert.deepEqual(stats.tamper, [
    { at: "2026-11-12T16:00:00.000Z", type: "tamper-app-killed", detail: "during a Break" },
  ]);
});

test("the router serves /api/pomodoro/stats", async () => {
  const res = await worker.fetch(
    apiRequest("GET", "https://x/api/pomodoro/stats?day=2026-11-12", { email: OWNER }),
    makeEnv(),
  );

  assert.equal(res.status, 200);
});

test("GET refuses a bad Day and a stranger", async () => {
  const env = makeEnv();

  assert.equal(
    (await call(onRequestGet, env, "GET /api/pomodoro/stats?day=2026-02-30")).status,
    400,
  );
  assert.equal(
    (await call(onRequestGet, env, "GET /api/pomodoro/stats?day=2026-11-12", { email: STRANGER }))
      .status,
    403,
  );
});
