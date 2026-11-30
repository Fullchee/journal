import { authorizedBody, authorizeWriter } from "@worker/lib/auth";
import { Device } from "@worker/lib/device";
import type { Env, PagesContext } from "@worker/lib/env";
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
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (client_id) DO NOTHING`;

const INSERT_EVENT = `INSERT INTO pomodoro_events (client_id, device, at, type, detail)
  VALUES (?, ?, ?, ?, ?) ON CONFLICT (client_id) DO NOTHING`;

type StoredEvent = z.infer<typeof Event>;

/** Pushes each event to the settings password holder's ntfy topic; false when any push failed. */
async function pushAlerts({ NTFY_URL }: Env, device: string, events: StoredEvent[]) {
  if (NTFY_URL === undefined) return true;

  try {
    const sent = await Promise.all(
      events.map((e) =>
        fetch(NTFY_URL, {
          method: "POST",
          body: e.detail === "" ? e.type : e.detail,
          headers: {
            Title: `Pomodoro tamper on ${device}: ${e.type}`,
            Priority: "high",
            Tags: "warning",
          },
        }),
      ),
    );

    return sent.every((res) => res.ok);
  } catch {
    return false;
  }
}

const DELETE_EVENT = "DELETE FROM pomodoro_events WHERE client_id = ?";

/**
 * Stores a device's finished Sections and its events; a row already stored under its `clientId` is skipped, so the
 * reply counts only new rows. The Macs post to `/api/pomodoro/mac` with an Access service token; the phone posts to
 * `/api/pomodoro`, and its new tamper events go to the holder's ntfy topic.
 */
export async function onRequestPost(context: PagesContext) {
  const body = await authorizedBody(context, Upload, "invalid pomodoro upload", authorizeWriter);

  if (body instanceof Response) return body;
  const { DB } = context.env;
  const { device, sections, events } = body;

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
  // The Macs' daemon pushes its own tamper alerts; the phone's reach the holder only through here.
  const fromMac = new URL(context.request.url).pathname.endsWith("/mac");

  const alerts = events.filter(
    (e, i) => added[sections.length + i] === 1 && e.type.startsWith("tamper-"),
  );

  // An alert that didn't go out un-stores its event, so the phone's retry stores and pushes it again.
  if (!fromMac && alerts.length > 0 && !(await pushAlerts(context.env, device, alerts))) {
    await DB.batch(alerts.map((e) => DB.prepare(DELETE_EVENT).bind(e.clientId)));

    return json({ error: "tamper alert not sent" }, 502);
  }

  return json({
    stored: {
      sections: sum(added.slice(0, sections.length)),
      events: sum(added.slice(sections.length)),
    },
  });
}
