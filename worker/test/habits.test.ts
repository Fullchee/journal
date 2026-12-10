import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "@worker/api/habits";
import type { Env, Json } from "@worker/lib/env";
import { MAX_BODY_BYTES } from "@worker/lib/note-body";
import { Counts, Durations, Goal, Habit, MISSED, Skips } from "@/core";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { rows } from "@worker/test/helpers/d1";
import { makeEnv, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

// What GET /api/habits returns for each `view`; `counts` and `durations` come with a `since` date.
const HabitsBody = z.object({ habits: z.array(Habit) });

const HomeBody = z.extend(HabitsBody, { counts: Counts, durations: Durations });

const TrackerBody = z.extend(HomeBody, { goals: z.array(Goal) });

const HevyBody = z.object({ hevyHabit: z.optional(z.string()) });

// Every count the tests write falls after this date.
const ALL_TIME = "2000-01-01";

const fetchBody = (env: Env) =>
  expectJson(
    call(onRequestGet, env, `GET /api/habits?view=tracker&since=${ALL_TIME}`),
    200,
    TrackerBody,
  );

const Created = z.object({ id: z.string() });

const check = (date: string, habit: string, on: Json) => ({ type: "check", date, habit, on });

test("GET without the Access header is rejected", async () => {
  assert.equal(
    (await call(onRequestGet, makeEnv(), "GET /api/habits", { email: null })).status,
    401,
  );
});

test("GET on empty storage returns no counts", async () => {
  assert.deepEqual((await fetchBody(makeEnv())).counts, {});
});

test("GET lets in the owner, matched case-insensitively, and forbids a stranger", async () => {
  const env = makeEnv();
  assert.equal(
    (await call(onRequestGet, env, "GET /api/habits?view=tracker", { email: "ME@example.com" }))
      .status,
    200,
  );
  assert.equal(
    (await call(onRequestGet, env, "GET /api/habits?view=tracker", { email: STRANGER })).status,
    403,
  );
});

test("POST without the Access header is rejected", async () => {
  assert.equal(
    (
      await call(onRequestPost, makeEnv(), "POST /api/habits", {
        body: check("2026-11-04", "up", true),
        email: null,
      })
    ).status,
    401,
  );
});

test("POST from a stranger is forbidden and writes nothing", async () => {
  const env = makeEnv();
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/habits", {
        body: check("2026-11-04", "up", true),
        email: STRANGER,
      })
    ).status,
    403,
  );
  assert.deepEqual((await fetchBody(env)).counts, {});
});

test("POST checks then unchecks a habit", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "up", true) });
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "sit", true) });
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "up", false) });
  assert.deepEqual((await fetchBody(env)).counts, { "2026-11-04": { sit: 1 } });
});

test("POST checking the same habit twice keeps one check", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "up", true) });
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "up", true) });
  assert.deepEqual((await fetchBody(env)).counts, { "2026-11-04": { up: 1 } });
});

const INVALID_CHANGES: [string, Json][] = [
  ["bad_date", check("yesterday", "up", true)],
  ["bad_habit", check("2026-11-04", "Up Now!", true)],
  ["non_boolean_on", check("2026-11-04", "up", "yes")],
  ["stacked_after_unknown_habit", { type: "habit", name: "X", stackedAfter: "nope" }],
  ["links_to_itself", { type: "habit", id: "up", name: "Up", stackedAfter: "up" }],
  ["retired_text_type", { type: "text", focus: "", discuss: "" }],
  ["unknown_type", { type: "wipe" }],
  ["not_json", "{nope"],
];

for (const [id, body] of INVALID_CHANGES) {
  test(`POST rejects invalid change: ${id}`, async () => {
    assert.equal((await call(onRequestPost, makeEnv(), "POST /api/habits", { body })).status, 400);
  });
}

test("a Habit whose name has no letters or digits gets a generic id", async () => {
  const created = call(onRequestPost, makeEnv(), "POST /api/habits", {
    body: { type: "habit", name: "!!!" },
  });

  const { id } = await expectJson(created, 201, Created);

  assert.match(id, /^habit-[0-9a-f]{6}$/);
});

