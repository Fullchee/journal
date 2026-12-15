import type { PomodoroDayBody } from "@/core";
import { authorizeWriter } from "@worker/lib/auth";
import { authorizedDay } from "@worker/lib/day";
import type { PagesContext } from "@worker/lib/env";
import { readPomodoro } from "@worker/lib/focus-sections";
import { json } from "@worker/lib/json";

/**
 * The Day timeline: the Sections that started on `?day=` and the events logged on it, oldest first. The phone reads
 * it as the owner; the Macs read `/api/pomodoro/day/mac` with a service token.
 */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env, authorizeWriter);

  if (day instanceof Response) return day;

  return json({
    day,
    ...(await readPomodoro(env, { from: day, to: day })),
  } satisfies PomodoroDayBody);
}
