import { authorizedBody } from "@worker/lib/auth";
import type { PagesContext } from "@worker/lib/env";
import { answerTarget, TargetAnswer } from "@worker/lib/goal-records";
import { json } from "@worker/lib/json";

/** The Weekly review's answer to a Target whose period ended short: Keep, Adjust, Let go, or Achieved at a deadline. */
export async function onRequestPost(context: PagesContext<"goalId">) {
  const body = await authorizedBody(context, TargetAnswer, "invalid answer");

  if (body instanceof Response) return body;
  const db = context.env.DB;
  const runs = await db.batch(answerTarget(db, Number(context.params.goalId), body));
  const answered = runs.slice(0, 1).some(({ meta }) => meta.changes > 0);

  return answered
    ? new Response(null, { status: 204 })
    : json({ error: "no target to answer" }, 404);
}
