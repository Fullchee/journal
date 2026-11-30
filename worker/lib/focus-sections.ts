import { FocusSection } from "@/core";
import type { Env } from "@worker/lib/env";
import * as z from "zod/mini";

/**
 * The Sections that started on `from` or later. Instants are stored in UTC and a Toronto Day starts at 04:00 or 05:00
 * UTC, so comparing with the bare Day keeps every Section of `from`.
 */
export async function readFocusSections(env: Env, from: string) {
  const { results } = await env.DB.prepare(
    `SELECT label, planned_minutes AS plannedMinutes, started_at AS startedAt, ended_at AS endedAt, outcome
     FROM pomodoro_sections WHERE started_at >= ?`,
  )
    .bind(from)
    .all();

  return z.array(FocusSection).parse(results);
}