test("POST rejects an edit that stacks a saved Habit after itself", async () => {
  const env = makeEnv();

  const created = call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", name: "Up" },
  });

  const { id } = await expectJson(created, 201, Created);

  const stacked = { type: "habit", id, cueType: "stacked", stackedAfter: id };

  assert.equal((await call(onRequestPost, env, "POST /api/habits", { body: stacked })).status, 400);
});

const GARDEN = {
  type: "habit",
  name: "Scrolling on the laptop",
  kind: "bad",
  record: "check",
  description: "Most nights, on the couch.",
  startDate: "2026-11-01",
  cueType: "action",
  target: { type: "weekly", count: 2, days: [] },
};

const goalIds = async (env: Env) => {
  const [first, second, third] = (await fetchBody(env)).goals.map((g) => g.id);
  assert.ok(
    first !== undefined && second !== undefined && third !== undefined,
    "three seeded Goals",
  );

  return [first, second, third] as const;
};

const habitNamed = async (env: Env, name: string) => {
  const habit = (await fetchBody(env)).habits.find((h) => h.name === name);
  assert.ok(habit, `no habit named ${name}`);

  return habit;
};

test("GET lists the original habits as daily build habits that keep their ids", async () => {
  const { habits } = await fetchBody(makeEnv());
  assert.equal(habits.filter((h) => !/^(?:practice|ref)-/.test(h.id)).length, 8);
  assert.deepEqual(
    [habits[0]?.id, habits[0]?.kind, habits[0]?.target.type],
    ["up", "good", "daily"],
  );
});

test("the owner adds a habit with a generated id", async () => {
  const env = makeEnv();

  const created = await expectJson(
    call(onRequestPost, env, "POST /api/habits", { body: GARDEN }),
    201,
  );

  const habit = await habitNamed(env, GARDEN.name);
  assert.deepEqual(created, { id: habit.id });
  assert.match(habit.id, /^scrolling-on-the-laptop-[0-9a-f]{6}$/);
  assert.deepEqual(
    [habit.kind, habit.trees, habit.description, habit.startDate, habit.cueType, habit.target],
    ["bad", [], "Most nights, on the couch.", "2026-11-01", "action", GARDEN.target],
  );
  assert.equal("usualFrequency" in habit, false);
});

test("an old client's dropped Habit fields are ignored, not refused", async () => {
  const env = makeEnv();

  const res = await call(onRequestPost, env, "POST /api/habits", {
    body: {
      ...GARDEN,
      why: "Nights are when the scroll starts",
      usualWhere: "Couch",
      cue: "laptop open after 9pm",
      routine: "close the lid",
      reward: "tea",
      obstacles: ["no time"],
      replaces: "up",
    },
  });

  const habit = await habitNamed(env, GARDEN.name);

  assert.equal(res.status, 201);

  const dropped = new Set([
    "why",
    "usualWhere",
    "cue",
    "routine",
    "reward",
    "obstacles",
    "replaces",
  ]);

  assert.deepEqual(
    Object.keys(habit).filter((field) => dropped.has(field)),
    [],
  );
});

const RUN = {
  ...GARDEN,
  name: "Run 5 km",
  kind: "good",
  target: { type: "daily", count: 7, days: [] },
};

test("the owner saves a good Habit's Tiny version trimmed, and an edit keeps it", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...RUN, tinyVersion: " Put on running shoes " },
  });
  const saved = await habitNamed(env, RUN.name);
  assert.equal(saved.tinyVersion, "Put on running shoes");

  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", id: saved.id, priority: "low" },
  });
  assert.equal((await habitNamed(env, RUN.name)).tinyVersion, "Put on running shoes");
});

test("GET lists the Goals a habit can point at, retired ones included", async () => {
  const env = makeEnv();
  await env.DB.exec("UPDATE goals SET state = 'retired' WHERE title = 'Less Screen Time'");
  const { goals } = await fetchBody(env);
  assert.deepEqual(
    goals.map((g) => [g.title, g.state]),
    [
      ["Deliberate Work", "active"],
      ["Less Screen Time", "retired"],
      ["Stretch Daily", "active"],
    ],
  );
});

test("the owner links a habit to Goals and the links come back sorted", async () => {
  const env = makeEnv();
  const ids = await goalIds(env);
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, goals: [ids[2], ids[0]] },
  });
  assert.deepEqual((await habitNamed(env, GARDEN.name)).goals, [ids[0], ids[2]]);
});

