import assert from "node:assert/strict";
import { onRequestDelete, onRequestGet, onRequestPost, onRequestPut } from "@worker/api/notes";
import { onRequestGet as getSearch } from "@worker/api/search";
import { onRequestGet as getSessionBrief } from "@worker/api/session-brief";
import { onRequestGet as getWeeklyReview } from "@worker/api/weekly-review";
import type { Env } from "@worker/lib/env";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { sql } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

/** The `[type]/[[id]]` params for the Career notes route, or one note in it. */
const career = (id?: number) =>
  id === undefined ? { type: "career" } : { type: "career", id: [String(id)] };

const create = async (env: Env, title: string, body: string) => {
  const res = call(onRequestPost, env, "POST /api/notes/career", {
    body: { title, body },
    params: career(),
  });

  return (await expectJson(res, 201, z.object({ id: z.number() }))).id;
};

test("the owner creates a Career note and reads it back", async () => {
  const env = makeEnv();
  const id = await create(env, "promotions/2026 packet", "Led the launch");

  const { item } = await expectJson(
    call(onRequestGet, env, `GET /api/notes/career/${id}`, { params: career(id) }),
  );

  assert.deepEqual([item.title, item.body], ["promotions/2026 packet", "Led the launch"]);
});

test("Career notes list by title, without bodies", async () => {
  const env = makeEnv();
  await create(env, "skills/Writing", "a");
  await create(env, "Career", "b");

  const { items } = await expectJson(
    call(onRequestGet, env, "GET /api/notes/career", { params: career() }),
  );

  assert.deepEqual(
    items.map((item: { title: string }) => item.title),
    ["Career", "skills/Writing"],
  );
  assert.equal("body" in items[0], false);
});

test("a second Career note with the same title is a 409", async () => {
  const env = makeEnv();
  await create(env, "Career", "a");

  const res = await call(onRequestPost, env, "POST /api/notes/career", {
    body: { title: "Career" },
    params: career(),
  });

  assert.equal(res.status, 409);
});

test("the owner replaces a Career note's body, then deletes it", async () => {
  const env = makeEnv();
  const id = await create(env, "Career", "old");
  const path = `/api/notes/career/${id}`;
  const params = career(id);

  const saved = await expectJson(
    call(onRequestPut, env, `PUT ${path}`, { body: { body: "new" }, params }),
  );

  assert.equal(saved.item.body, "new");
  assert.equal((await call(onRequestDelete, env, `DELETE ${path}`, { params })).status, 204);
  assert.equal((await call(onRequestGet, env, `GET ${path}`, { params })).status, 404);
});

test("a stranger can neither read nor write Career notes", async () => {
  const env = makeEnv();
  const id = await create(env, "Career", "mine");

  const read = await call(onRequestGet, env, `GET /api/notes/career/${id}`, {
    email: STRANGER,
    params: career(id),
  });

  const write = await call(onRequestPost, env, "POST /api/notes/career", {
    body: { title: "X" },
    email: STRANGER,
    params: career(),
  });

  assert.equal(read.status, 403);
  assert.equal(write.status, 403);
});

const MARKER = "Zephyrine";

/** An owner's env holding a Career note with MARKER, and a model that records every prompt it gets. */
async function envWithCareerNote() {
  const env = makeEnv();
  const prompts: string[] = [];
  env.AI = {
    run: (_model, input) => {
      prompts.push(JSON.stringify(input));

      return Promise.resolve({ response: "" });
    },
  };
  await create(env, MARKER, `${MARKER} promotion story`);
  await sql(
    env,
    "INSERT INTO check_ins (checked_in_at, zone, score, note) VALUES ('2026-11-04T15:00:00Z', 'Rain', 4, 'calm')",
  );

  return { env, prompts };
}

test("Career notes stay out of the Session brief, Weekly review and search", async () => {
  const { env, prompts } = await envWithCareerNote();

  const responses = await Promise.all([
    call(getSessionBrief, env, "GET /api/session-brief?start=2026-11-02"),
    call(getWeeklyReview, env, "GET /api/weekly-review?week=2026-W45"),
    call(getSearch, env, "GET /api/search"),
    call(getSearch, env, `GET /api/search?q=${MARKER}`),
  ]);

  const texts = await Promise.all(responses.map((res) => res.text()));

  assert.deepEqual(
    responses.map((res) => res.status),
    [200, 200, 200, 200],
  );
  assert.equal(texts[2]?.includes("calm"), true, "unfiltered search returns the Check-in");

  for (const text of [...texts, ...prompts]) assert.equal(text.includes(MARKER), false, text);
});
