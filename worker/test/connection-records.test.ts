import assert from "node:assert/strict";
import {
  connectionsExist,
  createConnection,
  deleteConnection,
  updateConnection,
  type ConnectionChanges,
} from "@worker/lib/connection-records";
import type { Env } from "@worker/lib/env";
import { rows, withFailingStatement } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";

const NONE: ConnectionChanges = {
  updates: [],
  dates: undefined,
  circles: undefined,
  links: undefined,
  metThroughId: undefined,
};

const birthday = { label: "Birthday", date: "1990-05-01", yearly: true };

const failing = (env: Env, sql: RegExp): Env => ({ ...env, DB: withFailingStatement(env.DB, sql) });

const datesOf = (env: Env, id: number) =>
  rows(env, "SELECT label, date, yearly FROM connection_dates WHERE connection_id = ?", id);

const namesOf = (env: Env) => rows(env, "SELECT name FROM connections ORDER BY name");

async function created(env: Env, name: string, changes = NONE) {
  const id = await createConnection(env, name, changes);

  assert.ok(id !== "invalid" && id !== "duplicate");

  return id;
}

test("a create saves the row, dates, links and Circles together", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam");

  const priya = await created(env, "Priya", {
    ...NONE,
    updates: [{ column: "follow_ups", value: "Ask about the move" }],
    dates: [birthday],
    circles: ["Mahjong"],
    links: [{ id: sam, label: "partner" }],
  });

  assert.deepEqual(
    [
      await rows(env, "SELECT follow_ups AS followUps FROM connections WHERE id = ?", priya),
      await datesOf(env, priya),
      await rows(env, "SELECT connection_id AS a, other_id AS b, label FROM connection_links"),
      await rows(
        env,
        "SELECT name FROM connection_circles JOIN circles ON circles.id = circle_id WHERE connection_id = ?",
        priya,
      ),
    ],
    [
      [{ followUps: "Ask about the move" }],
      [{ label: "Birthday", date: "1990-05-01", yearly: 1 }],
      [{ a: sam, b: priya, label: "partner" }],
      [{ name: "Mahjong" }],
    ],
  );
});

test("a create whose Circle write fails saves nobody", async () => {
  const env = makeEnv();

  const id = await createConnection(failing(env, /INTO connection_circles/), "Sam", {
    ...NONE,
    circles: ["Mahjong"],
  });

  assert.deepEqual([id, await namesOf(env)], ["duplicate", []]);
});

test("a create with a taken name is a duplicate", async () => {
  const env = makeEnv();
  await created(env, "Sam");

  assert.equal(await createConnection(env, "Sam", NONE), "duplicate");
});

test("a create introduced by nobody is invalid and saves nobody", async () => {
  const env = makeEnv();

  const id = await createConnection(env, "Sam", { ...NONE, metThroughId: 99 });

  assert.deepEqual([id, await namesOf(env)], ["invalid", []]);
});

test("an update whose link write fails keeps the old dates", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam", { ...NONE, dates: [birthday] });
  const priya = await created(env, "Priya");

  const outcome = await updateConnection(failing(env, /INTO connection_links/), sam, {
    ...NONE,
    dates: [{ label: "Anniversary", date: "2020-06-01", yearly: true }],
    links: [{ id: priya, label: "partner" }],
  });

  assert.deepEqual(
    [outcome, await datesOf(env, sam)],
    ["duplicate", [{ label: "Birthday", date: "1990-05-01", yearly: 1 }]],
  );
});

test("an update replaces the dates and links from both sides", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam", { ...NONE, dates: [birthday] });
  await created(env, "Priya", { ...NONE, links: [{ id: sam, label: "partner" }] });

  const outcome = await updateConnection(env, sam, { ...NONE, dates: [], links: [] });

  assert.deepEqual(
    [outcome, await datesOf(env, sam), await rows(env, "SELECT * FROM connection_links")],
    ["saved", [], []],
  );
});

test("an update of nobody is missing and leaves no dates behind", async () => {
  const env = makeEnv();

  const outcome = await updateConnection(env, 99, { ...NONE, dates: [birthday] });

  assert.deepEqual([outcome, await datesOf(env, 99)], ["missing", []]);
});

test("an update linking a person to themselves is invalid", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam");

  assert.equal(
    await updateConnection(env, sam, { ...NONE, links: [{ id: sam, label: "self" }] }),
    "invalid",
  );
});

test("a delete whose row delete fails keeps the dates", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam", { ...NONE, dates: [birthday] });

  await assert.rejects(deleteConnection(failing(env, /^DELETE FROM connections /), sam));

  assert.equal((await datesOf(env, sam)).length, 1);
});

test("a delete removes the person and reports whether they existed", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam", { ...NONE, dates: [birthday] });

  assert.deepEqual(
    [await deleteConnection(env, sam), await deleteConnection(env, sam), await datesOf(env, sam)],
    [true, false, []],
  );
});

test("connectionsExist is true only when every id is saved", async () => {
  const env = makeEnv();
  const sam = await created(env, "Sam");

  assert.deepEqual(
    [
      await connectionsExist(env, []),
      await connectionsExist(env, [sam, sam]),
      await connectionsExist(env, [sam, 99]),
    ],
    [true, true, false],
  );
});
