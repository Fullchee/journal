import { isoAt, PomodoroEvent, PomodoroSection, shiftDay } from "@/core";
import type { Env } from "@worker/lib/env";
import { EVERY_DAY } from "@worker/lib/period-reads";
import * as z from "zod/mini";

// Instants are stored as UTC ISO strings, so a Toronto Day's bounds compare as text.
const SECTIONS = `SELECT client_id AS clientId, device, task, label, planned_minutes AS plannedMinutes,
  started_at AS startedAt, ended_at AS endedAt, outcome
  FROM pomodoro_sections WHERE started_at >= ? AND started_at < ? ORDER BY started_at, id`;

const EVENTS = `SELECT client_id AS clientId, device, at, type, detail
  FROM pomodoro_events WHERE at >= ? AND at < ? ORDER BY at, id`;

/** The Sections that started and the events logged from Day `from` to Day `to` inclusive, oldest first. */
export async function readPomodoro(
  env: Env,
  { from, to = EVERY_DAY.to }: { from: string; to?: string },
) {
  const bounds = [isoAt(from), isoAt(shiftDay(to, 1))];

  const [sections, events] = await Promise.all([
    env.DB.prepare(SECTIONS)
      .bind(...bounds)
      .all(),
    env.DB.prepare(EVENTS)
      .bind(...bounds)
      .all(),
  ]);

  return {
    sections: z.array(PomodoroSection).parse(sections.results),
    events: z.array(PomodoroEvent).parse(events.results),
  };
}
