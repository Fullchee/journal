import assert from "node:assert/strict";
import { onRequestPost } from "@worker/api/pomodoro";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { rows } from "@worker/test/helpers/d1";
import { apiRequest, makeEnv, serviceTokenHeaders, STRANGER } from "@worker/test/helpers/env";
import { sentText, urlOf } from "@worker/test/helpers/fetch";
import { id } from "@worker/test/helpers/ids";
import { expectJson } from "@worker/test/helpers/json";

const SECTION = {
  clientId: id(1),
  focusPlanId: id(9),
  task: "Ship the spec",
  label: "Write the rules table",
  plannedMinutes: 25,
  startedAt: "2026-11-06T10:00:00-05:00",
  endedAt: "2026-11-06T10:25:00-05:00",
  outcome: "missed",
};

const EVENT = {
  clientId: id(2),
  at: "2026-11-06T10:25:00-05:00",
  type: "tamper-app-killed",
  detail: "during a Break",
};

const upload = { device: "mac", sections: [SECTION], events: [EVENT] };

test("a Mac uploads Sections and events through /mac, with times stored in UTC", async () => {
  const env = makeEnv();

  const res = await worker.fetch(
    apiRequest("POST", "https://x/api/pomodoro/mac", {
      headers: serviceTokenHeaders(),
      body: upload,
    }),
    env,
  );

  assert.deepEqual(await expectJson(res), { stored: { sections: 1, events: 1 } });
  assert.deepEqual(await rows(env, "SELECT * FROM pomodoro_sections"), [
    {
      id: 1,
      client_id: id(1),
      device: "mac",
      focus_plan_id: id(9),
      task: "Ship the spec",
      label: "Write the rules table",
      planned_minutes: 25,
      started_at: "2026-11-06T15:00:00.000Z",
      ended_at: "2026-11-06T15:25:00.000Z",
      outcome: "missed",
    },
  ]);
  assert.deepEqual(await rows(env, "SELECT * FROM pomodoro_events"), [
    {
      id: 1,
      client_id: id(2),
      device: "mac",
      at: "2026-11-06T15:25:00.000Z",
      type: "tamper-app-killed",
      detail: "during a Break",
    },
  ]);
});

test("a replayed upload stores nothing twice and counts only new rows", async () => {
  const env = makeEnv();

  await call(onRequestPost, env, "POST /api/pomodoro", { body: upload });

  const replay = {
    device: "mac",
    sections: [SECTION, { ...SECTION, clientId: id(3), outcome: "done" }],
    events: [EVENT],
  };

  const res = call(onRequestPost, env, "POST /api/pomodoro", { body: replay });

  assert.deepEqual(await expectJson(res), { stored: { sections: 1, events: 0 } });
  assert.deepEqual(await rows(env, "SELECT client_id FROM pomodoro_sections ORDER BY id"), [
    { client_id: id(1) },
    { client_id: id(3) },
  ]);
});

test("an extended Section is stored with its full length", async () => {
  const env = makeEnv();
  const extended = { ...SECTION, plannedMinutes: 135, endedAt: "2026-11-06T12:15:00-05:00" };

  const res = call(onRequestPost, env, "POST /api/pomodoro", {
    body: { device: "mac", sections: [extended] },
  });

  assert.deepEqual(await expectJson(res), { stored: { sections: 1, events: 0 } });
  assert.deepEqual(await rows(env, "SELECT planned_minutes FROM pomodoro_sections"), [
    { planned_minutes: 135 },
  ]);
});

test("sections and events may each be left out, and task and detail default to empty", async () => {
  const env = makeEnv();
  const { task: _task, ...noTask } = SECTION;
  const { detail: _detail, ...noDetail } = EVENT;

  const sections = call(onRequestPost, env, "POST /api/pomodoro", {
    body: { device: "mac", sections: [noTask] },
  });

  const events = call(onRequestPost, env, "POST /api/pomodoro", {
    body: { device: "mac", events: [noDetail] },
  });

  assert.deepEqual(await expectJson(sections), { stored: { sections: 1, events: 0 } });
  assert.deepEqual(await expectJson(events), { stored: { sections: 0, events: 1 } });
  assert.deepEqual(await rows(env, "SELECT task FROM pomodoro_sections"), [{ task: "" }]);
  assert.deepEqual(await rows(env, "SELECT detail FROM pomodoro_events"), [{ detail: "" }]);
});

test.each([
  ["no rows at all", { device: "mac" }],
  ["two empty lists", { device: "mac", sections: [], events: [] }],
  ["a device name with a space", { device: "Work Mac", sections: [SECTION] }],
  [
    "a Section longer than a day",
    { device: "mac", sections: [{ ...SECTION, plannedMinutes: 24 * 60 + 1 }] },
  ],
  ["9 planned minutes", { device: "mac", sections: [{ ...SECTION, plannedMinutes: 9 }] }],
  ["an unknown outcome", { device: "mac", sections: [{ ...SECTION, outcome: "extended" }] }],
  [
    "an end before the start",
    { device: "mac", sections: [{ ...SECTION, endedAt: "2026-11-06T09:59:00-05:00" }] },
  ],
  [
    "a time with no offset",
    { device: "mac", sections: [{ ...SECTION, startedAt: "2026-11-06T10:00:00" }] },
  ],
  [
    "a Focus plan id that is not a UUID",
    { device: "mac", sections: [{ ...SECTION, focusPlanId: "plan-1" }] },
  ],
  [
    "a bad event type beside a good Section",
    { device: "mac", sections: [SECTION], events: [{ ...EVENT, type: "Tamper!" }] },
  ],
  ["an event time that is not a time", { device: "mac", events: [{ ...EVENT, at: "soon" }] }],
])("POST refuses %s and stores none of it", async (_case, body) => {
  const env = makeEnv();

  const res = await call(onRequestPost, env, "POST /api/pomodoro", { body });

  assert.equal(res.status, 400);
  assert.deepEqual(await rows(env, "SELECT id FROM pomodoro_sections"), []);
});