test("relinking keeps the note on a Goal that stays and drops the others", async () => {
  const env = makeEnv();
  const [first, second] = await goalIds(env);
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, goals: [first, second] },
  });
  const { id } = await habitNamed(env, GARDEN.name);
  await env.DB.exec("UPDATE goal_habits SET note = 'the Nurture move'");
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, id, goals: [second] } });

  const links = await rows<{ goal_id: number; note: string }>(
    env,
    "SELECT goal_id, note FROM goal_habits ORDER BY goal_id",
  );

  assert.deepEqual(links, [{ goal_id: second, note: "the Nurture move" }]);
});

test("deleting a habit removes its Goal links", async () => {
  const env = makeEnv();
  const [goalId] = await goalIds(env);
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, goals: [goalId] } });
  const habit = await habitNamed(env, GARDEN.name);
  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "delete-habit", id: habit.id },
  });

  assert.deepEqual(await rows<{ goal_id: number }>(env, "SELECT goal_id FROM goal_habits"), []);
});

test("the owner saves a One-off on its date, its count and days reset", async () => {
  const env = makeEnv();
  const portage = { ...GARDEN, kind: "good", target: { type: "once", count: 3, days: [2] } };
  assert.equal((await call(onRequestPost, env, "POST /api/habits", { body: portage })).status, 201);
  const habit = await habitNamed(env, GARDEN.name);
  assert.deepEqual(habit.target, { type: "once", count: 1, days: [] });
  assert.equal(habit.startDate, GARDEN.startDate);
});

test("GET keeps a One-off's answer from before `since`, so it never turns overdue again", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, kind: "good", target: { type: "once", count: 1, days: [] } },
  });
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, name: "Walk" } });
  const oneOff = await habitNamed(env, GARDEN.name);
  const walk = await habitNamed(env, "Walk");
  await call(onRequestPost, env, "POST /api/habits", {
    body: check("2026-11-02", oneOff.id, true),
  });
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-02", walk.id, true) });

  const { counts } = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=home&since=2026-11-05"),
    200,
    HomeBody,
  );

  assert.deepEqual(counts, { "2026-11-02": { [oneOff.id]: 1 } });
});

test("an edit can't move a One-off whose date has come, so that move goes through a Reschedule", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, kind: "good", target: { type: "once", count: 1, days: [] } },
  });
  const { id } = await habitNamed(env, GARDEN.name);

  const moved = await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", id, startDate: "2026-11-20" },
  });

  const renamed = await call(onRequestPost, env, "POST /api/habits", {
    body: {
      type: "habit",
      id,
      startDate: GARDEN.startDate,
      name: "Portage",
    },
  });

  assert.equal(moved.status, 400);
  assert.equal(renamed.status, 204);
  assert.equal((await habitNamed(env, "Portage")).startDate, GARDEN.startDate);
});

test("an edit still moves a repeating Habit's start date", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: GARDEN });
  const { id } = await habitNamed(env, GARDEN.name);
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/habits", {
        body: { type: "habit", id, startDate: "2026-11-20" },
      })
    ).status,
    204,
  );
  assert.equal((await habitNamed(env, GARDEN.name)).startDate, "2026-11-20");
});

test("a habit saves without an alarm", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: GARDEN });
  assert.equal((await habitNamed(env, GARDEN.name)).alarm, null);
});

test("the owner sets a habit's alarm time and kind", async () => {
  const env = makeEnv();
  const alarm = { time: "21:30", kind: "persistent", sound: "default" };
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, alarm } });
  assert.deepEqual((await habitNamed(env, GARDEN.name)).alarm, alarm);
});

test("the owner sets a habit's alarm to ring the song", async () => {
  const env = makeEnv();
  const alarm = { time: "06:45", kind: "alarm", sound: "song" };
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, alarm } });
  assert.deepEqual((await habitNamed(env, GARDEN.name)).alarm, alarm);
});

test("an edit that names only some fields keeps the others", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, id: "up" } });
  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", id: "up", priority: "low" },
  });
  const habit = await habitNamed(env, GARDEN.name);
  assert.deepEqual(
    [habit.priority, habit.description, habit.target],
    ["low", GARDEN.description, GARDEN.target],
  );
});

