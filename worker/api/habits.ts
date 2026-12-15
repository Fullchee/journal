import {
  MISSED,
  answerTree,
  canFixStartDate,
  checkDraft,
  HabitsRequest,
  torontoDay,
  type Goal,
  type Habit,
  type HabitsRequestOf,
} from "@/core";
import { authorize, authorizedBody } from "@worker/lib/auth";
import type { Env, PagesContext } from "@worker/lib/env";
import { applyReschedule, readReschedules, undoReschedule } from "@worker/lib/habit-reschedules";
import {
  addDurations,
  applyWrite,
  clearCheck,
  DATE,
  deleteHabit,
  MAX_COUNT,
  insertHabit,
  newHabitId,
  readHabits,
  readRecords,
  removeDurations,
  updateHabit,
  updateTrees,
  writeCheck,
  writeSkip,
} from "@worker/lib/habit-records";
import { json } from "@worker/lib/json";

// `true` when saved; a created Habit answers with its id instead, an import with how many entries it added.
type Applied = boolean | { id: string } | { added: number };

async function readGoals(env: Env) {
  const { results } = await env.DB.prepare("SELECT id, title, state FROM goals ORDER BY title")
    .bind()
    .all<Goal>();

  return results;
}

// Each page reads only the Habits it shows.
const VIEWS = new Map<string, (env: Env) => Promise<{ habits: Habit[]; goals?: Goal[] }>>([
  // The tracker's pickers and links can name any Habit, Backlog and Reference ones included.
  ["tracker", async (env) => ({ habits: await readHabits(env), goals: await readGoals(env) })],
  // The Android app schedules alarms from this list too.
  ["home", async (env) => ({ habits: await readHabits(env, "WHERE active = 1") })],
  ["library", async (env) => ({ habits: await readHabits(env, "WHERE target_type = 'none'") })],
]);

// `on: false` clears the Day; a MISSED count is a Skip, refused on a `duration` Habit unless it is Opt-out.
async function applyCheck(
  env: Env,
  { date, habit, on, count = 1, cause, note }: HabitsRequestOf<"check">,
) {
  if (count !== MISSED && (count < 1 || count > MAX_COUNT)) return false;

  if (!on) {
    await env.DB.batch(clearCheck(env.DB, { habit, date }));

    return true;
  }

  const write =
    count === MISSED
      ? writeSkip(env.DB, { habit, date, mode: "set", cause, note })
      : writeCheck(env.DB, { habit, date, count, mode: "set" });

  return (await applyWrite(env.DB, write)) > 0;
}

// Removes one entry of a `duration` Habit; false when no entry has that id.
async function applyDeleteDuration(env: Env, entry: number) {
  return (await applyWrite(env.DB, removeDurations(env.DB, { id: entry }))) > 0;
}

// Adds one entry to a `duration` Habit; false for any other Record style.
async function applyAddDuration(env: Env, { habit, ...entry }: HabitsRequestOf<"add-duration">) {
  return (await applyWrite(env.DB, addDurations(env.DB, habit, [entry], "owner"))) > 0;
}

// An entry whose date and start time the Habit already has is skipped, so a re-import adds only new workouts.
async function applyImportDurations(
  env: Env,
  { habit, entries }: HabitsRequestOf<"import-durations">,
) {
  const { results } = await env.DB.prepare(
    "SELECT 1 FROM habits WHERE id = ? AND record = 'duration'",
  )
    .bind(habit)
    .all();

  if (results.length === 0) return false;

  return { added: await applyWrite(env.DB, addDurations(env.DB, habit, entries, "import")) };
}

// A stacked Habit comes after another Habit that exists, never after itself.
async function isValidStack(env: Env, stackedAfter: string | null, id: string) {
  if (stackedAfter === null) return true;

  if (stackedAfter === id) return false;

  const { results } = await env.DB.prepare("SELECT id FROM habits WHERE id = ?")
    .bind(stackedAfter)
    .all<{ id: string }>();

  return results.length > 0;
}

// Every linked Goal must exist; the change is rejected otherwise.
async function validGoals(env: Env, goals: number[]) {
  if (goals.length === 0) return true;

  const { results } = await env.DB.prepare(
    `SELECT id FROM goals WHERE id IN (${goals.map(() => "?").join(", ")})`,
  )
    .bind(...goals)
    .all<{ id: number }>();

  return results.length === goals.length;
}