test("POST refuses a stranger", async () => {
  const res = await call(onRequestPost, makeEnv(), "POST /api/pomodoro", {
    body: upload,
    email: STRANGER,
  });

  assert.equal(res.status, 403);
});

const NTFY_URL = "https://ntfy.sh/holder-secret-topic";

const PHONE_TAMPER = {
  clientId: id(4),
  at: "2026-11-06T10:30:00-05:00",
  type: "tamper-blocker-disabled",
  detail: "The Orca blocker was turned off in Accessibility settings",
};

const { detail: _detail, ...NO_DETAIL_TAMPER } = { ...PHONE_TAMPER, clientId: id(6) };

const PHONE_BREAK = { ...EVENT, clientId: id(5), type: "break" };

const phoneUpload = { device: "phone", events: [PHONE_TAMPER, PHONE_BREAK] };

const PHONE_ALERT = {
  title: "Pomodoro tamper on phone",
  body: "tamper-blocker-disabled: The Orca blocker was turned off in Accessibility settings",
};

const ntfyOk = () => Promise.resolve(new Response("ok"));
const withNtfy = () => ({ ...makeEnv(), NTFY_URL });

describe("tamper alerts", () => {
  const accessFetch = fetch;
  let pushes: { title: string | null; body: string }[] = [];
  let ntfyAnswer: () => Promise<Response> = ntfyOk;

  beforeEach(() => {
    pushes = [];
    ntfyAnswer = ntfyOk;
    jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = urlOf(input);

        if (url !== NTFY_URL) return accessFetch(url, init);
        pushes.push({ title: new Headers(init.headers).get("Title"), body: sentText(init) });

        return ntfyAnswer();
      });
  });

  afterEach(() => jest.restoreAllMocks());

  test("the phone's new tamper events reach the holder's ntfy topic as one message, once", async () => {
    const env = withNtfy();
    const both = { ...phoneUpload, events: [...phoneUpload.events, NO_DETAIL_TAMPER] };

    const first = await expectJson(call(onRequestPost, env, "POST /api/pomodoro", { body: both }));
    const replay = call(onRequestPost, env, "POST /api/pomodoro", { body: both });

    assert.deepEqual(first, { stored: { sections: 0, events: 3 } });
    assert.deepEqual(await expectJson(replay), { stored: { sections: 0, events: 0 } });
    assert.deepEqual(pushes, [
      { ...PHONE_ALERT, body: `${PHONE_ALERT.body}\ntamper-blocker-disabled` },
    ]);
  });

  test("an upload with no tamper events pushes nothing", async () => {
    const res = call(onRequestPost, withNtfy(), "POST /api/pomodoro", {
      body: { device: "phone", events: [PHONE_BREAK] },
    });

    assert.deepEqual(await expectJson(res), { stored: { sections: 0, events: 1 } });
    assert.deepEqual(pushes, []);
  });

  test("a Mac's tamper events through /mac push nothing: its daemon alerts the holder itself", async () => {
    const res = await worker.fetch(
      apiRequest("POST", "https://x/api/pomodoro/mac", {
        headers: serviceTokenHeaders(),
        body: upload,
      }),
      withNtfy(),
    );

    assert.equal(res.status, 200);
    assert.deepEqual(pushes, []);
  });

  test("with no ntfy topic set, the phone's tamper events are still stored", async () => {
    const res = call(onRequestPost, makeEnv(), "POST /api/pomodoro", { body: phoneUpload });

    assert.deepEqual(await expectJson(res), { stored: { sections: 0, events: 2 } });
    assert.deepEqual(pushes, []);
  });

  test.each([
    ["an error reply", () => Promise.resolve(new Response("down", { status: 500 }))],
    ["a network error", () => Promise.reject(new TypeError("offline"))],
  ])(
    "after %s from ntfy, nothing is stored and the phone's retry pushes again",
    async (_case, failure) => {
      const env = withNtfy();
      ntfyAnswer = failure;

      const failed = await call(onRequestPost, env, "POST /api/pomodoro", { body: phoneUpload });

      assert.equal(failed.status, 502);
      assert.deepEqual(await rows(env, "SELECT type FROM pomodoro_events"), []);

      ntfyAnswer = () => Promise.resolve(new Response("ok"));
      const retry = call(onRequestPost, env, "POST /api/pomodoro", { body: phoneUpload });

      assert.deepEqual(await expectJson(retry), { stored: { sections: 0, events: 2 } });
      assert.deepEqual(pushes, [PHONE_ALERT, PHONE_ALERT]);
    },
  );
});
