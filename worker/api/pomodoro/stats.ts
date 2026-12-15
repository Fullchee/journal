import { focusReadFrom, focusStats } from "@/core";
import { authorizedDay } from "@worker/lib/day";
import type { PagesContext } from "@worker/lib/env";
import { readPomodoro } from "@worker/lib/focus-sections";
import { json } from "@worker/lib/json";

/** The Focus page's stats for the 7 Days and 8 weeks up to `?day=`, from the Sections and events the Macs uploaded. */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env);

  if (day instanceof Response) return day;

  const pomodoro = await readPomodoro(env, { from: focusReadFrom(day), to: day });

  return json(focusStats(pomodoro, day));
}
