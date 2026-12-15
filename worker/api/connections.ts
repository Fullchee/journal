import {
  ConnectionChange,
  Meetup,
  type Connection,
  type ConnectionMatch,
  type ConnectionLink,
  type ConnectionRef,
} from "@/core";
import { authorize } from "@worker/lib/auth";
import {
  type ConnectionChanges,
  createConnection,
  deleteConnection,
  updateConnection,
} from "@worker/lib/connection-records";
import type { PagesContext, SqlValue } from "@worker/lib/env";
import { json, readJson } from "@worker/lib/json";
import { authorizedRowId, rowIdOf } from "@worker/lib/row-id";
import { logCircleInteractions } from "@worker/lib/circle-interactions";
import { readInteractions } from "@worker/lib/interaction-store";
import { like } from "@worker/lib/like";
import { replaceNoteBody } from "@worker/lib/note-body";
import * as z from "zod/mini";

type ConnectionContext = PagesContext<"id">;

interface MemberRow {
  connectionId: number;
  name: string;
}

// SQLite stores `yearly` as 0 or 1.
interface DateRow {
  connectionId: number;
  label: string;
  date: string;
  yearly: number;
}

const COLUMNS =
  "id, name, closeness, cadence_days AS cadenceDays, (SELECT max(i.day) FROM interaction_connections ic JOIN interactions i ON i.id = ic.interaction_id WHERE ic.connection_id = connections.id) AS lastContactedOn, follow_ups AS followUps, meetups, grow_closer AS growCloser, plan_checked_at AS planCheckedAt, how_we_met AS howWeMet, contact_id AS contactId, met_through_id AS metThroughId, (SELECT name FROM connections m WHERE m.id = connections.met_through_id) AS metThroughName";

const StoredMeetups = z.array(Meetup);

// A link row belongs to both people, so it reads once from each side.
const readLinks = (env: ConnectionContext["env"], id: number | null) =>
  env.DB.prepare(
    `SELECT l.connection_id AS ownerId, c.id, c.name, l.label FROM connection_links l JOIN connections c ON c.id = l.other_id ${id === null ? "" : "WHERE l.connection_id = ?"}
    UNION ALL
    SELECT l.other_id, c.id, c.name, l.label FROM connection_links l JOIN connections c ON c.id = l.connection_id ${id === null ? "" : "WHERE l.other_id = ?"}
    ORDER BY name COLLATE NOCASE`,
  )
    .bind(...(id === null ? [] : [id, id]))
    .all<ConnectionLink & { ownerId: number }>();

const readIntroduced = (env: ConnectionContext["env"], id: number | null) =>
  env.DB.prepare(
    `SELECT met_through_id AS byId, id, name FROM connections WHERE met_through_id ${id === null ? "IS NOT NULL" : "= ?"} ORDER BY name COLLATE NOCASE`,
  )
    .bind(...(id === null ? [] : [id]))
    .all<ConnectionRef & { byId: number }>();

const refOf = ({ id, name }: ConnectionRef): ConnectionRef => ({ id, name });

