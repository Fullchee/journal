import {
  focusMinutesByDay,
  GoalTarget,
  Pillar,
  targetReadFrom,
  targetViews,
  type TargetsBody,
} from "@/core";
import { authorizedDay } from "@worker/lib/day";
import { readPomodoro } from "@worker/lib/focus-sections";
import type { Env, PagesContext } from "@worker/lib/env";
import { readHabits, readRecords } from "@worker/lib/habit-records";
import { json } from "@worker/lib/json";
import { EVERY_DAY, readSignalDays } from "@worker/lib/period-reads";
import * as z from "zod/mini";

const GoalRow = z.object({
  id: z.number(),
  title: z.string(),
  parentId: z.nullable(z.number()),
  state: z.string(),
  pillar: z.nullable(Pillar),
});

// A Target row joined with its Goal; GoalTarget drops the Goal's columns and a repeating Target's null deadline.
const TargetRow = z.intersection(GoalRow, GoalTarget);

async function readTargets(env: Env) {
  const [goals, targets] = await Promise.all([
    env.DB.prepare("SELECT id, title, parent_id AS parentId, state, pillar FROM goals")
      .bind()
      .all(),
    env.DB.prepare(
      `SELECT g.id, g.title, g.parent_id AS parentId, g.state, g.pillar, t.measure, t.number,
         t.direction, t.period, t.deadline, t.start, t.reviewed_through AS reviewedThrough
       FROM goal_targets t JOIN goals g ON g.id = t.goal_id`,
    )
      .bind()
      .all(),
  ]);

  return {
    goals: z.array(GoalRow).parse(goals.results),
    targets: z
      .array(TargetRow)
      .parse(targets.results)
      .map(({ id, title, parentId, state, pillar, ...target }) => ({
        goal: { id, title, parentId, state, pillar },
        target,
      })),
  };
}

/** Every Goal's Target with its progress around `?day=`, a Day: its period, the one before and the one closing that week. */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env);

  if (day instanceof Response) return day;

  const { goals, targets } = await readTargets(env);

  const from = targetReadFrom(
    targets.map(({ target }) => target),
    day,
  );

  const [habits, records, signals, pomodoro] = await Promise.all([
    readHabits(env),
    readRecords(env, from, new Date()),
    readSignalDays(env, { from, to: EVERY_DAY.to }, ["activity", "sleep", "screenTime"]),
    readPomodoro(env, { from }),
  ]);

  const views = targetViews(
    {
      goals,
      targets,
      habits,
      sources: {
        ...records,
        ...signals,
        focusTime: focusMinutesByDay(pomodoro.sections),
      },
    },
    day,
  );

  return json({ targets: views } satisfies TargetsBody);
}
