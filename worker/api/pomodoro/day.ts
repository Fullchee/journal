import { isoAt, PomodoroDayBody, shiftDay } from "@/core";
import { authorizeWriter } from "@worker/lib/auth";
import { authorizedDay } from "@worker/lib/day";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";

// Instants are stored as UTC ISO strings, so the Day's bounds compare as text.
const SECTIONS = `SELECT client_id AS clientId, device, task, label, planned_minutes AS plannedMinutes,
  started_at AS startedAt, ended_at AS endedAt, outcome
  FROM pomodoro_sections WHERE started_at >= ? AND started_at < ? ORDER BY started_at, id`;

const EVENTS = `SELECT client_id AS clientId, device, at, type, detail
  FROM pomodoro_events WHERE at >= ? AND at < ? ORDER BY at, id`;

/**
 * The Day timeline: the Sections that started on `?day=` and the events logged on it, oldest first. The phone reads
 * it as the owner; the Macs read `/api/pomodoro/day/mac` with a service token.
 */
export async function onRequestGet({ request, env }: PagesContext) {
  const day = await authorizedDay(request, env, authorizeWriter);

  if (day instanceof Response) return day;
  const bounds = [isoAt(day), isoAt(shiftDay(day, 1))];

  const [sections, events] = await Promise.all([
    env.DB.prepare(SECTIONS)
      .bind(...bounds)
      .all(),
    env.DB.prepare(EVENTS)
      .bind(...bounds)
      .all(),
  ]);

  return json(PomodoroDayBody.parse({ day, sections: sections.results, events: events.results }));
}