test("an edit never sets the tree fields: only a tree answer does", async () => {
  const env = makeEnv();

  const edit = {
    type: "habit",
    id: "up",
    trees: [{ start: "2026-11-01", end: null }],
    treeAskFrom: "2027-01-01",
  };

  assert.equal((await call(onRequestPost, env, "POST /api/habits", { body: edit })).status, 204);
  const habit = await habitNamed(env, "Out of bed at alarm");
  assert.deepEqual([habit.trees, habit.treeAskFrom], [[], null]);
});

test("a habit defaults to normal priority and active, and keeps what the owner sets", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: GARDEN });
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, name: "Nibble the frog", priority: "high", active: false },
  });
  assert.deepEqual(
    [await habitNamed(env, GARDEN.name), await habitNamed(env, "Nibble the frog")].map((h) => [
      h.priority,
      h.active,
    ]),
    [
      ["normal", true],
      ["high", false],
    ],
  );
});

test("GET lists high priority habits first", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, priority: "high" } });
  const { habits } = await fetchBody(env);
  assert.equal(habits[0]?.name, GARDEN.name);
});

test("deleting a habit removes its checks", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "up", true) });
  await call(onRequestPost, env, "POST /api/habits", { body: { type: "delete-habit", id: "up" } });
  const { habits, counts } = await fetchBody(env);
  assert.deepEqual([habits.some((h) => h.id === "up"), counts], [false, {}]);
});

test("a count habit stores a count that a later count replaces", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...check("2026-11-04", "up", true), count: 2 },
  });
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...check("2026-11-04", "up", true), count: 3 },
  });
  assert.deepEqual((await fetchBody(env)).counts, { "2026-11-04": { up: 3 } });
});

test("a stranger cannot change a habit", async () => {
  assert.equal(
    (await call(onRequestPost, makeEnv(), "POST /api/habits", { body: GARDEN, email: STRANGER }))
      .status,
    403,
  );
});

const ADD_DURATION = {
  type: "add-duration",
  habit: "sit",
  date: "2026-11-04",
  startTime: "09:00",
  minutes: 20,
};

const INVALID_HABIT_CHANGES: [string, Json][] = [
  ["blank_name", { ...GARDEN, name: " " }],
  ["stacked_without_habit", { type: "habit", name: "X", cueType: "stacked" }],
  ["once_without_date", { ...GARDEN, startDate: "", target: { type: "once", count: 1, days: [] } }],
  ["unknown_goal", { ...GARDEN, goals: [9999] }],
  ["unknown_habit_id", { ...GARDEN, id: "nope" }],
  ["count_zero", { ...check("2026-11-04", "up", true), count: 0 }],
  ["delete_bad_id", { type: "delete-habit", id: "BAD ID" }],
  ["duration_without_minutes", { ...GARDEN, record: "duration" }],
  ["delete_duration_not_a_number", { type: "delete-duration", entry: "1" }],
  ["delete_duration_unknown", { type: "delete-duration", entry: 999 }],
  ["add_duration_zero_minutes", { ...ADD_DURATION, minutes: 0 }],
  ["add_duration_over_a_day", { ...ADD_DURATION, minutes: 1441 }],
  ["add_duration_fractional", { ...ADD_DURATION, minutes: 1.5 }],
  ["add_duration_bad_time", { ...ADD_DURATION, startTime: "24:00" }],
  ["add_duration_bad_date", { ...ADD_DURATION, date: "2026-11" }],
  ["add_duration_untimed_habit", { ...ADD_DURATION, habit: "up" }],
];

for (const [id, body] of INVALID_HABIT_CHANGES) {
  test(`POST rejects invalid habit change: ${id}`, async () => {
    assert.equal((await call(onRequestPost, makeEnv(), "POST /api/habits", { body })).status, 400);
  });
}

test("a habit stacks after another habit; deleting that one clears the link", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", name: "Walk", stackedAfter: "sit" },
  });
  const walk = await habitNamed(env, "Walk");
  assert.deepEqual([walk.stackedAfter, walk.cueType], ["sit", "stacked"]);

  await call(onRequestPost, env, "POST /api/habits", { body: { type: "delete-habit", id: "sit" } });
  const after = await habitNamed(env, "Walk");
  assert.deepEqual([after.stackedAfter, after.cueType], [null, ""]);
});

