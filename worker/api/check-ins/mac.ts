import { Score } from "@worker/api/check-ins";
import { authorizedBody, authorizeWriter } from "@worker/lib/auth";
import { insertCheckIn } from "@worker/lib/check-in-store";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import { Label } from "@worker/lib/pomodoro";
import { ClientId } from "@worker/lib/uuid";
import * as z from "zod/mini";

// The zone follows from the score, so the lock screen's Storm to Sun picker sends only the score.
const LockScreenCheckIn = z.object({
  score: Score,
  doing: Label,
  clientId: ClientId,
});

/** A Check-in from the lock screen's Break: `doing` is the Section's label; a replay with the same `clientId` returns the saved one. */
export async function onRequestPost(context: PagesContext) {
  const body = await authorizedBody(
    context,
    LockScreenCheckIn,
    "invalid check-in",
    authorizeWriter,
  );

  if (body instanceof Response) return body;
  const { checkIn, created } = await insertCheckIn(context.env, { ...body, note: "" });

  return json(checkIn, created ? 201 : 200);
}
