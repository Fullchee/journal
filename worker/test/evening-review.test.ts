import assert from "node:assert/strict";
import { MISSED } from "@/core";
import * as calendarLinks from "@worker/api/calendar-links";
import * as eveningReview from "@worker/api/evening-review";
import { onRequestPost as postHabits } from "@worker/api/habits";
import type { Env, Json } from "@worker/lib/env";
import { EVENING_REVIEW_CRON } from "@worker/lib/crons";
import worker from "@worker/index";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { rows, sql } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";
import { urlOf } from "@worker/test/helpers/fetch";
import { expectJson } from "@worker/test/helpers/json";

const DAY = "2026-11-12";

const accessFetch = fetch;
let items: Json[] = [];
let calendarDown = false;
let calendarCalls = 0;
let deleted: string[] = [];

// Google answers from `items`; Access certs still come from the helper.
jest
  .spyOn(globalThis, "fetch")
  .mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = urlOf(input);

    if (!url.includes("googleapis.com")) return accessFetch(url, init);

    if (url.includes("/token")) return Response.json({ access_token: "tok" });

    calendarCalls += 1;

    if (calendarDown) return new Response("", { status: 503 });

    if (init.method === "DELETE") {
      deleted.push(url);

      return new Response(null, { status: 204 });
    }

    if (url.includes("/users/me/calendarList"))
      return Response.json({ items: [{ id: "me@x", summary: "Me", accessRole: "owner" }] });

    return Response.json({ items });
  });

beforeEach(() => {
  items = [];
  calendarDown = false;
  calendarCalls = 0;
  deleted = [];
});

async function connected() {
  const env = {
    ...makeEnv(),
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_REFRESH_TOKEN: "refresh",
  } satisfies Env;

  await env.DB.exec(
    "INSERT INTO habits (id, name, record) VALUES ('t-gym', 'Gym', 'check'), ('t-sit', 'Sit', 'count'), ('t-run', 'Run', 'duration');",
  );

  return env;
}

const instance = (id: string, series: string, start: string, end: string): Json => ({
  id,
  recurringEventId: series,
  summary: `${series} event`,
  start: { dateTime: start },
  end: { dateTime: end },
});

const removed = (id: string, series: string, start: string): Json => ({
  id,
  status: "cancelled",
  recurringEventId: series,
  originalStartTime: { dateTime: start },
});

const link = (env: Env, habit: string, seriesId: string, over: Record<string, Json> = {}) =>
  call(calendarLinks.onRequestPost, env, "POST /api/calendar-links", {
    body: {
      type: "link",
      habit,
      calendarId: "me@x",
      seriesId,
      summary: seriesId,
      assumeDone: true,
      ownCalendar: true,
      ...over,
    },
  });

const confirm = (env: Env, answers: Json[] = []) =>
  call(eveningReview.onRequestPost, env, "POST /api/evening-review", {
    body: { day: DAY, answers },
  });

const Others = z.object({ others: z.unknown() });
const Reviewed = z.object({ reviewed: z.boolean() });

test("the link API lists links and the series picker", async () => {
  const env = await connected();

  items = [instance("g1", "gym-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:30:00-05:00")];
  assert.equal((await link(env, "t-gym", "gym-series")).status, 204);

  const res = call(calendarLinks.onRequestGet, env, "GET /api/calendar-links?series=1");

  assert.deepEqual(await expectJson(res), {
    links: [
      {
        habit: "t-gym",
        calendarId: "me@x",
        seriesId: "gym-series",
        summary: "gym-series",
        assumeDone: true,
        ownCalendar: true,
      },
    ],
    series: {
      status: "ok",
      value: [
        {
          calendarId: "me@x",
          calendarName: "Me",
          seriesId: "gym-series",
          summary: "gym-series event",
          ownCalendar: true,
          count: 1,
        },
      ],
    },
  });
});

test("the link API reads no calendar unless asked for the series", async () => {
  const env = await connected();

  const res = call(calendarLinks.onRequestGet, env, "GET /api/calendar-links");

  assert.deepEqual(await expectJson(res), { links: [] });
  assert.equal(calendarCalls, 0);
});

test("linking a series again moves it to the new Habit; unlinking removes it", async () => {
  const env = await connected();

  await link(env, "t-gym", "s");
  await link(env, "t-sit", "s", { assumeDone: false, ownCalendar: false });
  assert.deepEqual(
    await rows(env, "SELECT habit, assume_done, own_calendar FROM habit_calendar_links"),
    [{ habit: "t-sit", assume_done: 0, own_calendar: 0 }],
  );

  assert.equal(
    (
      await call(calendarLinks.onRequestPost, env, "POST /api/calendar-links", {
        body: { type: "unlink", calendarId: "me@x", seriesId: "s" },
      })
    ).status,
    204,
  );
  assert.deepEqual(await rows(env, "SELECT * FROM habit_calendar_links"), []);
});

