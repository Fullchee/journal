import assert from "node:assert/strict";
import type { Env } from "@worker/lib/env";
import { onRequestGet as getBusy } from "@worker/api/plan/busy";
import { onRequestPost as postBlocks } from "@worker/api/plan/blocks";
import { call } from "@worker/test/helpers/api";
import worker from "@worker/index";
import { accessJwt, apiRequest, makeEnv, STRANGER } from "@worker/test/helpers/env";
import { sentText, urlOf } from "@worker/test/helpers/fetch";
import { expectJson } from "@worker/test/helpers/json";

const connected = (): Env => ({
  ...makeEnv(),
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  GOOGLE_REFRESH_TOKEN: "refresh",
});

const accessFetch = fetch;
const calls: { url: string; method: string; body: unknown }[] = [];

// Google and Todoist both answer; Access certs still come from the helper.
jest
  .spyOn(globalThis, "fetch")
  .mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = urlOf(input);

    const external = /googleapis\.com|todoist\.com/.test(url);

    if (!external) return accessFetch(url, init);

    calls.push({
      url,
      method: init.method ?? "GET",
      // The token request sends a form; every calendar and Todoist call sends JSON.
      body: url.includes("/token") ? null : JSON.parse(sentText(init)),
    });

    if (url.includes("/token")) return Response.json({ access_token: "tok" });

    if (url.includes("freeBusy")) {
      return Response.json({
        calendars: {
          primary: { busy: [{ start: "2026-11-06T15:00:00Z", end: "2026-11-06T16:00:00Z" }] },
        },
      });
    }

    return Response.json({});
  });

afterEach(() => {
  calls.length = 0;
});

const BLOCKS = {
  day: "2026-11-06",
  blocks: [
    {
      label: "09:00–10:30 block",
      start: 540,
      end: 630,
      taskIds: ["a", "b"],
      description: "- A\n- B",
    },
  ],
};

test("busy returns the day's busy intervals", async () => {
  const body = await expectJson(call(getBusy, connected(), "GET /api/plan/busy?day=2026-11-06"));

  assert.deepEqual(body, {
    status: "ok",
    busy: [{ start: "2026-11-06T15:00:00Z", end: "2026-11-06T16:00:00Z" }],
  });
});

test("busy says 'not-connected' without a refresh token, never an empty day", async () => {
  const body = await expectJson(call(getBusy, makeEnv(), "GET /api/plan/busy?day=2026-11-06"));

  assert.deepEqual(body, { status: "not-connected" });
  assert.equal(calls.length, 0);
});

test("busy rejects a bad day", async () => {
  assert.equal((await call(getBusy, connected(), "GET /api/plan/busy?day=tomorrow")).status, 400);
});

test("blocks add one event per block, then set each task's time", async () => {
  const body = await expectJson(
    call(postBlocks, connected(), "POST /api/plan/blocks", { body: BLOCKS }),
  );

  assert.deepEqual(body, { status: "ok", events: 1, tasks: 2 });

  const writes = calls.filter((c) => c.method === "POST" && !c.url.includes("/token"));

  assert.deepEqual(
    writes.map((c) => c.url.split("/").at(-1)),
    ["events", "a", "b"],
  );

  assert.deepEqual(writes[0]!.body, {
    summary: "09:00–10:30 block",
    description: "- A\n- B",
    start: { dateTime: "2026-11-06T14:00:00.000Z" },
    end: { dateTime: "2026-11-06T15:30:00.000Z" },
  });

  assert.deepEqual(writes[1]!.body, { due_datetime: "2026-11-06T14:00:00.000Z" });
});

test("blocks write nothing when the calendar is not connected", async () => {
  const body = await expectJson(
    call(postBlocks, makeEnv(), "POST /api/plan/blocks", { body: BLOCKS }),
  );

  assert.deepEqual(body, { status: "not-connected" });
  assert.equal(calls.length, 0);
});

test("blocks answer 502 and change no task when Google fails", async () => {
  jest
    .mocked(fetch)
    .mockImplementationOnce(() => Promise.resolve(Response.json({ access_token: "tok" })))
    .mockImplementationOnce(() => Promise.resolve(new Response("down", { status: 500 })));

  const body = await expectJson(
    call(postBlocks, connected(), "POST /api/plan/blocks", { body: BLOCKS }),
    502,
  );

  assert.deepEqual(body, { status: "unreachable" });
});

test("busy rejects a missing day and a stranger", async () => {
  const noDay = await call(getBusy, connected(), "GET /api/plan/busy");
  const day = "GET /api/plan/busy?day=2026-11-06";
  const noToken = await call(getBusy, connected(), day, { email: null });
  const stranger = await call(getBusy, connected(), day, { email: STRANGER });

  assert.deepEqual([noDay.status, noToken.status, stranger.status], [400, 401, 403]);
});

test("blocks reject an invalid body and write nothing", async () => {
  const res = await call(postBlocks, connected(), "POST /api/plan/blocks", {
    body: {
      day: "2026-11-06",
      blocks: [{ label: "x", start: 600, end: 540, taskIds: [], description: "" }],
    },
  });

  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test("a Mac reads busy times through /mac with a service token", async () => {
  const res = await worker.fetch(
    apiRequest("GET", "https://x/api/plan/busy/mac?day=2026-11-06", {
      headers: { "Cf-Access-Jwt-Assertion": accessJwt({ common_name: "abc123.access" }) },
    }),
    connected(),
  );

  assert.deepEqual(await expectJson(res), {
    status: "ok",
    busy: [{ start: "2026-11-06T15:00:00Z", end: "2026-11-06T16:00:00Z" }],
  });
});
