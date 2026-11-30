import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "@worker/api/pomodoro/now";
import type { Env } from "@worker/lib/env";
import worker from "@worker/index";
import { call } from "@worker/test/helpers/api";
import { freezeDate } from "@worker/test/helpers/clock";
import { accessJwt, apiRequest, makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const serviceToken = { "Cf-Access-Jwt-Assertion": accessJwt({ common_name: "abc123.access" }) };

const MAC = "00000000-0000-4000-8000-000000000001";
const PHONE = "00000000-0000-4000-8000-000000000002";
const MAC_NEXT = "00000000-0000-4000-8000-000000000003";

// 10:00 in Toronto.
const at = (time: string) => `2026-11-06T${time}:00.000Z`;

beforeEach(() => freezeDate(Date.parse(at("15:00"))));

afterEach(() => jest.useRealTimers());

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
    apiRequest("POST", url, { headers: serviceToken, body: claim() }),
    env,
  );

  const read = await worker.fetch(apiRequest("GET", url, { headers: serviceToken }), env);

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
  await post(env, claim({ endedAt: at("15:09") }));

  const expected = section({ state: "break", endedAt: at("15:10"), endsAt: at("15:15") });

  assert.deepEqual(ended, { now: expected });
  assert.deepEqual(await now(env), { now: expected });
});

test("another device's claim during a Section loses, and gets the Section that won", async () => {
  const env = makeEnv();

  await post(env, claim());
  freezeDate(Date.parse(at("15:05")));
  const res = post(env, claim({ clientId: PHONE, device: "phone", startedAt: at("15:05") }));

  assert.deepEqual(await expectJson(res, 409), { error: "not claimed", now: section() });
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
  assert.deepEqual(await expectJson(macRes, 409), { error: "not claimed", now: won });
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

  assert.deepEqual(await expectJson(stale, 409), { error: "not claimed", now: { state: "idle" } });
  assert.deepEqual(await expectJson(lateEnd), { now: { state: "idle" } });
});

test("POST refuses a bad claim", async () => {
  const env = makeEnv();

  for (const body of [
    claim({ startedAt: at("15:03") }),
    claim({ endedAt: at("15:03") }),
    claim({ startedAt: at("14:50"), endedAt: at("14:40") }),
    claim({ startedAt: "2026-11-06T15:00:00" }),
    claim({ startedAt: "+010000-01-01T00:00:00Z" }),
    claim({ plannedMinutes: 46 }),
    claim({ plannedMinutes: 9 }),
    claim({ breakMinutes: 0 }),
    claim({ device: "Work Mac" }),
    claim({ label: "" }),
    claim({ clientId: "not-a-uuid" }),
  ]) {
    assert.equal((await post(env, body)).status, 400, JSON.stringify(body));
  }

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
