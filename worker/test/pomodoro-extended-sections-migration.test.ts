import assert from "node:assert/strict";
import { beforeMigration, sqliteRows } from "@worker/test/helpers/d1";

test("both Pomodoro tables keep their rows and accept a Section longer than 45 minutes", () => {
  const { db, migrate } = beforeMigration("0015_pomodoro_extended_sections.sql");

  db.exec(`INSERT INTO pomodoro_sections
      (client_id, device, focus_plan_id, task, label, planned_minutes, started_at, ended_at, outcome)
    VALUES ('a', 'mac', 'p', 'Write', 'Draft', 25, '2026-11-06T10:00:00Z', '2026-11-06T10:25:00Z', 'done');
    INSERT INTO pomodoro_now
      (id, client_id, device, label, planned_minutes, break_minutes, started_at, ended_at, break_ends_at)
    VALUES (1, 'a', 'mac', 'Draft', 25, 5, '2026-11-06T10:00:00Z', NULL, '2026-11-06T10:30:00Z');`);
  migrate();
  db.exec(`INSERT INTO pomodoro_sections
      (client_id, device, focus_plan_id, label, planned_minutes, started_at, ended_at, outcome)
    VALUES ('b', 'mac', 'p', 'Review', 135, '2026-11-06T11:00:00Z', '2026-11-06T13:15:00Z', 'done');
    UPDATE pomodoro_now SET planned_minutes = 55;`);

  assert.deepEqual(
    sqliteRows(
      db,
      "SELECT client_id, task, label, planned_minutes FROM pomodoro_sections ORDER BY client_id",
    ),
    [
      { client_id: "a", task: "Write", label: "Draft", planned_minutes: 25 },
      { client_id: "b", task: "", label: "Review", planned_minutes: 135 },
    ],
  );
  assert.deepEqual(
    sqliteRows(db, "SELECT client_id, planned_minutes, break_ends_at FROM pomodoro_now"),
    [{ client_id: "a", planned_minutes: 55, break_ends_at: "2026-11-06T10:30:00Z" }],
  );
});
