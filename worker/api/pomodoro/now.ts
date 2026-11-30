import { authorizeWriter } from "@worker/lib/auth";
import type { Env, PagesContext } from "@worker/lib/env";
import { json, readJson } from "@worker/lib/json";
import { Device, Instant, Label, PlannedMinutes } from "@worker/lib/pomodoro";
import { ClientId } from "@worker/lib/uuid";
import * as z from "zod/mini";

const MINUTE_MS = 60_000;

// The lock counts a wall-clock jump over 2 minutes as tampering, so a device clock is trusted that far ahead.
const CLOCK_SKEW_MS = 2 * MINUTE_MS;

// A 10-minute Break plus the 30-minute tamper penalty, with room for a longer Break setting.
const MAX_BREAK_MINUTES = 60;

const Claim = z
  .object({
    clientId: ClientId,
    device: Device,
    label: Label,
    plannedMinutes: PlannedMinutes,
    breakMinutes: z.int().check(z.gte(1), z.lte(MAX_BREAK_MINUTES)),
    startedAt: Instant,
    endedAt: z._default(z.nullable(Instant), null),
  })
  .check(z.refine(({ startedAt, endedAt }) => endedAt === null || endedAt >= startedAt));

type Claim = z.infer<typeof Claim>;

interface NowRow {
  clientId: string;
  device: string;
  label: string;
  plannedMinutes: number;
  breakMinutes: number;
  startedAt: string;
  endedAt: string | null;
  idleAt: string;
}

const plus = (at: string, minutes: number) =>
  new Date(Date.parse(at) + minutes * MINUTE_MS).toISOString();

/** A Section ends early when the device says so (`pomo done`), else when its minutes run out; its Break follows. */
const sectionEnd = ({ startedAt, plannedMinutes, endedAt }: Claim | NowRow) =>
  endedAt ?? plus(startedAt, plannedMinutes);

const idleAt = (claim: Claim) => plus(sectionEnd(claim), claim.breakMinutes);

/** What runs at `now`: the Section, its Break, or nothing; `endsAt` is when that state ends. */
function nowOf(row: NowRow | undefined, now: string) {
  if (row === undefined || row.idleAt <= now) return { state: "idle" } as const;
  const { idleAt: breakEnd, ...section } = row;
  const end = sectionEnd(row);

  return end > now
    ? { state: "section", ...section, endsAt: end }
    : { state: "break", ...section, endsAt: breakEnd };
}

async function readNow(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT client_id AS clientId, device, label, planned_minutes AS plannedMinutes, break_minutes AS breakMinutes,
      started_at AS startedAt, ended_at AS endedAt, idle_at AS idleAt FROM pomodoro_now WHERE id = 1`,
  )
    .bind()
    .all<NowRow>();

  return results[0];
}

/** The shared timeline. The phone reads it as the owner; the Macs read `/api/pomodoro/now/mac` with a service token. */
export async function onRequestGet({ request, env }: PagesContext) {
  const viewer = await authorizeWriter(request, env);

  if (viewer instanceof Response) return viewer;

  return json({ now: nowOf(await readNow(env), new Date().toISOString()) });
}

// A device's next Section replaces its own row, since its clock may run ahead of the Worker's. Another device's claim
// gives way once its Break is over, or to a claim that started earlier (two offline starts).
const CLAIM = `INSERT INTO pomodoro_now
  (id, client_id, device, label, planned_minutes, break_minutes, started_at, ended_at, idle_at)
  VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET client_id = excluded.client_id, device = excluded.device, label = excluded.label,
    planned_minutes = excluded.planned_minutes, break_minutes = excluded.break_minutes,
    started_at = excluded.started_at, ended_at = excluded.ended_at, idle_at = excluded.idle_at
  WHERE pomodoro_now.client_id <> excluded.client_id
    AND (pomodoro_now.device = excluded.device OR pomodoro_now.idle_at <= ?
      OR excluded.started_at < pomodoro_now.started_at)`;

// No path adds minutes to a Section, so a repeat claim only records its end, once.
const END = `UPDATE pomodoro_now SET ended_at = ?, idle_at = ? WHERE client_id = ? AND ended_at IS NULL`;

/**
 * Claims the shared timeline for a Section, or records the end of the device's own. A claim that loses gets 409 with
 * the Section that won, and the device keeps its own as a plain log entry. The Macs post to `/api/pomodoro/now/mac`.
 */
export async function onRequestPost({ request, env }: PagesContext) {
  const viewer = await authorizeWriter(request, env);

  if (viewer instanceof Response) return viewer;
  const claim = await readJson(request, Claim);
  const now = new Date().toISOString();
  const latest = new Date(Date.now() + CLOCK_SKEW_MS).toISOString();

  // endedAt is never before startedAt, so checking the later one covers both.
  if (claim === null || (claim.endedAt ?? claim.startedAt) > latest)
    return json({ error: "invalid claim" }, 400);

  const { clientId, endedAt } = claim;
  const breakEnd = idleAt(claim);

  const claimStatement = env.DB.prepare(CLAIM).bind(
    clientId,
    claim.device,
    claim.label,
    claim.plannedMinutes,
    claim.breakMinutes,
    claim.startedAt,
    endedAt,
    breakEnd,
    now,
  );

  const statements = [
    ...(breakEnd > now ? [claimStatement] : []),
    ...(endedAt === null ? [] : [env.DB.prepare(END).bind(endedAt, breakEnd, clientId)]),
  ];

  if (statements.length > 0) await env.DB.batch(statements);
  const row = await readNow(env);
  const body = { now: nowOf(row, now) };

  return row?.clientId === clientId ? json(body) : json({ error: "not claimed", ...body }, 409);
}
