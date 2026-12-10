import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "@worker/api/pomodoro/now";
import type { Env } from "@worker/lib/env";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { freezeDate, freezeEachTestAt } from "@worker/test/helpers/clock";
import { apiRequest, makeEnv, serviceTokenHeaders, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const MAC = "00000000-0000-4000-8000-000000000001";
const PHONE = "00000000-0000-4000-8000-000000000002";
const MAC_NEXT = "00000000-0000-4000-8000-000000000003";

// 10:00 in Toronto.
const at = (time: string) => `2026-11-06T${time}:00.000Z`;

freezeEachTestAt("2026-11-06", "15:00");

const claim = (overrides: Record<string, string | number | null> = {}) => ({
  clientId: MAC,
  device: "mac",
  label: "Write the spec",
  plannedMinutes: 25,
  breakMinutes: 5,
  startedAt: at("15:00"),
  ...overrides,
});

const post = (env: Env, body: ReturnType<typeof claim>) =>
  call(onRequestPost, env, "POST /api/pomodoro/now", { body });

const now = async (env: Env) => expectJson(call(onRequestGet, env, "GET /api/pomodoro/now"));

const section = (overrides: Record<string, string | number | null> = {}) => ({
  state: "section",
  clientId: MAC,
  device: "mac",
  label: "Write the spec",
  plannedMinutes: 25,
  breakMinutes: 5,
  startedAt: at("15:00"),
  endedAt: null,
  endsAt: at("15:25"),
  ...overrides,
});

test("nothing runs before the first claim", async () => {
  assert.deepEqual(await now(makeEnv()), { now: { state: "idle" } });
});

test("a claim starts a Section that every device reads", async () => {
  const env = makeEnv();

  const res = post(env, claim());

  assert.deepEqual(await expectJson(res), { now: section() });
  assert.deepEqual(await now(env), { now: section() });
});

test("a Mac claims and reads through /mac with a service token", async () => {
  const env = makeEnv();
  const url = "https://x/api/pomodoro/now/mac";

  const posted = await worker.fetch(
    apiRequest("POST", url, { headers: serviceTokenHeaders(), body: claim() }),
    env,
  );

  const read = await worker.fetch(apiRequest("GET", url, { headers: serviceTokenHeaders() }), env);

  assert.equal(posted.status, 200);
  assert.deepEqual(await expectJson(read), { now: section() });
});

test("the timeline moves to the Break when the Section's minutes run out, then to idle", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:26")));
  assert.deepEqual(await now(env), { now: section({ state: "break", endsAt: at("15:30") }) });

  freezeDate(Date.parse(at("15:30")));
  assert.deepEqual(await now(env), { now: { state: "idle" } });
});

test("finishing early starts the Break early, and a second end changes nothing", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:10")));
  const early = claim({ endedAt: at("15:10") });
  const ended = await expectJson(post(env, early));
  await post(env, claim({ plannedMinutes: 55, endedAt: at("15:09") }));

  const expected = section({ state: "break", endedAt: at("15:10"), endsAt: at("15:15") });

  assert.deepEqual(ended, { now: expected });
  assert.deepEqual(await now(env), { now: expected });
});

test("an extension's repeat claim moves the running Section's end and Break", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:20")));
  const extended = await expectJson(post(env, claim({ plannedMinutes: 55, breakMinutes: 10 })));

  const expected = section({ plannedMinutes: 55, breakMinutes: 10, endsAt: at("15:55") });

  assert.deepEqual(extended, { now: expected });
  assert.deepEqual(await now(env), { now: expected });
});

test("another device's claim during a Section loses, and gets the Section that won", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:05")));
  const res = post(env, claim({ clientId: PHONE, device: "phone", startedAt: at("15:05") }));

  assert.deepEqual(await expectJson(res), { now: section() });
});

test("a device's next Section replaces its own Break, even with its clock ahead", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:29")));
  const next = claim({ clientId: MAC_NEXT, startedAt: at("15:30") });
  const res = post(env, next);

  assert.deepEqual(await expectJson(res), {
    now: section({ clientId: MAC_NEXT, startedAt: at("15:30"), endsAt: at("15:55") }),
  });
});

