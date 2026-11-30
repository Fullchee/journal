import assert from "node:assert/strict";
import { beforeMigration, sqliteRows as rows } from "@worker/test/helpers/d1";

test("goal_targets keeps its rows and accepts focus time", () => {
  const { db, migrate } = beforeMigration("0014_focus_time_target.sql");

  db.exec(`INSERT INTO goals (id, title) VALUES (1, 'Screens'), (2, 'Deep work');
    INSERT INTO goal_targets (goal_id, measure, number, direction, period, start)
    VALUES (1, 'screen-time', 180, 'limit', 'week', '2026-11-01');`);
  migrate();
  db.exec(`INSERT INTO goal_targets (goal_id, measure, number, period, start)
    VALUES (2, 'focus-time', 600, 'week', '2026-11-29');`);

  assert.deepEqual(
    rows(db, "SELECT goal_id, measure, number, direction FROM goal_targets ORDER BY goal_id"),
    [
      { goal_id: 1, measure: "screen-time", number: 180, direction: "limit" },
      { goal_id: 2, measure: "focus-time", number: 600, direction: "minimum" },
    ],
  );
  assert.throws(() =>
    db.exec(
      "INSERT INTO goal_targets (goal_id, measure, period, start) VALUES (1, 'steps', 'week', '2026-11-29')",
    ),
  );
});