test("a Skip is stored as the MISSED count and reads back with its cause", async () => {
  const env = makeEnv();

  const skip = {
    ...check("2026-11-04", "up", true),
    count: MISSED,
    cause: "avoidance",
    note: "tired",
  };

  assert.equal((await call(onRequestPost, env, "POST /api/habits", { body: skip })).status, 204);

  const res = call(onRequestGet, env, `GET /api/habits?view=tracker&since=${ALL_TIME}`);
  const { counts, skips } = await expectJson(res, 200, z.object({ counts: Counts, skips: Skips }));

  assert.deepEqual(
    { counts, skips },
    {
      counts: { "2026-11-04": { up: MISSED } },
      skips: { "2026-11-04": { up: { cause: "avoidance", note: "tired" } } },
    },
  );
});

test("a Skip cause the server doesn't know is refused", async () => {
  const env = makeEnv();
  const skip = { ...check("2026-11-04", "up", true), count: MISSED, cause: "lazy" };

  assert.equal((await call(onRequestPost, env, "POST /api/habits", { body: skip })).status, 400);
});

async function seedBacklogAndReference(env: Env) {
  await call(onRequestPost, env, "POST /api/habits", { body: { ...GARDEN, active: false } });
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, name: "Reading list", target: { type: "none" } },
  });
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-01", "up", true) });
  await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "up", true) });

  return {
    backlog: await habitNamed(env, GARDEN.name),
    reference: await habitNamed(env, "Reading list"),
  };
}

const ids = (habits: Habit[]) => habits.map((h) => h.id);

test("the tracker view returns every Habit, the Goals and the counts since `since`", async () => {
  const env = makeEnv();
  const { backlog, reference } = await seedBacklogAndReference(env);

  const body = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=tracker&since=2026-11-02"),
    200,
    TrackerBody,
  );

  assert.deepEqual(
    [backlog.id, reference.id].filter((id) => ids(body.habits).includes(id)),
    [backlog.id, reference.id],
  );
  assert.deepEqual([body.goals.length, body.counts], [3, { "2026-11-04": { up: 1 } }]);
});

test("the home view returns only active Habits with their counts", async () => {
  const env = makeEnv();
  const { backlog } = await seedBacklogAndReference(env);
  // Goals stay optional, so the assertion below can see that the home view leaves them out.
  const HomeOrTrackerBody = z.extend(HomeBody, { goals: z.optional(z.array(Goal)) });

  const body = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=home&since=2026-11-02"),
    200,
    HomeOrTrackerBody,
  );

  assert.deepEqual(
    [body.habits.every((h) => h.active), ids(body.habits).includes(backlog.id), "goals" in body],
    [true, false, false],
  );
  assert.deepEqual(body.counts, { "2026-11-04": { up: 1 } });
});

test("a view without `since` sends no counts or durations", async () => {
  const body = await expectJson(call(onRequestGet, makeEnv(), "GET /api/habits?view=home"));
  assert.deepEqual(["counts" in body, "durations" in body], [false, false]);
});

test("every view names the Habit Hevy workouts log on", async () => {
  const env = { ...makeEnv(), HEVY_HABIT: "lift" };
  const res = call(onRequestGet, env, "GET /api/habits?view=home");
  const body = await expectJson(res, 200, HevyBody);
  assert.equal(body.hevyHabit, "lift");
});

test("a view leaves out the Hevy Habit while HEVY_HABIT is unset", async () => {
  const body = await expectJson(call(onRequestGet, makeEnv(), "GET /api/habits?view=home"));
  assert.equal("hevyHabit" in body, false);
});

// "sit" becomes a duration Habit with three entries; "up" keeps one left over from an earlier Record style.
async function seedDurations() {
  const env = makeEnv();
  await env.DB.exec(`
    UPDATE habits SET record = 'duration', target_minutes = 60 WHERE id = 'sit';
    INSERT INTO habit_durations (id, habit, date, start_time, minutes) VALUES
      (1, 'sit', '2026-11-04', '20:00', 30),
      (2, 'sit', '2026-11-04', '08:00', 15),
      (3, 'sit', '2026-11-01', '08:00', 10),
      (4, 'up', '2026-11-04', '07:00', 5);
  `);

  return env;
}

