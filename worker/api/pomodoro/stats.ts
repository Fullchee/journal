import { FocusEvent, focusReadFrom, focusStats, type FocusStatsBody } from "@/core";
import { authorizedDay } from "@worker/lib/day";
import type { PagesContext } from "@worker/lib/env";
import { readFocusSections } from "@worker/lib/focus-sections";
import { json } from "@worker/lib/json";
import * as z from "zod/mini";

/** The Focus page's stats for the 7 Days and 8 weeks up to `?day=`, from the Sections and events the Macs uploaded. */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env);

  if (day instanceof Response) return day;
  const from = focusReadFrom(day);

  const [sections, events] = await Promise.all([
    readFocusSections(env, from),
    env.DB.prepare("SELECT at, type, detail FROM pomodoro_events WHERE at >= ?").bind(from).all(),
  ]);

  return json(
    focusStats(
      { sections, events: z.array(FocusEvent).parse(events.results) },
      day,
    ) satisfies FocusStatsBody,
  );
}
