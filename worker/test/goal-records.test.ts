import assert from "node:assert/strict";
import {
  answerTarget,
  createGoal,
  deleteGoal,
  moveGoal,
  pickGoal,
  updateGoal,
} from "@worker/lib/goal-records";
import type { D1, D1Statement } from "@worker/lib/env";
import { rows, sql, withFailingStatement } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";

const GOAL = { title: "Run a 10k", why: "", state: "active", parentId: null } as const;

const stateOf = (db: D1, id: number) =>
  rows({ DB: db }, "SELECT state, title FROM goals WHERE id = ?", id);

async function batched(db: D1, write: D1Statement[] | D1Statement | null) {
  assert.ok(write !== null);

  return db.batch([write].flat());
}

test("a Goal is created under a parent that exists, never under a missing one", async () => {
  const { DB } = makeEnv();

  const [run] = await batched(DB, await createGoal(DB, { ...GOAL, parentId: 1 }));

  assert.deepEqual(
    await rows(
      { DB },
      "SELECT title, parent_id AS parentId FROM goals WHERE id = ?",
      run?.meta.last_row_id ?? 0,
    ),
    [{ title: "Run a 10k", parentId: 1 }],
  );
  assert.equal(await createGoal(DB, { ...GOAL, title: "Swim", parentId: 999 }), null);
});

test("an update refuses a parent that would make a cycle and keeps the parent when none is sent", async () => {
  const { DB } = makeEnv();
  await sql({ DB }, "UPDATE goals SET parent_id = 1 WHERE id = 2");

  assert.equal(await updateGoal(DB, 1, { ...GOAL, parentId: 2 }), null);

  await batched(DB, await updateGoal(DB, 2, { ...GOAL, parentId: undefined }));

  assert.deepEqual(
    await rows({ DB }, "SELECT title, parent_id AS parentId FROM goals WHERE id = 2"),
    [{ title: "Run a 10k", parentId: 1 }],
  );
});

test("a close's moves revise, retire or achieve a Goal, and a carry writes nothing", async () => {
  const { DB } = makeEnv();

  await batched(DB, [
    ...moveGoal(DB, { goalId: 1, move: "revise", revision: "Screens off by 9", words: "" }),
    ...moveGoal(DB, { goalId: 2, move: "retire", words: "" }),
    ...moveGoal(DB, { goalId: 3, move: "achieve", words: "" }),
    pickGoal(DB, "Learn to swim", "2027-01-01"),
  ]);

  assert.deepEqual(moveGoal(DB, { goalId: 1, move: "carry", words: "" }), []);
  assert.deepEqual([await stateOf(DB, 1), await stateOf(DB, 2), await stateOf(DB, 3)].flat(), [
    { state: "active", title: "Screens off by 9" },
    { state: "retired", title: "Deliberate Work" },
    { state: "achieved", title: "Stretch Daily" },
  ]);
  assert.deepEqual(
    await rows({ DB }, "SELECT state, since FROM goals WHERE title = 'Learn to swim'"),
    [{ state: "active", since: "2027-01-01" }],
  );
});

async function seedLinkedGoal(db: D1) {
  await sql({ DB: db }, "INSERT INTO habits (id, name) VALUES ('stretch', 'Stretch')");
  await sql({ DB: db }, "INSERT INTO goal_habits (goal_id, habit_id) VALUES (1, 'stretch')");
  await sql(
    { DB: db },
    "INSERT INTO goal_targets (goal_id, measure, direction, period, start) VALUES (1, 'minutes', 'minimum', 'week', '2026-11-01')",
  );
  await sql({ DB: db }, "UPDATE goals SET parent_id = 1 WHERE id = 2");
}

const leftovers = (db: D1) =>
  Promise.all([
    rows({ DB: db }, "SELECT COUNT(*) AS n FROM goal_habits WHERE goal_id = 1"),
    rows({ DB: db }, "SELECT COUNT(*) AS n FROM goal_targets WHERE goal_id = 1"),
    rows({ DB: db }, "SELECT parent_id AS parentId FROM goals WHERE id = 2"),
    rows({ DB: db }, "SELECT COUNT(*) AS n FROM goals WHERE id = 1"),
  ]);

test("deleting a Goal removes its Habit links and Target and lifts its children to the top level", async () => {
  const { DB } = makeEnv();
  await seedLinkedGoal(DB);

  const runs = await DB.batch(deleteGoal(DB, 1));

  assert.equal(runs.at(-1)?.meta.changes, 1);
  assert.deepEqual(await leftovers(DB), [[{ n: 0 }], [{ n: 0 }], [{ parentId: null }], [{ n: 0 }]]);
});

test("a delete that fails part way keeps the Goal and everything that names it", async () => {
  const { DB } = makeEnv();
  await seedLinkedGoal(DB);
  const failing = withFailingStatement(DB, /^DELETE FROM goals WHERE/);

  await assert.rejects(failing.batch(deleteGoal(failing, 1)));

  assert.deepEqual(await leftovers(DB), [[{ n: 1 }], [{ n: 1 }], [{ parentId: 1 }], [{ n: 1 }]]);
});

const seedTarget = (db: D1, period: "deadline" | "week") =>
  sql(
    { DB: db },
    "INSERT INTO goal_targets (goal_id, measure, number, direction, period, deadline, start) VALUES (1, 'minutes', 150, 'minimum', ?1, CASE WHEN ?1 = 'deadline' THEN '2026-11-08' END, '2026-11-01')",
    period,
  );

test("Achieved at a deadline records the answer and achieves the Goal; a weekly Target changes neither", async () => {
  const weekly = makeEnv().DB;
  await seedTarget(weekly, "week");

  const [missed] = await weekly.batch(
    answerTarget(weekly, 1, { answer: "achieved", through: "2026-11-08" }),
  );

  assert.equal(missed?.meta.changes, 0);
  assert.deepEqual(await stateOf(weekly, 1), [{ state: "active", title: "Less Screen Time" }]);

  const { DB } = makeEnv();
  await seedTarget(DB, "deadline");
  await DB.batch(answerTarget(DB, 1, { answer: "achieved", through: "2026-11-08" }));

  assert.deepEqual(
    [
      await stateOf(DB, 1),
      await rows({ DB }, "SELECT reviewed_through AS through FROM goal_targets"),
    ].flat(),
    [{ state: "achieved", title: "Less Screen Time" }, { through: "2026-11-08" }],
  );
});

test("an Achieved answer that fails part way keeps the Target unanswered", async () => {
  const { DB } = makeEnv();
  await seedTarget(DB, "deadline");
  const failing = withFailingStatement(DB, /^UPDATE goals SET state/);

  await assert.rejects(
    failing.batch(answerTarget(failing, 1, { answer: "achieved", through: "2026-11-08" })),
  );

  assert.deepEqual(await rows({ DB }, "SELECT reviewed_through AS through FROM goal_targets"), [
    { through: null },
  ]);
});
