import assert from "node:assert/strict";
import { draftOf } from "@worker/lib/log-draft";
import { ASK_AGAIN, type LogContext } from "@worker/lib/log-plan";
import { ModelReply, type ModelCreate } from "@worker/lib/log-thread";

const TODAY = "2026-11-06";

const ctx: LogContext = {
  habits: [
    { id: "youtube", name: "YouTube", kind: "bad", record: "duration", targetMinutes: 60 },
    { id: "pushups", name: "Push-ups", kind: "good", record: "count", targetMinutes: null },
  ],
  today: TODAY,
  time: "10:00",
};

const unclear = { type: "unclear", text: ASK_AGAIN.text };

const create = {
  name: "Reading",
  kind: "good",
  record: "duration",
  target_type: "weekly",
  target_count: 3,
};

const reading = {
  name: "Reading",
  kind: "good",
  record: "duration",
  target_minutes: 60,
  target_type: "weekly",
  target_count: 3,
  target_days: [],
};

test("a log reply keeps each known Habit and every valid field, with times as HH:MM", () => {
  const reply: ModelReply = {
    action: "log",
    log: [
      { habit: "youtube", date: "2026-11-05", start_time: "8:05", minutes: 30 },
      { habit: "pushups", count: 20 },
    ],
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "entries",
    entries: [
      { habit: "youtube", date: "2026-11-05", start_time: "08:05", minutes: 30 },
      { habit: "pushups", count: 20 },
    ],
  });
});

test("a log reply leaves an unknown Habit null for the owner to pick", () => {
  const reply: ModelReply = { action: "log", log: [{ habit: "reading", minutes: 20 }] };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "entries",
    entries: [{ habit: null, minutes: 20 }],
  });
});

test("a log reply drops each field the entry reader fails, instead of asking", () => {
  const reply: ModelReply = {
    action: "log",
    log: [{ habit: "youtube", date: "2026-11-07", start_time: "25:00", minutes: 0, count: 0 }],
  };

  assert.deepEqual(draftOf(reply, ctx), { type: "entries", entries: [{ habit: "youtube" }] });
});

test("a log reply drops a start time today that hasn't come yet, as Save would ask", () => {
  const reply: ModelReply = {
    action: "log",
    log: [{ habit: "youtube", start_time: "21:00", minutes: 30 }],
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "entries",
    entries: [{ habit: "youtube", minutes: 30 }],
  });
});

test("a log reply skips items that aren't objects", () => {
  const reply: ModelReply = { action: "log", log: [null, { habit: "pushups" }] };

  assert.deepEqual(draftOf(reply, ctx), { type: "entries", entries: [{ habit: "pushups" }] });
});

test("a log reply without items is unclear", () => {
  assert.deepEqual(draftOf({ action: "log", log: [] }, ctx), unclear);
  assert.deepEqual(draftOf({ action: "log", log: [null] }, ctx), unclear);
  assert.deepEqual(draftOf({ action: "log" }, ctx), unclear);
});

test("an ask reply picks the first known candidate and keeps the entry's valid fields", () => {
  const reply: ModelReply = {
    action: "ask",
    question: "Which Habit was that?",
    habits: ["reading", " YouTube "],
    entry: { start_time: "7:30", minutes: 45, date: "2026-11-09" },
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "entries",
    entries: [{ habit: "youtube", start_time: "07:30", minutes: 45 }],
  });
});

test("an ask reply reads candidate ids from options when habits is missing", () => {
  const reply: ModelReply = { action: "ask", options: ["pushups"], entry: { count: 5 } };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "entries",
    entries: [{ habit: "pushups", count: 5 }],
  });
});

test("an ask reply with no known candidate drafts its proposed Habit with the entry", () => {
  const reply: ModelReply = {
    action: "ask",
    question: "Which Habit was that?",
    habits: ["reading"],
    entry: { minutes: 20, start_time: "9:00", date: "2026-11-30" },
    create,
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "create",
    habit: reading,
    entry: { minutes: 20, start_time: "09:00" },
  });
});

test("an ask reply's entry fields override the proposed Habit's own", () => {
  const reply: ModelReply = {
    action: "ask",
    entry: { count: 2, note: "Dune" },
    create: { ...create, minutes: 15, count: 1, note: "Old" },
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "create",
    habit: reading,
    entry: { minutes: 15, count: 2, note: "Dune" },
  });
});

test("an ask reply with nothing to draft shows the model's question", () => {
  const reply: ModelReply = {
    action: "ask",
    question: "How long did you read?",
    options: ["10 min", "30 min"],
    create: { name: "" },
  };

  assert.deepEqual(draftOf(reply, ctx), { type: "unclear", text: "How long did you read?" });
});

test("an ask reply without a question field is unclear", () => {
  assert.deepEqual(draftOf({ action: "ask" }, ctx), unclear);
});

test("an ask reply with no question is unclear", () => {
  assert.deepEqual(draftOf({ action: "ask", question: " " }, ctx), unclear);
});

test("a create reply drafts the Habit with its defaults and the valid entry fields", () => {
  const reply: ModelReply = {
    action: "create",
    create: { ...create, target_type: "monthly", minutes: 30, count: -1 },
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "create",
    habit: { ...reading, target_type: "daily", target_count: 7 },
    entry: { minutes: 30 },
  });
});

test("a create reply keeps a valid bar, trims the name and keeps the note", () => {
  const reply: ModelReply = {
    action: "create",
    create: { ...create, name: " Reading ", target_minutes: 30, note: "Dune" },
  };

  assert.deepEqual(draftOf(reply, ctx), {
    type: "create",
    habit: { ...reading, target_minutes: 30 },
    entry: { note: "Dune" },
  });
});

const scheduleOf = (extra: ModelCreate) => {
  const draft = draftOf({ action: "create", create: { ...create, ...extra } }, ctx);

  assert.ok(draft.type === "create");
  const { target_type: type, target_count: count, target_days: days } = draft.habit;

  return [type, count, days];
};

const guesses: [string, ModelCreate, ReturnType<typeof scheduleOf>][] = [
  ["weekly with a count", { target_type: "weekly", target_count: 3 }, ["weekly", 3, []]],
  [
    "set weekdays, sorted without repeats",
    { target_type: "days", target_days: [4, 1, 4] },
    ["days", 7, [1, 4]],
  ],
  [
    "weekly with a count out of range falls back to daily",
    { target_type: "weekly", target_count: 9 },
    ["daily", 7, []],
  ],
  [
    "days with a bad weekday falls back to daily",
    { target_type: "days", target_days: [7] },
    ["daily", 7, []],
  ],
];

for (const [name, extra, expected] of guesses)
  test(`a create reply guesses its schedule: ${name}`, () => {
    assert.deepEqual(scheduleOf(extra), expected);
  });

const invalidCreates: ModelCreate[] = [
  { ...create, kind: "meh" },
  { ...create, name: "" },
  { ...create, name: "x".repeat(201) },
  { ...create, record: "hours" },
];

test("an invalid create reply is unclear", () => {
  for (const proposal of invalidCreates)
    assert.deepEqual(draftOf({ action: "create", create: proposal }, ctx), unclear);
  assert.deepEqual(draftOf({ action: "create" }, ctx), unclear);
});

test("any other reply is unclear", () => {
  assert.deepEqual(draftOf(null, ctx), unclear);
  assert.deepEqual(draftOf(ModelReply.parse({ action: "chat" }), ctx), unclear);
  assert.deepEqual(draftOf({}, ctx), unclear);
});
