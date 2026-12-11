import { authorizedBody, authorizeWriter } from "@worker/lib/auth";
import { Device } from "@worker/lib/device";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import { Instant, Label, PlannedMinutes } from "@worker/lib/pomodoro";
import { ClientId } from "@worker/lib/uuid";
import * as z from "zod/mini";

// One request holds the edits a device made while offline.
const MAX_ROWS = 500;

const MAX_TASK = 200;

const Task = z.string().check(z.maxLength(MAX_TASK));

/** A Section as the Day timeline saves it: a new one, or a changed copy of one from any device. */
const Saved = z
  .object({
    clientId: ClientId,
    // A device knows the plan only for its own Sections; a new one with none gets its own.
    focusPlanId: z.optional(ClientId),
    task: z._default(Task, ""),
    label: Label,
    plannedMinutes: PlannedMinutes,
    startedAt: Instant,
    endedAt: Instant,
    outcome: z.enum(["done", "missed"]),
  })
  .check(z.refine(({ startedAt, endedAt }) => endedAt >= startedAt));

const SavedList = z.array(Saved).check(z.maxLength(MAX_ROWS));

const DeletedList = z.array(ClientId).check(z.maxLength(MAX_ROWS));

const Edits = z
  .object({
    device: Device,
    saved: z._default(SavedList, []),
    deleted: z._default(DeletedList, []),
  })
  .check(z.refine(({ saved, deleted }) => saved.length + deleted.length > 0));

// The device and plan stay those of the device that recorded the Section.
const SAVE = `INSERT INTO pomodoro_sections
  (client_id, device, focus_plan_id, task, label, planned_minutes, started_at, ended_at, outcome)
  SELECT ?1, ?2, coalesce(?3, ?1), ?4, ?5, ?6, ?7, ?8, ?9
  WHERE NOT EXISTS (SELECT 1 FROM pomodoro_deleted_sections WHERE client_id = ?1)
  ON CONFLICT (client_id) DO UPDATE SET task = excluded.task, label = excluded.label,
    planned_minutes = excluded.planned_minutes, started_at = excluded.started_at, ended_at = excluded.ended_at,
    outcome = excluded.outcome`;

const DELETE = "DELETE FROM pomodoro_sections WHERE client_id = ?";

const FORGET =
  "INSERT INTO pomodoro_deleted_sections (client_id) VALUES (?) ON CONFLICT DO NOTHING";

/**
 * Applies the Day timeline's edits: each saved Section is added or replaced under its `clientId`, and each deleted
 * one is removed for good. The Macs post to `/api/pomodoro/sections/mac` with a service token.
 */
export async function onRequestPost(context: PagesContext) {
  const body = await authorizedBody(context, Edits, "invalid section edits", authorizeWriter);

  if (body instanceof Response) return body;
  const { DB } = context.env;
  const { device, saved, deleted } = body;

  await DB.batch([
    ...saved.map((s) =>
      DB.prepare(SAVE).bind(
        s.clientId,
        device,
        s.focusPlanId ?? null,
        s.task,
        s.label,
        s.plannedMinutes,
        s.startedAt,
        s.endedAt,
        s.outcome,
      ),
    ),
    ...deleted.flatMap((clientId) => [
      DB.prepare(DELETE).bind(clientId),
      DB.prepare(FORGET).bind(clientId),
    ]),
  ]);

  return json({ saved: saved.length, deleted: deleted.length });
}