test("a link to a missing Habit or a bad body is refused", async () => {
  const env = await connected();

  assert.equal((await link(env, "nope", "s")).status, 400);
  assert.equal(
    (
      await call(calendarLinks.onRequestPost, env, "POST /api/calendar-links", {
        body: { type: "link" },
      })
    ).status,
    400,
  );
});

test("deleting a Habit deletes its links", async () => {
  const env = await connected();

  await link(env, "t-gym", "s");
  await call(postHabits, env, "POST /api/habits", { body: { type: "delete-habit", id: "t-gym" } });

  assert.deepEqual(await rows(env, "SELECT * FROM habit_calendar_links"), []);
});

test("confirming a Day with no links reads no calendar and leaves it open", async () => {
  const env = await connected();

  assert.deepEqual(
    await expectJson(call(eveningReview.onRequestGet, env, `GET /api/evening-review?day=${DAY}`)),
    {
      status: "ok",
      day: DAY,
      reviewed: false,
      events: [],
      others: [],
      notes: [],
    },
  );
  calendarCalls = 0;
  assert.equal((await confirm(env)).status, 204);
  assert.equal(calendarCalls, 0);
  assert.deepEqual(await rows(env, "SELECT * FROM evening_reviews"), []);
});

test("the review lists the Day's linked instances in Toronto time, removed ones included", async () => {
  const env = await connected();

  await link(env, "t-gym", "gym-series", { ownCalendar: false });
  await link(env, "t-run", "run-series", { assumeDone: false });
  items = [
    removed("g0", "gym-series", "2026-11-12T07:00:00-05:00"),
    instance("g1", "gym-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:30:00-05:00"),
    // 23:30 the Day before in Toronto, though it is the 12th in UTC.
    instance("late", "run-series", "2026-11-12T04:30:00Z", "2026-11-12T05:00:00Z"),
  ];

  assert.deepEqual(
    await expectJson(call(eveningReview.onRequestGet, env, `GET /api/evening-review?day=${DAY}`)),
    {
      status: "ok",
      day: DAY,
      reviewed: false,
      events: [
        {
          eventId: "g0",
          habit: "t-gym",
          habitName: "Gym",
          record: "check",
          summary: "gym-series",
          startTime: "07:00",
          minutes: 1,
          removed: true,
          assumeDone: true,
          ownCalendar: false,
        },
        {
          eventId: "g1",
          habit: "t-gym",
          habitName: "Gym",
          record: "check",
          summary: "gym-series event",
          startTime: "19:00",
          minutes: 90,
          removed: false,
          assumeDone: true,
          ownCalendar: false,
        },
      ],
      others: [],
      notes: [],
    },
  );
});

test("the review lists the Day's unlinked events, all-day ones without a time", async () => {
  const env = await connected();

  await link(env, "t-gym", "gym-series");
  items = [
    instance("g1", "gym-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:30:00-05:00"),
    {
      id: "lunch",
      summary: "Lunch with Sam",
      start: { dateTime: "2026-11-12T12:00:00-05:00" },
      end: { dateTime: "2026-11-12T13:00:00-05:00" },
    },
    { id: "holiday", start: { date: DAY }, end: { date: "2026-11-13" } },
  ];

  const body = await expectJson(
    call(eveningReview.onRequestGet, env, `GET /api/evening-review?day=${DAY}`),
    200,
    Others,
  );

  assert.deepEqual(body.others, [
    { eventId: "lunch", summary: "Lunch with Sam", time: { start: "12:00", end: "13:00" } },
    { eventId: "holiday", summary: "", time: null },
  ]);
});

test("the other events' calendar failure passes through with the notes", async () => {
  const env = await connected();

  calendarDown = true;

  assert.deepEqual(
    await expectJson(call(eveningReview.onRequestGet, env, `GET /api/evening-review?day=${DAY}`)),
    {
      status: "unreachable",
      notes: [],
    },
  );
});

test("deleting an event removes it from the primary calendar", async () => {
  const env = await connected();

  assert.equal(
    (
      await call(eveningReview.onRequestDelete, env, "DELETE /api/evening-review", {
        body: { eventId: "lunch 1" },
      })
    ).status,
    204,
  );
  assert.deepEqual(deleted, [
    "https://www.googleapis.com/calendar/v3/calendars/primary/events/lunch%201",
  ]);
});

test("a bad delete is refused, and a calendar failure passes through", async () => {
  const env = await connected();

  assert.equal(
    (await call(eveningReview.onRequestDelete, env, "DELETE /api/evening-review", { body: {} }))
      .status,
    400,
  );

  calendarDown = true;

  const res = await call(eveningReview.onRequestDelete, env, "DELETE /api/evening-review", {
    body: { eventId: "lunch" },
  });

  assert.deepEqual(await expectJson(res, 503), { status: "unreachable" });
});

