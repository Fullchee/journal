import { focusReadFrom, focusStats } from "@/core";
import { authorizedDay } from "@worker/lib/day";
import type { PagesContext } from "@worker/lib/env";
import { readFocusEvents, readFocusSections } from "@worker/lib/focus-sections";
import { json } from "@worker/lib/json";

/** The Focus page's stats for the 7 Days and 8 weeks up to `?day=`, from the Sections and events the Macs uploaded. */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env);

  if (day instanceof Response) return day;
  const from = focusReadFrom(day);

  const [sections, events] = await Promise.all([
    readFocusSections(env, from),
    readFocusEvents(env, from),
  ]);

  return json(focusStats({ sections, events }, day));
}