test("a habit is not auto-logged until the owner says so, and keeps the flag through an edit", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", { body: GARDEN });
  const { id, autoLogged } = await habitNamed(env, GARDEN.name);
  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", id, autoLogged: true },
  });
  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", id, priority: "low" },
  });
  assert.deepEqual([autoLogged, (await habitNamed(env, GARDEN.name)).autoLogged], [false, true]);
});

test("a duration habit saves its minutes a day", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, record: "duration", targetMinutes: 60 },
  });
  const habit = await habitNamed(env, GARDEN.name);
  assert.deepEqual([habit.record, habit.targetMinutes], ["duration", 60]);
});

test("a habit that stops being timed drops its minutes a day", async () => {
  const env = makeEnv();
  await call(onRequestPost, env, "POST /api/habits", {
    body: { ...GARDEN, record: "duration", targetMinutes: 60 },
  });
  const { id } = await habitNamed(env, GARDEN.name);
  await call(onRequestPost, env, "POST /api/habits", {
    body: { type: "habit", id, record: "count" },
  });
  assert.equal((await habitNamed(env, GARDEN.name)).targetMinutes, null);
});

test("GET returns each duration Habit's entries since `since`, earliest first", async () => {
  const env = await seedDurations();

  const body = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=home&since=2026-11-02"),
    200,
    HomeBody,
  );

  assert.deepEqual(body.durations, {
    "2026-11-04": {
      sit: [
        { id: 2, startTime: "08:00", minutes: 15 },
        { id: 1, startTime: "20:00", minutes: 30 },
      ],
    },
  });
});

test("the owner deletes one duration entry", async () => {
  const env = await seedDurations();
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/habits", {
        body: { type: "delete-duration", entry: 1 },
      })
    ).status,
    204,
  );

  const { durations } = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=home&since=2026-11-04"),
    200,
    HomeBody,
  );

  assert.deepEqual(durations, {
    "2026-11-04": { sit: [{ id: 2, startTime: "08:00", minutes: 15 }] },
  });
});

test("the owner adds a duration entry from Today", async () => {
  const env = await seedDurations();
  assert.equal(
    (await call(onRequestPost, env, "POST /api/habits", { body: ADD_DURATION })).status,
    204,
  );

  const { durations } = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=home&since=2026-11-04"),
    200,
    HomeBody,
  );

  assert.deepEqual(durations["2026-11-04"]?.["sit"]?.at(1), {
    id: 5,
    startTime: "09:00",
    minutes: 20,
  });
});

const importDurations = (habit: string, entries: Json[]) => ({
  type: "import-durations",
  habit,
  entries,
});

const entry = (date: string, startTime: string, minutes: number) => ({ date, startTime, minutes });

test("an import adds only the entries the Habit doesn't have yet", async () => {
  const env = await seedDurations();

  const change = importDurations("sit", [
    entry("2026-11-04", "08:00", 15),
    entry("2026-11-05", "18:00", 60),
  ]);

  const res = call(onRequestPost, env, "POST /api/habits", { body: change });

  assert.deepEqual(await expectJson(res, 201), { added: 1 });

  const { durations } = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=home&since=2026-11-05"),
    200,
    HomeBody,
  );

  assert.deepEqual(durations, {
    "2026-11-05": { sit: [{ id: 5, startTime: "18:00", minutes: 60 }] },
  });
});

const INVALID_IMPORTS: [string, Json][] = [
  ["untimed_habit", importDurations("up", [entry("2026-11-05", "18:00", 60)])],
  ["no_entries", importDurations("sit", [])],
  ["bad_entry", importDurations("sit", [entry("2026-11-05", "25:00", 60)])],
];

for (const [id, change] of INVALID_IMPORTS) {
  test(`an import is rejected and writes nothing: ${id}`, async () => {
    const env = await seedDurations();
    assert.equal(
      (await call(onRequestPost, env, "POST /api/habits", { body: change })).status,
      400,
    );

    const durations = await rows<{ id: number }>(env, "SELECT id FROM habit_durations");

    assert.equal(durations.length, 4);
  });
}

test("a stranger cannot import duration entries", async () => {
  const env = await seedDurations();
  const change = importDurations("sit", [entry("2026-11-05", "18:00", 60)]);
  assert.equal(
    (await call(onRequestPost, env, "POST /api/habits", { body: change, email: STRANGER })).status,
    403,
  );
});

