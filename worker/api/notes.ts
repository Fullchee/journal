import { MAX_BODY_BYTES, NoteTitle } from "@/core";
import { authorize } from "@worker/lib/auth";
import type { D1, D1Statement, PagesContext } from "@worker/lib/env";
import {
  createGoal,
  deleteGoal,
  GoalFields,
  GoalPatch,
  updateGoal,
} from "@worker/lib/goal-records";
import { json, readJson } from "@worker/lib/json";
import { replaceNoteBody } from "@worker/lib/note-body";
import { unlessDuplicate } from "@worker/lib/unique";
import * as z from "zod/mini";

type NoteContext = PagesContext<"type" | "id">;

// `title` is the column shown in lists, `detail` the one beside it, `listed` more list columns and `extra`
// more detail columns. A `byTrack` list shows one track, `growth` unless `?track=` names another.
// SQL names come from here, never from the request.
const TYPES = {
  goals: {
    table: "goals",
    title: "title",
    detail: "state",
    order: "title",
    listed: ", parent_id AS parentId",
    extra: ", why",
    byTrack: false,
  },
  reflections: {
    table: "reflections",
    title: "period",
    detail: "period_kind",
    order: "period DESC",
    listed: "",
    extra: ", track",
    byTrack: true,
  },
  "health-records": {
    table: "health_records",
    title: "title",
    detail: "updated_at",
    order: "title",
    listed: "",
    extra: "",
    byTrack: false,
  },
  career: {
    table: "career_notes",
    title: "title",
    detail: "updated_at",
    order: "title",
    listed: "",
    extra: "",
    byTrack: false,
  },
};

const isNoteType = (name: string): name is keyof typeof TYPES => Object.hasOwn(TYPES, name);

// Matches /api/notes/<type> (list) or /api/notes/<type>/<id> (detail); anything else is not found.
function route({ params }: NoteContext) {
  const [name] = [params.type ?? []].flat();
  const segments = [params.id ?? []].flat();
  const [first] = segments;

  if (
    name === undefined ||
    !isNoteType(name) ||
    segments.length > 1 ||
    (first !== undefined && !/^\d+$/.test(first))
  )
    return null;

  return { name, type: TYPES[name], id: first === undefined ? null : Number(first) };
}

// Work retros share `reflections` with the Growth track's; review views read only `growth`.
const Track = z._default(z.enum(["growth", "work"]), "growth");

interface NoteRow {
  id: number;
  title: string;
  detail: string;
  updatedAt: string;
  body?: string;
  why?: string;
  parentId?: number | null;
}

export async function onRequestGet(context: NoteContext) {
  const viewer = await authorize(context.request, context.env);

  if (viewer instanceof Response) return viewer;
  const found = route(context);

  if (!found) return json({ error: "not found" }, 404);
  const { type, id } = found;
  const columns = `id, ${type.title} AS title, ${type.detail} AS detail, updated_at AS updatedAt${type.listed}`;

  if (id === null) {
    const track = Track.safeParse(
      new URL(context.request.url).searchParams.get("track") ?? undefined,
    );

    if (!track.success) return json({ error: "invalid track" }, 400);

    const { results } = await context.env.DB.prepare(
      `SELECT ${columns} FROM ${type.table}${type.byTrack ? " WHERE track = ?" : ""} ORDER BY ${type.order}`,
    )
      .bind(...(type.byTrack ? [track.data] : []))
      .all<NoteRow>();

    return json({ items: results });
  }

  const { results } = await context.env.DB.prepare(
    `SELECT ${columns}, body${type.extra} FROM ${type.table} WHERE id = ?`,
  )
    .bind(id)
    .all<NoteRow>();

  const [item] = results;

  return item ? json({ item }) : json({ error: "not found" }, 404);
}

const Body = z._default(
  z.string().check(z.refine((body) => new TextEncoder().encode(body).length <= MAX_BODY_BYTES)),
  "",
);

const ReflectionFields = z.object({
  track: Track,
  periodKind: z.enum(["week", "month", "quarter", "year"]),
  period: NoteTitle,
  body: Body,
});

