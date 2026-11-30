import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { beforeMigration, sqliteRows } from "@worker/test/helpers/d1";

const DROPPED = ["why", "cue", "routine", "reward", "obstacles", "replaces", "usual_where"];

const HABITS = `
INSERT INTO habits (id, name, description, why, cue, routine, reward, obstacles, usual_where, stacked_after, cue_type)
VALUES
  ('tea', 'Make tea', '', '', '', '', '', '[]', '', NULL, ''),
  ('stretch', 'Stretch', 'On the mat.', 'Less back pain', 'After tea', 'Ten minutes', 'Feel loose',
    '["no time","too tired"]', 'Living room', 'tea', 'stacked'),
  ('snack', 'Late snack', '', '', 'I''m bored', '', '', '[]', '', NULL, 'emotion'),
  ('walk', 'Walk', 'Around the block.', '', '', '', '', '[]', '', NULL, 'time');
INSERT INTO goals (id, title) VALUES (1, 'Move more');
INSERT INTO goal_habits (goal_id, habit_id, note) VALUES (1, 'stretch', 'daily'), (1, 'walk', '');
INSERT INTO habit_checks (habit, date, count) VALUES ('stretch', '2026-11-01', 1);
`;

const nonEmpty = (db: DatabaseSync) =>
  sqliteRows(
    db,
    "SELECT sum(why != '') AS why, sum(cue != '') AS cue, sum(routine != '') AS routine, " +
      "sum(reward != '') AS reward, sum(obstacles != '[]') AS obstacles, sum(usual_where != '') AS spot FROM habits",
  );

const labelled = (db: DatabaseSync) =>
  sqliteRows(
    db,
    "SELECT sum(description LIKE '%- **Why:** %') AS why, sum(description LIKE '%- **Cue:** %') AS cue, " +
      "sum(description LIKE '%- **Routine:** %') AS routine, sum(description LIKE '%- **Reward:** %') AS reward, " +
      "sum(description LIKE '%- **Obstacles:** %') AS obstacles, sum(description LIKE '%- **Usual spot:** %') AS spot FROM habits",
  );

function migrated() {
  const { db, migrate } = beforeMigration("0010_prune_habit_fields.sql");

  db.exec(HABITS);
  const before = nonEmpty(db);

  // The migration's one transaction is what lets its foreign key checks wait until commit.
  migrate();

  return { db, before };
}

test("the migration keeps every non-empty dropped value in the description", () => {
  const { db, before } = migrated();

  assert.deepEqual(labelled(db), before);

  assert.deepEqual(sqliteRows(db, "SELECT id, description FROM habits ORDER BY rowid"), [
    { id: "tea", description: "" },
    {
      id: "stretch",
      description: [
        "On the mat.",
        "",
        "- **Why:** Less back pain",
        "- **Cue:** After tea",
        "- **Routine:** Ten minutes",
        "- **Reward:** Feel loose",
        "- **Obstacles:** no time; too tired",
        "- **Usual spot:** Living room",
      ].join("\n"),
    },
    { id: "snack", description: "- **Cue:** I'm bored" },
    { id: "walk", description: "Around the block." },
  ]);
});

test("the migration drops the columns and keeps every link, order and record", () => {
  const { db } = migrated();

  const columns = new Set(
    sqliteRows(db, "SELECT name FROM pragma_table_info('habits')").map(({ name }) => name),
  );

  assert.deepEqual(
    DROPPED.filter((column) => columns.has(column)),
    [],
  );
  assert.deepEqual(
    sqliteRows(db, "SELECT id, stacked_after, cue_type FROM habits ORDER BY rowid"),
    [
      { id: "tea", stacked_after: null, cue_type: "" },
      { id: "stretch", stacked_after: "tea", cue_type: "stacked" },
      { id: "snack", stacked_after: null, cue_type: "emotion" },
      { id: "walk", stacked_after: null, cue_type: "time" },
    ],
  );
  assert.deepEqual(
    sqliteRows(db, "SELECT goal_id, habit_id, note FROM goal_habits ORDER BY habit_id"),
    [
      { goal_id: 1, habit_id: "stretch", note: "daily" },
      { goal_id: 1, habit_id: "walk", note: "" },
    ],
  );
  assert.deepEqual(sqliteRows(db, "SELECT count(*) AS n FROM habit_checks"), [{ n: 1 }]);
  assert.deepEqual(sqliteRows(db, "PRAGMA foreign_key_check"), []);
  assert.throws(() =>
    db.exec("INSERT INTO habits (id, name, stacked_after) VALUES ('x', 'X', 'gone')"),
  );
});