test("two offline starts: the earlier started_at wins", async () => {
  const env = makeEnv();
  const phone = claim({ clientId: PHONE, device: "phone", startedAt: at("14:58") });

  await post(env, claim());
  const phoneRes = await expectJson(post(env, phone));
  const macRes = post(env, claim());

  const won = section({
    clientId: PHONE,
    device: "phone",
    startedAt: at("14:58"),
    endsAt: at("15:23"),
  });

  assert.deepEqual(phoneRes, { now: won });
  assert.deepEqual(await expectJson(macRes), { now: won });
});

test("another device claims once the last Break is over", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:30")));
  const res = post(env, claim({ clientId: PHONE, device: "phone", startedAt: at("15:30") }));

  assert.deepEqual(await expectJson(res), {
    now: section({
      clientId: PHONE,
      device: "phone",
      startedAt: at("15:30"),
      endsAt: at("15:55"),
    }),
  });
});

test("a claim whose Break is already over claims nothing, but still records its own end", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("16:00")));
  const stale = post(env, claim({ clientId: PHONE, device: "phone", startedAt: at("14:00") }));
  const lateEnd = post(env, claim({ endedAt: at("15:20") }));

  assert.deepEqual(await expectJson(stale), { now: { state: "idle" } });
  assert.deepEqual(await expectJson(lateEnd), { now: { state: "idle" } });
});

test("a late end report after another device took the timeline succeeds, with the other device's Section", async () => {
  const env = makeEnv();
  const phone = claim({ clientId: PHONE, device: "phone", startedAt: at("15:30") });

  await post(env, claim());
  freezeDate(Date.parse(at("15:30")));
  await post(env, phone);
  const lateEnd = post(env, claim({ endedAt: at("15:25") }));

  assert.deepEqual(await expectJson(lateEnd), {
    now: section({ clientId: PHONE, device: "phone", startedAt: at("15:30"), endsAt: at("15:55") }),
  });
});

test.each([
  ["a start over 2 minutes ahead", claim({ startedAt: at("15:03") })],
  ["an end over 2 minutes ahead", claim({ endedAt: at("15:03") })],
  ["an end before the start", claim({ startedAt: at("14:50"), endedAt: at("14:40") })],
  ["a time with no offset", claim({ startedAt: "2026-11-06T15:00:00" })],
  ["a year past 9999", claim({ startedAt: "+010000-01-01T00:00:00Z" })],
  ["a Section longer than a day", claim({ plannedMinutes: 24 * 60 + 1 })],
  ["9 planned minutes", claim({ plannedMinutes: 9 })],
  ["a Break of 0 minutes", claim({ breakMinutes: 0 })],
  ["a device name with a space", claim({ device: "Work Mac" })],
  ["an empty label", claim({ label: "" })],
  ["a client id that is not a UUID", claim({ clientId: "not-a-uuid" })],
])("POST refuses %s and claims nothing", async (_case, body) => {
  const env = makeEnv();

  assert.equal((await post(env, body)).status, 400);
  assert.deepEqual(await now(env), { now: { state: "idle" } });
});

test("a clock up to 2 minutes ahead still claims", async () => {
  const env = makeEnv();

  const res = post(env, claim({ startedAt: at("15:02") }));

  assert.equal((await res).status, 200);
});

test("both refuse a stranger and a request without a token", async () => {
  const env = makeEnv();

  const statuses = await Promise.all([
    call(onRequestGet, env, "GET /api/pomodoro/now", { email: STRANGER }),
    call(onRequestGet, env, "GET /api/pomodoro/now", { email: null }),
    call(onRequestPost, env, "POST /api/pomodoro/now", { body: claim(), email: STRANGER }),
    call(onRequestPost, env, "POST /api/pomodoro/now", { body: claim(), email: null }),
  ]);

  assert.deepEqual(
    statuses.map((res) => res.status),
    [403, 401, 403, 401],
  );
});
