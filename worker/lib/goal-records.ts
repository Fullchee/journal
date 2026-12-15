import { NoteTitle, type SavedMove, TargetNumber } from "@/core";
import { Day } from "@worker/lib/day";
import type { D1 } from "@worker/lib/env";
import type { RecordWrite } from "@worker/lib/habit-records";
import * as z from "zod/mini";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const MAX_WHY = 5000;

const ParentId = z.nullable(z.int());

const Why = z.string().check(z.maxLength(MAX_WHY));

/** A Goal is only ever title, felt why, state and the Goal it serves; the body has its own write. */
export const GoalFields = z.object({
  title: NoteTitle,
  why: z._default(Why, ""),
  state: z._default(z.enum(["active", "achieved", "retired"]), "active"),
  parentId: z._default(ParentId, null),
});

// Clients built before Goal parents send no parentId on PATCH; leaving it out keeps the stored parent.
export const GoalPatch = z.extend(GoalFields, { parentId: z.optional(ParentId) });

/**
 * A parent must exist and must not be the Goal or one of its descendants, which would make a cycle.
 * Walks up from the parent; UNION stops at a cycle already in the table. A new Goal has no id.
 */
async function parentFits(db: D1, goalId: number | null, parentId: number | null) {
  if (parentId === null) return true;

  const { results } = await db
    .prepare(
      `WITH RECURSIVE ancestors (id) AS (
        SELECT id FROM goals WHERE id = ?
        UNION
        SELECT goals.parent_id FROM goals JOIN ancestors ON goals.id = ancestors.id
        WHERE goals.parent_id IS NOT NULL
      )
      SELECT COUNT(*) AS found, COALESCE(SUM(id = ?), 0) AS loops FROM ancestors`,
    )
    .bind(parentId, goalId)
    .all<{ found: number; loops: number }>();

  const [walk] = results;

  return walk !== undefined && walk.found > 0 && walk.loops === 0;
}

/**
 * The INSERT of a new Goal, returning its id; null when its parent can't hold it.
 * Titles are unique, so the statement rejects on a clash.
 */
export async function createGoal(db: D1, goal: z.infer<typeof GoalFields>) {
  if (!(await parentFits(db, null, goal.parentId))) return null;

  return db
    .prepare("INSERT INTO goals (title, why, state, parent_id) VALUES (?, ?, ?, ?) RETURNING id")
    .bind(goal.title, goal.why, goal.state, goal.parentId);
}

/** The UPDATE of a Goal's fields, changing no row when it doesn't exist; null when the new parent can't hold it. */
export async function updateGoal(db: D1, id: number, goal: z.infer<typeof GoalPatch>) {
  const { parentId } = goal;

  if (parentId !== undefined && !(await parentFits(db, id, parentId))) return null;

  return db
    .prepare(
      `UPDATE goals SET title = ?, why = ?, state = ?, parent_id = CASE WHEN ? THEN parent_id ELSE ? END, updated_at = ${NOW} WHERE id = ?`,
    )
    .bind(goal.title, goal.why, goal.state, parentId === undefined ? 1 : 0, parentId ?? null, id);
}

const setState = (db: D1, id: number, state: "achieved" | "retired") =>
  db.prepare(`UPDATE goals SET state = ?, updated_at = ${NOW} WHERE id = ?`).bind(state, id);

/** A period close's move of one Goal; a carry keeps it as it is. */
export function moveGoal(db: D1, move: SavedMove): RecordWrite {
  switch (move.move) {
    case "carry": {
      return [];
    }

    case "revise": {
      return [
        db
          .prepare(`UPDATE goals SET title = ?, updated_at = ${NOW} WHERE id = ?`)
          .bind(move.revision, move.goalId),
      ];
    }

    case "retire": {
      return [setState(db, move.goalId, "retired")];
    }

    case "achieve": {
      return [setState(db, move.goalId, "achieved")];
    }
  }
}

/** A Goal a year's close picks, active from `since`. */
export const pickGoal = (db: D1, title: string, since: string) =>
  db.prepare("INSERT INTO goals (title, state, since) VALUES (?, 'active', ?)").bind(title, since);

/**
 * Removes a Goal and every row that names it. D1 may not enforce ON DELETE CASCADE or SET NULL, so the Habit links,
 * the Target and the children's parent go first; the last statement deletes the Goal.
 */
export const deleteGoal = (db: D1, id: number): RecordWrite =>
  [
    "DELETE FROM goal_habits WHERE goal_id = ?",
    "DELETE FROM goal_targets WHERE goal_id = ?",
    "UPDATE goals SET parent_id = NULL WHERE parent_id = ?",
    "DELETE FROM goals WHERE id = ?",
  ].map((sql) => db.prepare(sql).bind(id));

/** `through` is the last Day of the period that ended short, so the Weekly review asks about it once. */
export const TargetAnswer = z.discriminatedUnion("answer", [
  z.object({ answer: z.enum(["keep", "let-go", "achieved"]), through: Day }),
  z.object({ answer: z.literal("adjust"), through: Day, number: TargetNumber }),
]);

// ?1 is `through`, ?2 the Goal and ?3 an Adjust's new number. Let go drops the number, so the Goal is directional again.
const ANSWERS: Record<z.infer<typeof TargetAnswer>["answer"], string> = {
  keep: "UPDATE goal_targets SET reviewed_through = ?1 WHERE goal_id = ?2",
  adjust: "UPDATE goal_targets SET number = ?3, reviewed_through = ?1 WHERE goal_id = ?2",
  "let-go": "UPDATE goal_targets SET number = NULL, reviewed_through = ?1 WHERE goal_id = ?2",
  achieved:
    "UPDATE goal_targets SET reviewed_through = ?1 WHERE goal_id = ?2 AND period = 'deadline'",
};

/**
 * The Weekly review's answer to a Goal's Target; the first statement changes no row when the Goal has no Target to
 * answer. Achieved is only for a deadline Target, and it achieves the Goal in the same write.
 */
export function answerTarget(
  db: D1,
  goalId: number,
  answer: z.infer<typeof TargetAnswer>,
): RecordWrite {
  const target = db
    .prepare(ANSWERS[answer.answer])
    .bind(answer.through, goalId, ...(answer.answer === "adjust" ? [answer.number] : []));

  if (answer.answer !== "achieved") return [target];

  return [
    target,
    db
      .prepare(
        `UPDATE goals SET state = 'achieved', updated_at = ${NOW} WHERE id = ?1 AND EXISTS (SELECT 1 FROM goal_targets WHERE goal_id = ?1 AND period = 'deadline')`,
      )
      .bind(goalId),
  ];
}
