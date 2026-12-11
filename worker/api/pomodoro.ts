import { authorizedBody, authorizeWriter } from "@worker/lib/auth";
import { Device } from "@worker/lib/device";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import { Instant, Label, PlannedMinutes } from "@worker/lib/pomodoro";
import { ClientId } from "@worker/lib/uuid";
import * as z from "zod/mini";

// One upload holds at most a few offline days of Sections and events.
const MAX_ROWS = 500;

const MAX_TASK = 200;
const MAX_DETAIL = 2000;

const Task = z.string().check(z.maxLength(MAX_TASK));

const Section = z
  .object({
    clientId: ClientId,
    focusPlanId: ClientId,
    task: z._default(Task, ""),
    label: Label,
    plannedMinutes: PlannedMinutes,
    startedAt: Instant,
    endedAt: Instant,
    outcome: z.enum(["done", "missed"]),
  })
  .check(z.refine(({ startedAt, endedAt }) => endedAt >= startedAt));

/** Event types belong to the Mac (`break`, `call-hold`, `tamper-app-killed`…), so any short kebab-case name is stored. */
const EventType = z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/u));

const Detail = z.string().check(z.maxLength(MAX_DETAIL));

const Event = z.object({
  clientId: ClientId,
  at: Instant,
  type: EventType,
  detail: z._default(Detail, ""),
});

const Sections = z.array(Section).check(z.maxLength(MAX_ROWS));

const Events = z.array(Event).check(z.maxLength(MAX_ROWS));

const Upload = z
  .object({
    device: Device,
    sections: z._default(Sections, []),
    events: z._default(Events, []),
  })
  .check(z.refine(({ sections, events }) => sections.length + events.length > 0));

const sum = (counts: number[]) => counts.reduce((total, n) => total + n, 0);

const INSERT_SECTION = `INSERT INTO pomodoro_sections
  (client_id, device, focus_plan_id, task, label, planned_minutes, started_at, ended_at, outcome)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
  WHERE NOT EXISTS (SELECT 1 FROM pomodoro_deleted_sections WHERE client_id = ?1)
  ON CONFLICT (client_id) DO NOTHING`;

const INSERT_EVENT = `INSERT INTO pomodoro_events (client_id, device, at, type, detail)
  VALUES (?, ?, ?, ?, ?) ON CONFLICT (client_id) DO NOTHING`;

const STORED_EVENT_IDS =
  "SELECT client_id FROM pomodoro_events WHERE client_id IN (SELECT value FROM json_each(?))";

// Under the phone's 10s read timeout, so the phone doesn't give up on a request whose push is still running.
const PUSH_TIMEOUT_MS = 5000;

type UploadEvent = z.infer<typeof Event>;

async function pushed(ntfyUrl: string, device: string, alerts: UploadEvent[]) {
  try {
    const res = await fetch(ntfyUrl, {
      method: "POST",
      body: alerts.map((e) => (e.detail === "" ? e.type : `${e.type}: ${e.detail}`)).join("\n"),
      headers: { Title: `Pomodoro tamper on ${device}`, Priority: "high", Tags: "warning" },
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });

    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Sends the upload's new tamper events to the settings password holder's ntfy topic as one message, before they are
 * stored: a stored tamper event has always gone out, so a cut-off request repeats an alert but never loses one.
 */
async function alertHolder(context: PagesContext, device: string, events: UploadEvent[]) {
  const { DB, NTFY_URL } = context.env;

  // The Macs' daemon pushes its own tamper alerts; the phone's reach the holder only through here.
  if (NTFY_URL === undefined || new URL(context.request.url).pathname.endsWith("/mac")) return;
  const tamper = events.filter((e) => e.type.startsWith("tamper-"));

  const { results } = await DB.prepare(STORED_EVENT_IDS)
    .bind(JSON.stringify(tamper.map((e) => e.clientId)))
    .all<{ client_id: string }>();

  const stored = new Set(results.map((row) => row.client_id));
  const alerts = tamper.filter((e) => !stored.has(e.clientId));

  if (alerts.length === 0 || (await pushed(NTFY_URL, device, alerts))) return;

  return json({ error: "tamper alert not sent" }, 502);
}

/**
 * Stores a device's finished Sections and its events; a row already stored or deleted under its `clientId` is skipped,
 * so the reply counts only new rows. The Macs post to `/api/pomodoro/mac` with an Access service token; the phone posts to
 * `/api/pomodoro`, and its new tamper events go to the holder's ntfy topic.
 */
export async function onRequestPost(context: PagesContext) {
  const body = await authorizedBody(context, Upload, "invalid pomodoro upload", authorizeWriter);

  if (body instanceof Response) return body;
  const { DB } = context.env;
  const { device, sections, events } = body;
  const unsent = await alertHolder(context, device, events);

  if (unsent !== undefined) return unsent;

  const results = await DB.batch([
    ...sections.map((s) =>
      DB.prepare(INSERT_SECTION).bind(
        s.clientId,
        device,
        s.focusPlanId,
        s.task,
        s.label,
        s.plannedMinutes,
        s.startedAt,
        s.endedAt,
        s.outcome,
      ),
    ),
    ...events.map((e) => DB.prepare(INSERT_EVENT).bind(e.clientId, device, e.at, e.type, e.detail)),
  ]);

  const added = results.map((result) => result.meta.changes);

  return json({
    stored: {
      sections: sum(added.slice(0, sections.length)),
      events: sum(added.slice(sections.length)),
    },
  });
}
