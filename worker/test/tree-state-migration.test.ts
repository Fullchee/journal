import assert from "node:assert/strict";
import { beforeMigration, sqliteRows as rows } from "@worker/test/helpers/d1";

test("a Habit stored as a tree stays one from the migration day; every other Stage is dropped", () => {
  const { db, migrate } = beforeMigration("0012_tree_state.sql");

  db.exec(
    `INSERT INTO habits (id, name, stage) VALUES ('tea', 'Make tea', 'tree'), ('walk', 'Walk', 'plant');`,
  );
  migrate();

  const today = rows(db, "SELECT date('now', '-5 hours') AS day")[0]?.["day"];

  assert.deepEqual(rows(db, "SELECT id, trees, tree_ask_from FROM habits ORDER BY id"), [
    { id: "tea", trees: JSON.stringify([{ start: today, end: null }]), tree_ask_from: null },
    { id: "walk", trees: "[]", tree_ask_from: null },
  ]);
  assert.equal(
    rows(db, "PRAGMA table_info(habits)").some(({ name }) => name === "stage"),
    false,
  );
});
