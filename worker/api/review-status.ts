import { authorize } from "@worker/lib/auth";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";

const MAX_PERIODS = 8;

/**
 * Which of the asked periods are already reviewed: a Day the Evening review confirmed, or a week, quarter or year with
 * a Growth Reflection. Day ids (YYYY-MM-DD) never match a Reflection's period, so one list serves both.
 */
export async function onRequestGet({ request, env }: PagesContext) {
  const viewer = await authorize(request, env);

  if (viewer instanceof Response) return viewer;

  const periods = (new URL(request.url).searchParams.get("periods") ?? "")
    .split(",")
    .filter((period) => period !== "");

  if (periods.length === 0 || periods.length > MAX_PERIODS)
    return json({ error: "invalid periods" }, 400);

  const marks = periods.map((_, index) => `?${index + 1}`).join(", ");

  const { results } = await env.DB.prepare(
    `SELECT date AS period FROM evening_reviews WHERE date IN (${marks})
     UNION SELECT period FROM reflections WHERE track = 'growth' AND period IN (${marks})
     ORDER BY period`,
  )
    .bind(...periods)
    .all<{ period: string }>();

  return json({ done: results.map((row) => row.period) });
}