// Health records and Career notes are only a unique title and a body.
const TitledFields = z.object({ title: NoteTitle, body: Body });

const insertReflection = (
  db: D1,
  { track, periodKind, period, body }: z.infer<typeof ReflectionFields>,
) =>
  db
    .prepare(
      "INSERT INTO reflections (track, period_kind, period, body) VALUES (?, ?, ?, ?) RETURNING id",
    )
    .bind(track, periodKind, period, body);

async function readTitledInsert(request: Request, db: D1, table: string) {
  const note = await readJson(request, TitledFields);

  return (
    note &&
    db
      .prepare(`INSERT INTO ${table} (title, body) VALUES (?, ?) RETURNING id`)
      .bind(note.title, note.body)
  );
}

// How POST builds each type's row; null means the payload is invalid.
async function readInsert(
  request: Request,
  name: keyof typeof TYPES,
  db: D1,
): Promise<D1Statement | null> {
  switch (name) {
    case "goals": {
      const goal = await readJson(request, GoalFields);

      return goal && createGoal(db, goal);
    }

    case "reflections": {
      const reflection = await readJson(request, ReflectionFields);

      return reflection && insertReflection(db, reflection);
    }

    case "health-records":
    case "career": {
      return readTitledInsert(request, db, TYPES[name].table);
    }
  }
}

// Titles and periods (within a track) are unique, so a clash is the one write error the owner can fix.
const DUPLICATE = () => json({ error: "a note with that title exists" }, 409);

export async function onRequestPost(context: NoteContext) {
  const viewer = await authorize(context.request, context.env);

  if (viewer instanceof Response) return viewer;
  const found = route(context);

  if (found?.id !== null) return json({ error: "not found" }, 404);

  const insert = await readInsert(context.request, found.name, context.env.DB);

  if (insert === null) return json({ error: "invalid note" }, 400);

  const created = await unlessDuplicate(insert.all<{ id: number }>());

  return created ? json({ id: created.results[0]?.id }, 201) : DUPLICATE();
}

export async function onRequestPatch(context: NoteContext) {
  const viewer = await authorize(context.request, context.env);

  if (viewer instanceof Response) return viewer;
  const found = route(context);

  if (found?.name !== "goals" || found.id === null) return json({ error: "not found" }, 404);

  const goal = await readJson(context.request, GoalPatch);

  if (goal === null) return json({ error: "invalid goal" }, 400);

  const update = await updateGoal(context.env.DB, found.id, goal);

  if (update === null) return json({ error: "invalid parent" }, 400);

  const updated = await unlessDuplicate(update.run());

  if (updated === null) return DUPLICATE();

  if (updated.meta.changes === 0) return json({ error: "not found" }, 404);

  return onRequestGet(context);
}

async function oneNote(context: NoteContext) {
  const viewer = await authorize(context.request, context.env);

  if (viewer instanceof Response) return viewer;
  const found = route(context);

  return found?.id === null || found?.id === undefined
    ? json({ error: "not found" }, 404)
    : { ...found, id: found.id };
}

export async function onRequestPut(context: NoteContext) {
  const found = await oneNote(context);

  return found instanceof Response
    ? found
    : ((await replaceNoteBody(context.request, context.env, found.type.table, found.id)) ??
        onRequestGet(context));
}

// The last statement removes the note itself, so its changes say whether it existed.
const deletes = (db: D1, name: keyof typeof TYPES, id: number) =>
  name === "goals"
    ? deleteGoal(db, id)
    : [db.prepare(`DELETE FROM ${TYPES[name].table} WHERE id = ?`).bind(id)];

export async function onRequestDelete(context: NoteContext) {
  const found = await oneNote(context);

  if (found instanceof Response) return found;

  const runs = await context.env.DB.batch(deletes(context.env.DB, found.name, found.id));
  const removed = runs.slice(-1).some(({ meta }) => meta.changes > 0);

  return removed ? new Response(null, { status: 204 }) : json({ error: "not found" }, 404);
}