// An existing link keeps its note; a dropped one goes.
async function setGoals(env: Env, habit: string, goals: number[]) {
  const { results } = await env.DB.prepare("SELECT goal_id FROM goal_habits WHERE habit_id = ?")
    .bind(habit)
    .all<{ goal_id: number }>();

  const keep = new Set(goals);
  const drop = results.filter(({ goal_id: goalId }) => !keep.has(goalId));

  await Promise.all([
    ...drop.map(({ goal_id: goalId }) =>
      env.DB.prepare("DELETE FROM goal_habits WHERE habit_id = ? AND goal_id = ?")
        .bind(habit, goalId)
        .run(),
    ),
    ...goals.map((goalId) =>
      env.DB.prepare(
        "INSERT INTO goal_habits (goal_id, habit_id) VALUES (?, ?) ON CONFLICT (goal_id, habit_id) DO NOTHING",
      )
        .bind(goalId, habit)
        .run(),
    ),
  ]);
}

// A One-off moves through a Reschedule, which keeps the move for the Session brief; `canFixStartDate` says
// when a plain date fix hides no avoidance.
async function movesOneOff(env: Env, saved: Habit | undefined, habit: Pick<Habit, "startDate">) {
  if (saved?.target.type !== "once" || habit.startDate === saved.startDate) return false;

  const { results } = await env.DB.prepare(
    "SELECT 1 FROM habit_reschedules WHERE habit = ? LIMIT 1",
  )
    .bind(saved.id)
    .all();

  return !canFixStartDate(saved.startDate, results.length > 0, torontoDay(new Date()));
}

// A new Habit answers its generated id, so the client can log to it right away.
async function applyHabit(env: Env, change: HabitsRequestOf<"habit">): Promise<Applied> {
  const { id: given } = change;
  const isNew = given === undefined;

  // An edit may name only the fields it changes; the rest keep their saved values.
  const [saved] = isNew ? [] : await readHabits(env, "WHERE id = ?", given);
  const { draft: habit } = checkDraft({ ...saved, ...change });

  if (habit === null || (await movesOneOff(env, saved, habit))) return false;
  const id = isNew ? newHabitId(habit.name) : given;

  if (!(await isValidStack(env, habit.stackedAfter, id)) || !(await validGoals(env, habit.goals)))
    return false;

  const save = isNew ? insertHabit : updateHabit;

  if (!(await save(env, { ...habit, id }))) return false;
  await setGoals(env, id, habit.goals);

  return isNew ? { id } : true;
}

// The answer is checked against the Habit's own History, as its card reads it; false when the card wouldn't offer it.
async function applyTree(env: Env, { habit: id, answer }: HabitsRequestOf<"tree">) {
  const [habit] = await readHabits(env, "WHERE id = ?", id);

  if (habit === undefined) return false;
  const now = new Date();
  const answered = answerTree(habit, answer, await readRecords(env, habit.startDate, now), now);

  return answered !== null && updateTrees(env, id, answered);
}

async function applyDelete(env: Env, id: string) {
  const runs = await env.DB.batch(deleteHabit(env.DB, id));

  return runs.at(-1)?.meta.changes === 1;
}

// Returns false when the change is invalid; nothing is written then.
function applyChange(env: Env, change: HabitsRequest): Promise<Applied> {
  switch (change.type) {
    case "check": {
      return applyCheck(env, change);
    }

    case "habit": {
      return applyHabit(env, change);
    }

    case "tree": {
      return applyTree(env, change);
    }

    case "delete-habit": {
      return applyDelete(env, change.id);
    }

    case "delete-duration": {
      return applyDeleteDuration(env, change.entry);
    }

    case "add-duration": {
      return applyAddDuration(env, change);
    }

    case "import-durations": {
      return applyImportDurations(env, change);
    }

    case "reschedule": {
      return applyReschedule(env, change);
    }

    case "undo-reschedule": {
      return undoReschedule(env, change);
    }
  }
}

/**
 * `view` picks the Habits; `since` adds each count, duration entry and Skip cause from that date on, and every Reschedule.
 * `hevyHabit` names the Habit the phone logs Hevy workouts on; it is left out while the secret is unset.
 */
export async function onRequestGet({ request, env }: PagesContext) {
  const viewer = await authorize(request, env);

  if (viewer instanceof Response) return viewer;

  const params = new URL(request.url).searchParams;
  const view = VIEWS.get(params.get("view") ?? "");
  const since = params.get("since");

  if (view === undefined || (since !== null && !DATE.test(since)))
    return json({ error: "bad query" }, 400);

  const body = { ...(await view(env)), hevyHabit: env.HEVY_HABIT };

  if (since === null) return json(body);

  const [{ counts, durations, skips }, reschedules] = await Promise.all([
    readRecords(env, since, new Date()),
    readReschedules(env),
  ]);

  return json({ ...body, counts, durations, reschedules, skips });
}

export async function onRequestPost({ request, env }: PagesContext) {
  const change = await authorizedBody({ request, env }, HabitsRequest, "invalid change");

  if (change instanceof Response) return change;
  const applied = await applyChange(env, change);

  if (applied === false) return json({ error: "invalid change" }, 400);

  return applied === true ? new Response(null, { status: 204 }) : json(applied, 201);
}