test("a stranger cannot add a duration entry", async () => {
  const env = await seedDurations();
  assert.equal(
    (await call(onRequestPost, env, "POST /api/habits", { body: ADD_DURATION, email: STRANGER }))
      .status,
    403,
  );
});

test("a stranger cannot delete a duration entry", async () => {
  const env = await seedDurations();
  assert.equal(
    (
      await call(onRequestPost, env, "POST /api/habits", {
        body: { type: "delete-duration", entry: 1 },
        email: STRANGER,
      })
    ).status,
    403,
  );
});

test("a check on a duration habit is rejected and writes no count", async () => {
  const env = await seedDurations();
  assert.equal(
    (await call(onRequestPost, env, "POST /api/habits", { body: check("2026-11-04", "sit", true) }))
      .status,
    400,
  );
  assert.deepEqual((await fetchBody(env)).counts, {});
});

test("the library view returns only Reference Habits", async () => {
  const env = makeEnv();
  const { reference } = await seedBacklogAndReference(env);

  const { habits } = await expectJson(
    call(onRequestGet, env, "GET /api/habits?view=library"),
    200,
    HabitsBody,
  );

  assert.ok(ids(habits).includes(reference.id));
  assert.ok(habits.every((h) => h.target.type === "none"));
});

const BAD_QUERIES: [string, string][] = [
  ["no_view", ""],
  ["unknown_view", "?view=backlog"],
  ["bad_since", "?view=tracker&since=last-week"],
];

for (const [id, query] of BAD_QUERIES) {
  test(`GET rejects a bad query: ${id}`, async () => {
    assert.equal((await call(onRequestGet, makeEnv(), `GET /api/habits${query}`)).status, 400);
  });
}

test("a saved change answers 204 with no body", async () => {
  const res = await call(onRequestPost, makeEnv(), "POST /api/habits", {
    body: check("2026-11-04", "up", true),
  });

  assert.deepEqual([res.status, await res.text()], [204, ""]);
});

test("a saved draft reads back field for field, on insert and on update", async () => {
  const env = makeEnv();
  const [goalId] = await goalIds(env);

  const draft: Omit<Habit, "id"> = {
    name: "Walk",
    description: "Round the block",
    usualWhen: "18:30",
    places: ["Gym", "Home"],
    kind: "good",
    trees: [],
    treeAskFrom: null,
    priority: "high",
    active: false,
    autoLogged: true,
    optOutFrom: "2026-10-01",
    usualMinutes: null,
    startDate: "2026-10-01",
    cueType: "stacked",
    stackedAfter: "sit",
    target: { type: "days", count: 7, days: [1, 3] },
    record: "count",
    targetMinutes: null,
    goals: [goalId],
    alarm: { time: "18:30", kind: "persistent", sound: "default" },
    seasons: [
      { start: "2026-05-03", end: "2026-10-18" },
      { start: "2027-05-02", end: null },
    ],
    seasonQuietUntil: "2027-04-25",
    tinyVersion: "Step outside",
  };

  await call(onRequestPost, env, "POST /api/habits", { body: { type: "habit", ...draft } });
  const saved = await habitNamed(env, "Walk");

  const edited = {
    ...saved,
    priority: "low" as const,
    alarm: null,
    target: { ...saved.target, days: [5] },
  };

  await call(onRequestPost, env, "POST /api/habits", { body: { type: "habit", ...edited } });

  assert.deepEqual(saved, { ...draft, id: saved.id });
  assert.deepEqual(await habitNamed(env, "Walk"), edited);
});

test("a description of MAX_BODY_BYTES saves", async () => {
  const description = "x".repeat(MAX_BODY_BYTES);
  assert.equal(
    (await call(onRequestPost, makeEnv(), "POST /api/habits", { body: { ...GARDEN, description } }))
      .status,
    201,
  );
});

test("a description over MAX_BODY_BYTES in UTF-8 is rejected", async () => {
  const description = "é".repeat(MAX_BODY_BYTES / 2 + 1);
  assert.equal(
    (await call(onRequestPost, makeEnv(), "POST /api/habits", { body: { ...GARDEN, description } }))
      .status,
    400,
  );
});
