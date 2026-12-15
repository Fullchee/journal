import assert from "node:assert/strict";
import { CreatedHabit, DurationsImported, HabitsRequest, MAX_BODY_BYTES, MISSED } from "@/core";

test.each([
  ["a check", { type: "check", date: "2026-11-02", habit: "run", on: true, count: 2 }],
  [
    "a Skip with its cause and note",
    {
      type: "check",
      date: "2026-11-02",
      habit: "run",
      on: true,
      count: MISSED,
      cause: "outside",
      note: "Flu",
    },
  ],
  ["a new Habit", { type: "habit", name: "Run 5 km" }],
  ["a Habit edit naming one field", { type: "habit", id: "run", priority: "high" }],
  ["a tree answer", { type: "tree", habit: "run", answer: "yes" }],
  ["a delete", { type: "delete-habit", id: "run" }],
  ["a Duration entry delete", { type: "delete-duration", entry: 4 }],
  [
    "a Duration entry",
    { type: "add-duration", habit: "sit", date: "2026-11-02", startTime: "07:30", minutes: 20 },
  ],
  [
    "an import",
    {
      type: "import-durations",
      habit: "sit",
      entries: [{ date: "2026-11-02", startTime: "23:59", minutes: 1440 }],
    },
  ],
  ["a Reschedule", { type: "reschedule", habit: "dentist", to: "2026-12-01", cause: "avoidance" }],
  ["an undone Reschedule", { type: "undo-reschedule", habit: "dentist", to: "2026-12-01" }],
])("HabitsRequest accepts %s", (_name, body) => {
  assert.equal(HabitsRequest.safeParse(body).success, true);
});

test.each([
  ["an unknown type", { type: "rename", id: "run" }],
  ["a check on a malformed date", { type: "check", date: "Nov 2", habit: "run", on: true }],
  ["a Habit id with capitals", { type: "delete-habit", id: "Run" }],
  [
    "a description over the body limit in UTF-8",
    { type: "habit", name: "Run", description: "é".repeat(MAX_BODY_BYTES / 2 + 1) },
  ],
  [
    "a Duration entry at 24:00",
    { type: "add-duration", habit: "sit", date: "2026-11-02", startTime: "24:00", minutes: 20 },
  ],
  [
    "a Duration entry over a day",
    { type: "add-duration", habit: "sit", date: "2026-11-02", startTime: "07:00", minutes: 1441 },
  ],
  ["an empty import", { type: "import-durations", habit: "sit", entries: [] }],
  [
    "a Reschedule to Feb 30",
    { type: "reschedule", habit: "dentist", to: "2027-02-30", cause: "avoidance" },
  ],
  ["a tree answer it doesn't know", { type: "tree", habit: "run", answer: "maybe" }],
  [
    "a Skip note over 2000 characters",
    { type: "check", date: "2026-11-02", habit: "run", on: true, note: "x".repeat(2001) },
  ],
])("HabitsRequest rejects %s", (_name, body) => {
  assert.equal(HabitsRequest.safeParse(body).success, false);
});

test("an import holds at most 5000 entries", () => {
  const entry = { date: "2026-11-02", startTime: "07:00", minutes: 30 };

  const imported = (count: number) => ({
    type: "import-durations",
    habit: "sit",
    entries: Array.from({ length: count }, () => entry),
  });

  assert.equal(HabitsRequest.safeParse(imported(5000)).success, true);
  assert.equal(HabitsRequest.safeParse(imported(5001)).success, false);
});

test("the replies parse a created Habit's id and an import's count", () => {
  assert.deepEqual(CreatedHabit.parse({ id: "run" }), { id: "run" });
  assert.deepEqual(DurationsImported.parse({ added: 3 }), { added: 3 });
});