async function readAll(env: ConnectionContext["env"], id: number | null) {
  // `meetups` comes back as its stored JSON text, and SQLite stores `growCloser` as 0 or 1.
  type Row = Omit<
    Connection,
    "dates" | "meetups" | "growCloser" | "circles" | "metThrough" | "introduced" | "links"
  > & {
    meetups: string;
    growCloser: number;
    metThroughId: number | null;
    metThroughName: string | null;
    body?: string;
  };

  const where = id === null ? "" : "WHERE id = ?";
  const args = id === null ? [] : [id];
  const extra = id === null ? "" : ", body";

  const [
    { results: rows },
    { results: dates },
    { results: members },
    { results: links },
    { results: introduced },
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT ${COLUMNS}${extra} FROM connections ${where} ORDER BY name COLLATE NOCASE`,
    )
      .bind(...args)
      .all<Row>(),
    env.DB.prepare(
      `SELECT connection_id AS connectionId, label, date, yearly FROM connection_dates ${id === null ? "" : "WHERE connection_id = ?"} ORDER BY substr(date, -5), id`,
    )
      .bind(...args)
      .all<DateRow>(),
    env.DB.prepare(
      `SELECT connection_id AS connectionId, name FROM connection_circles JOIN circles ON circles.id = circle_id ${id === null ? "" : "WHERE connection_id = ?"} ORDER BY name COLLATE NOCASE`,
    )
      .bind(...args)
      .all<MemberRow>(),
    readLinks(env, id),
    readIntroduced(env, id),
  ]);

  return rows.map(({ meetups, growCloser, metThroughId, metThroughName, ...row }) =>
    Object.assign(row, {
      meetups: StoredMeetups.parse(JSON.parse(meetups)),
      growCloser: growCloser === 1,
      circles: members.filter((m) => m.connectionId === row.id).map((m) => m.name),
      metThrough:
        metThroughId === null || metThroughName === null
          ? null
          : { id: metThroughId, name: metThroughName },
      introduced: introduced.filter((p) => p.byId === row.id).map((p) => refOf(p)),
      links: links
        .filter((l) => l.ownerId === row.id)
        .map(({ id: linked, name, label }) => ({ id: linked, name, label })),
      dates: dates
        .filter((d) => d.connectionId === row.id)
        .map(({ label, date, yearly }) => ({ label, date, yearly: yearly === 1 })),
    }),
  );
}

const SEARCHED = ["name", "body", "follow_ups", "how_we_met"];

// The first line of the follow-ups or notes that holds the query, as plain text, so a result shows why it matched.
const matchingLine = (texts: string[], q: string) =>
  (
    texts
      .flatMap((text) => text.split("\n"))
      .find((line) => line.toLowerCase().includes(q.toLowerCase())) ?? ""
  )
    .replace(/^\s*(?:[-*]|\d+\.)\s+/, "")
    .replaceAll("**", "")
    .trim();

// People whose name, notes, follow-ups, Interaction notes, meetup labels, date labels or Circle names hold `q`; meetups match on the label, not their JSON keys. LIKE ignores case for ASCII letters only.
async function search(env: ConnectionContext["env"], q: string): Promise<ConnectionMatch[]> {
  const likes = SEARCHED.map((c) => String.raw`${c} LIKE ? ESCAPE '\'`).join(" OR ");

  const { results } = await env.DB.prepare(
    String.raw`SELECT id, name, body, follow_ups AS followUps, how_we_met AS howWeMet,
        (SELECT coalesce(group_concat(i.note, char(10)), '') FROM interactions i JOIN interaction_connections ic ON ic.interaction_id = i.id WHERE ic.connection_id = connections.id AND i.note LIKE ? ESCAPE '\') AS interactionNotes
      FROM connections
      WHERE ${likes}
        OR EXISTS (SELECT 1 FROM json_each(meetups) WHERE json_extract(value, '$.label') LIKE ? ESCAPE '\')
        OR id IN (SELECT connection_id FROM connection_dates WHERE label LIKE ? ESCAPE '\')
        OR id IN (SELECT connection_id FROM connection_circles JOIN circles ON circles.id = circle_id WHERE name LIKE ? ESCAPE '\')
        OR interactionNotes <> ''
      ORDER BY name COLLATE NOCASE`,
  )
    .bind(...["interaction", ...SEARCHED, "meetup", "date", "circle"].map(() => like(q)))
    .all<{
      id: number;
      name: string;
      body: string;
      followUps: string;
      howWeMet: string;
      interactionNotes: string;
    }>();

  return results.map(({ id, name, body, followUps, howWeMet, interactionNotes }) => ({
    id,
    name,
    match: matchingLine([followUps, howWeMet, body, interactionNotes], q),
  }));
}

export async function onRequestGet(context: ConnectionContext) {
  const id = await authorizedRowId(context);

  if (id instanceof Response) return id;
  await logCircleInteractions(context.env, new Date());
  const q = new URL(context.request.url).searchParams.get("q")?.trim() ?? "";

  if (id === null && q !== "") return json({ found: await search(context.env, q) });

  const connections = await readAll(context.env, id);

  if (id === null) return json({ connections });

  const [found] = connections;

  // `title` and `body` let the shared Note view render and save the notes.
  return found
    ? json({
        item: {
          ...found,
          title: found.name,
          interactions: await readInteractions(context.env, found.id),
        },
      })
    : json({ error: "not found" }, 404);
}

const meetupOf = ({
  label,
  days,
  time = "",
}: NonNullable<ConnectionChange["meetups"]>[number]): Meetup => {
  const meetup = { label: label.trim(), days: [...new Set(days)].toSorted((a, b) => a - b) };

  return time === "" ? meetup : { ...meetup, time };
};

// Each scalar column a payload sets, with its value; a field left out keeps its saved value.
function updatesOf(payload: ConnectionChange) {
  const now = new Date().toISOString();

  const {
    name,
    closeness,
    cadenceDays,
    followUps,
    howWeMet,
    meetups,
    growCloser,
    contactId,
    metThroughId,
  } = payload;

  const columns: [string, SqlValue | undefined][] = [
    ["name", name?.trim()],
    ["closeness", closeness],
    ["cadence_days", cadenceDays],
    ["follow_ups", followUps],
    ["how_we_met", howWeMet?.trim()],
    ["meetups", meetups && JSON.stringify(meetups.map((meetup) => meetupOf(meetup)))],
    ["grow_closer", growCloser === undefined ? undefined : Number(growCloser)],
    ["plan_checked_at", payload.planChecked && now],
    ["contact_id", contactId],
    ["met_through_id", metThroughId],
  ];

  const updates: ConnectionChanges["updates"] = [];

  for (const [column, value] of columns) if (value !== undefined) updates.push({ column, value });

  return updates;
}

const changesOf = (payload: ConnectionChange): ConnectionChanges => ({
  updates: updatesOf(payload),
  dates: payload.dates?.map(({ label, date, yearly }) => ({ label: label.trim(), date, yearly })),
  circles: payload.circles,
  links: payload.links?.map(({ id, label }) => ({ id, label: label.trim() })),
  metThroughId: payload.metThroughId,
});

const isEmpty = ({ updates, dates, circles, links }: ConnectionChanges) =>
  [dates, circles, links].every((change) => change === undefined) && updates.length === 0;

const CONFLICT = { error: "a connection with that name exists" };

/** A create takes every field a PATCH does, so one call (such as from the journal skill) saves a whole person. */
export async function onRequestPost(context: ConnectionContext) {
  const viewer = await authorize(context.request, context.env);

  if (viewer instanceof Response) return viewer;

  if (rowIdOf(context) !== null) return json({ error: "not found" }, 404);
  const payload = await readJson(context.request, ConnectionChange);

  if (payload?.name === undefined) return json({ error: "invalid connection" }, 400);
  const { name, ...rest } = payload;
  const changes = changesOf(rest);

  const id = await createConnection(context.env, name, changes);

  if (id === "invalid") return json({ error: "invalid connection" }, 400);

  return id === "duplicate" ? json(CONFLICT, 409) : json({ id }, 201);
}

async function ownedId(context: ConnectionContext): Promise<Response | number> {
  const viewer = await authorize(context.request, context.env);

  return viewer instanceof Response
    ? viewer
    : (rowIdOf(context) ?? json({ error: "not found" }, 404));
}

export async function onRequestPatch(context: ConnectionContext) {
  const id = await ownedId(context);

  if (id instanceof Response) return id;
  const payload = await readJson(context.request, ConnectionChange);
  const changes = payload === null ? null : changesOf(payload);

  if (changes === null || isEmpty(changes)) return json({ error: "invalid connection" }, 400);

  return {
    saved: () => onRequestGet(context),
    missing: () => json({ error: "not found" }, 404),
    duplicate: () => json(CONFLICT, 409),
    invalid: () => json({ error: "invalid connection" }, 400),
  }[await updateConnection(context.env, id, changes)]();
}

export async function onRequestPut(context: ConnectionContext) {
  const id = await ownedId(context);

  return id instanceof Response
    ? id
    : ((await replaceNoteBody(context.request, context.env, "connections", id)) ??
        onRequestGet(context));
}

export async function onRequestDelete(context: ConnectionContext) {
  const id = await ownedId(context);

  if (id instanceof Response) return id;

  return (await deleteConnection(context.env, id))
    ? new Response(null, { status: 204 })
    : json({ error: "not found" }, 404);
}
