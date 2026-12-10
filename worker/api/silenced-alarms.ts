import type { SilencedAlarms } from "@/core";
import { authorizedBody } from "@worker/lib/auth";
import { authorizedDay, Day } from "@worker/lib/day";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import * as z from "zod/mini";

const Put = z.object({ day: Day, habits: z.array(z.string()) });

const StoredHabits = z.array(z.string());

/** The Habits silenced on `?day=`, an empty list when none are. */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env);

  if (day instanceof Response) return day;

  const { results } = await env.DB.prepare("SELECT habits FROM silenced_alarms WHERE day = ?")
    .bind(day)
    .all<{ habits: string }>();

  const habits = results.flatMap((row) => StoredHabits.parse(JSON.parse(row.habits)));

  return json({ day, habits } satisfies SilencedAlarms);
}

/** Replaces one Day's silenced Habits, and drops earlier Days: a silence holds for its Day only. */
export async function onRequestPut(context: PagesContext) {
  const body = await authorizedBody(context, Put, "invalid silenced alarms");

  if (body instanceof Response) return body;
  const { DB } = context.env;

  await DB.batch([
    DB.prepare("DELETE FROM silenced_alarms WHERE day < ?").bind(body.day),
    DB.prepare(
      `INSERT INTO silenced_alarms (day, habits) VALUES (?, ?)
        ON CONFLICT (day) DO UPDATE SET habits = excluded.habits`,
    ).bind(body.day, JSON.stringify(body.habits)),
  ]);

  return json(body satisfies SilencedAlarms);
}
