import assert from "node:assert/strict";
import {
  onRequestPatch as patchCheckIn,
  onRequestPost as postCheckIn,
} from "@worker/api/check-ins";
import { onRequestPost as postHabit } from "@worker/api/habits";
import { onRequestGet as search } from "@worker/api/search";
import type { Env } from "@worker/lib/env";
import { CheckIn, Habit } from "@/core";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const CreatedCheckIn = z.object({ id: z.number() });

const SearchBody = z.object({ habits: z.array(Habit), checkIns: z.array(CheckIn) });

const HYPERFOCUS = {
  type: "habit",
  name: "Hyperfocus on the wrong thing",
  description: "Locks me onto a non-priority.",
  places: ["Library"],
  kind: "bad",
};

const findAll = async (env: Env, qs: string) =>
  expectJson(call(search, env, `GET /api/search?${qs}`), 200, SearchBody);

const checkIn = async (env: Env, body: { score: number; note?: string }) =>
  expectJson(call(postCheckIn, env, "POST /api/check-ins", { body }), 201, CreatedCheckIn);

test("search by text matches Check-in notes and habit descriptions", async () => {
  const env = makeEnv();

  const ci = await checkIn(env, { score: 2, note: "stuck building dashboard" });

  await call(postHabit, env, "POST /api/habits", { body: HYPERFOCUS });

  assert.deepEqual(
    (await findAll(env, "q=dashboard")).checkIns.map((c) => c.id),
    [ci.id],
  );
  assert.equal((await findAll(env, "q=non-priority")).habits.length, 1);
});

const HABIT_QUERIES: [string, string, string[]][] = [
  ["name_any_case", "HYPERFOCUS", [HYPERFOCUS.name]],
  ["places", "library", [HYPERFOCUS.name]],
  ["wildcard_is_literal", "%", []],
];

for (const [id, q, names] of HABIT_QUERIES) {
  test(`search filters habits by text: ${id}`, async () => {
    const env = makeEnv();
    await call(postHabit, env, "POST /api/habits", { body: HYPERFOCUS });
    const { habits } = await findAll(env, new URLSearchParams({ q }).toString());
    assert.deepEqual(
      habits.map((h) => h.name),
      names,
    );
  });
}

test("search matches non-ASCII letters only in the same case", async () => {
  const env = makeEnv();
  await call(postHabit, env, "POST /api/habits", { body: { ...HYPERFOCUS, name: "École run" } });
  const { habits } = await findAll(env, new URLSearchParams({ q: "école" }).toString());
  assert.deepEqual(habits, []);
});

test("search returns a Check-in with its Tense and Low amounts", async () => {
  const env = makeEnv();

  const ci = await checkIn(env, { score: 4, note: "edgy" });

  await call(patchCheckIn, env, "PATCH /api/check-ins", { body: { id: ci.id, tense: 2, low: 0 } });

  const [hit] = (await findAll(env, "q=edgy")).checkIns;
  assert.deepEqual([hit?.tense, hit?.low], [2, 0]);
});

test("search matches a Check-in by its Parts' current names and by Self", async () => {
  const env = makeEnv();

  const named = await checkIn(env, { score: 4 });

  const self = await checkIn(env, { score: 5 });

  // The test seed adds Doer as Part 2.
  await call(patchCheckIn, env, "PATCH /api/check-ins", {
    body: { id: named.id, parts: [{ id: 2, name: "Doer" }] },
  });
  await call(patchCheckIn, env, "PATCH /api/check-ins", {
    body: { id: self.id, inControl: "Self" },
  });
  await sql(env, "UPDATE parts SET name = 'Achiever' WHERE id = 2");

  const ids = async (q: string) => (await findAll(env, `q=${q}`)).checkIns.map((c) => c.id);

  assert.deepEqual(await ids("achiever"), [named.id]);
  assert.deepEqual(await ids("doer"), []);
  assert.deepEqual(await ids("self"), [self.id]);
});

test("an empty search lists every habit", async () => {
  const env = makeEnv();
  await call(postHabit, env, "POST /api/habits", { body: HYPERFOCUS });
  assert.ok((await findAll(env, "q=")).habits.length > 1);
});
