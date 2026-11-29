import assert from "node:assert/strict";
import { onRequestGet, onRequestPut } from "@worker/api/notes";
import type { Env } from "@worker/lib/env";
import { isNoteType } from "@/core";
import { call } from "@worker/test/helpers/api";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const seededEnv = async () => {
  const env = makeEnv();
  await sql(
    env,
    "INSERT INTO health_records (id, title, body) VALUES (1, 'Visit Prep', 'a'), (2, 'Medical History', 'b')",
  );

  return env;
};

const list = (env: Env) =>
  expectJson(
    call(onRequestGet, env, "GET /api/notes/health-records", {
      params: { type: "health-records" },
    }),
  );

test("health records are a note type the view accepts", () => {
  assert.equal(isNoteType("health-records"), true);
});

test("health records list by title", async () => {
  const { items } = await list(await seededEnv());
  assert.deepEqual(
    items.map((i: { title: string }) => i.title),
    ["Medical History", "Visit Prep"],
  );
});

test("the owner saves a health record's body", async () => {
  const saved = await expectJson(
    call(onRequestPut, await seededEnv(), "PUT /api/notes/health-records", {
      body: { body: "c" },
      params: { type: "health-records", id: ["2"] },
    }),
  );

  assert.equal(saved.item.title, "Medical History");
  assert.equal(saved.item.body, "c");
});