test("a bad day is refused, and a calendar failure passes through", async () => {
  const env = await connected();

  assert.equal(
    (await call(eveningReview.onRequestGet, env, "GET /api/evening-review?day=2026-02-30")).status,
    400,
  );

  await link(env, "t-gym", "gym-series");
  calendarDown = true;

  await env.DB.exec(
    `INSERT INTO habit_checks (date, habit, count, note) VALUES ('${DAY}', 't-sit', 2, 'Body scan'), ('2026-11-13', 't-gym', 1, 'Next day')`,
  );

  assert.deepEqual(
    await expectJson(call(eveningReview.onRequestGet, env, `GET /api/evening-review?day=${DAY}`)),
    {
      status: "unreachable",
      notes: [{ name: "Sit", note: "Body scan" }],
    },
  );

  const res = await confirm(env);

  assert.deepEqual(await expectJson(res, 503), { status: "unreachable" });
});

test("confirming logs each Habit by its record style, Skips a not-done one, then locks the Day", async () => {
  const env = await connected();

  await link(env, "t-gym", "gym-series");
  await link(env, "t-sit", "sit-series");
  await link(env, "t-run", "run-series");
  items = [
    instance("g1", "gym-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:30:00-05:00"),
    instance("s1", "sit-series", "2026-11-12T07:00:00-05:00", "2026-11-12T08:00:00-05:00"),
    instance("s2", "sit-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:00:00-05:00"),
    instance("r1", "run-series", "2026-11-12T12:00:00-05:00", "2026-11-12T12:45:00-05:00"),
  ];

  assert.equal(
    (await confirm(env, [{ eventId: "g1", done: false, cause: "avoidance" }])).status,
    204,
  );

  assert.deepEqual(await rows(env, "SELECT habit, count FROM habit_checks ORDER BY habit"), [
    { habit: "t-gym", count: MISSED },
    { habit: "t-sit", count: 2 },
  ]);
  assert.deepEqual(await rows(env, "SELECT habit, cause FROM habit_skips"), [
    { habit: "t-gym", cause: "avoidance" },
  ]);
  assert.deepEqual(
    await rows(
      env,
      "SELECT habit, date, start_time, minutes, calendar_event_id FROM habit_durations",
    ),
    [{ habit: "t-run", date: DAY, start_time: "12:00", minutes: 45, calendar_event_id: "r1" }],
  );

  assert.equal((await confirm(env)).status, 409);

  const after = await expectJson(
    call(eveningReview.onRequestGet, env, `GET /api/evening-review?day=${DAY}`),
    200,
    Reviewed,
  );

  assert.equal(after.reviewed, true);
});

test("the review never overrides a Day already answered", async () => {
  const env = await connected();

  await sql(
    env,
    "INSERT INTO habit_checks (date, habit, count) VALUES (?1, 't-sit', 5), (?1, 't-gym', 1)",
    DAY,
  );
  await link(env, "t-sit", "sit-series");
  await link(env, "t-gym", "gym-series");
  items = [
    instance("s1", "sit-series", "2026-11-12T07:00:00-05:00", "2026-11-12T08:00:00-05:00"),
    instance("g1", "gym-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:00:00-05:00"),
  ];

  await confirm(env, [{ eventId: "g1", done: false, cause: "outside" }]);

  assert.deepEqual(await rows(env, "SELECT habit, count FROM habit_checks ORDER BY habit"), [
    { habit: "t-gym", count: 1 },
    { habit: "t-sit", count: 5 },
  ]);
  assert.deepEqual(await rows(env, "SELECT * FROM habit_skips"), []);
});

test("the morning cron confirms yesterday with the defaults", async () => {
  const env = await connected();

  await link(env, "t-gym", "gym-series");
  await link(env, "t-sit", "sit-series", { assumeDone: false });
  items = [
    instance("g1", "gym-series", "2026-11-12T19:00:00-05:00", "2026-11-12T20:00:00-05:00"),
    instance("s1", "sit-series", "2026-11-12T07:00:00-05:00", "2026-11-12T08:00:00-05:00"),
  ];

  const pending: Promise<unknown>[] = [];

  worker.scheduled(
    { cron: EVENING_REVIEW_CRON, scheduledTime: Date.parse("2026-11-13T08:47:00Z") },
    env,
    {
      waitUntil: (promise) => {
        pending.push(promise);
      },
    },
  );
  await Promise.all(pending);

  assert.deepEqual(await rows(env, "SELECT date, habit, count FROM habit_checks"), [
    { date: DAY, habit: "t-gym", count: 1 },
  ]);
  assert.deepEqual(await rows(env, "SELECT date FROM evening_reviews"), [{ date: DAY }]);
});
