import { FocusEvent, FocusSection } from "@/core";
import type { Env } from "@worker/lib/env";
import * as z from "zod/mini";

// Instants are stored in UTC and a Toronto Day starts at 04:00 or 05:00 UTC, so comparing with the bare Day keeps
// every row of `from`.

/** The Sections that started on `from` or later. */
export async function readFocusSections(env: Env, from: string) {
  const { results } = await env.DB.prepare(
    `SELECT label, planned_minutes AS plannedMinutes, started_at AS startedAt, ended_at AS endedAt, outcome
     FROM pomodoro_sections WHERE started_at >= ?`,
  )
    .bind(from)
    .all();

  return z.array(FocusSection).parse(results);
}

/** The timeline events logged on `from` or later. */
export async function readFocusEvents(env: Env, from: string) {
  const { results } = await env.DB.prepare(
    "SELECT at, type, detail FROM pomodoro_events WHERE at >= ?",
  )
    .bind(from)
    .all();

  return z.array(FocusEvent).parse(results);
}
