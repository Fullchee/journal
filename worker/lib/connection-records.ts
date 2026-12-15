import type { ConnectionDate } from "@/core";
import type { D1Statement, Env, SqlValue } from "@worker/lib/env";

/** True when every id names a saved Connection; no ids is true. */
export async function connectionsExist(env: Env, connectionIds: number[]) {
  const unique = [...new Set(connectionIds)];

  if (unique.length === 0) return true;

  const { results } = await env.DB.prepare(
    `SELECT id FROM connections WHERE id IN (${unique.map(() => "?").join(", ")})`,
  )
    .bind(...unique)
    .all();

  return results.length === unique.length;
}

/** What one save sets; a field left undefined keeps its saved value, and a list replaces the saved one. */
export interface ConnectionChanges {
  updates: { column: string; value: SqlValue }[];
  dates: ConnectionDate[] | undefined;
  circles: string[] | undefined;
  // A save replaces every link the person has, on either side.
  links: { id: number; label: string }[] | undefined;
  metThroughId: number | null | undefined;
}

/** `duplicate` covers any failed batch, of which a name clash is the one a valid change can cause. */
type Refusal = "invalid" | "duplicate";

// A create doesn't know its id until the batch runs, so each statement finds the person by their unique name instead.
type Key = { column: "id"; value: number } | { column: "name"; value: string };

// A person can't be linked to or introduced by themselves or by someone who doesn't exist.
async function pointsAtNobody(
  env: Env,
  self: number | null,
  { metThroughId, links = [] }: ConnectionChanges,
) {
  const ids = [
    ...links.map((l) => l.id),
    ...(metThroughId === null || metThroughId === undefined ? [] : [metThroughId]),
  ];

  if (self !== null && ids.includes(self)) return true;

  return !(await connectionsExist(env, ids));
}

const rowsOf = (count: number, width: number) =>
  Array.from(
    { length: count },
    () => `(${Array.from({ length: width }, () => "?").join(", ")})`,
  ).join(", ");

// Each child INSERT joins the person's row, so a person who doesn't exist gets no rows.
function changeStatements(
  env: Env,
  key: Key,
  { updates, dates, circles, links }: ConnectionChanges,
) {
  const { DB } = env;
  const person = `(SELECT id FROM connections WHERE ${key.column} = ?)`;
  const sets = updates.map((u) => `${u.column} = ?`);

  const statements: D1Statement[] = [
    DB.prepare(
      `UPDATE connections SET ${[...sets, "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"].join(", ")} WHERE ${key.column} = ?`,
    ).bind(...updates.map((u) => u.value), key.value),
  ];

  // A person has a handful of dates, so a save replaces them all.
  if (dates) {
    statements.push(
      DB.prepare(`DELETE FROM connection_dates WHERE connection_id IN ${person}`).bind(key.value),
    );

    if (dates.length > 0)
      statements.push(
        DB.prepare(
          `INSERT INTO connection_dates (connection_id, label, date, yearly) SELECT p.id, v.column1, v.column2, v.column3 FROM connections p, (VALUES ${rowsOf(dates.length, 3)}) v WHERE p.${key.column} = ?`,
        ).bind(...dates.flatMap((d) => [d.label, d.date, d.yearly ? 1 : 0]), key.value),
      );
  }

  // One row per pair, lower id first, so a link reads the same from both people.
  if (links) {
    statements.push(
      DB.prepare(
        `DELETE FROM connection_links WHERE connection_id IN ${person} OR other_id IN ${person}`,
      ).bind(key.value, key.value),
    );

    if (links.length > 0)
      statements.push(
        DB.prepare(
          `INSERT INTO connection_links (connection_id, other_id, label) SELECT min(p.id, v.column1), max(p.id, v.column1), v.column2 FROM connections p, (VALUES ${rowsOf(links.length, 2)}) v WHERE p.${key.column} = ?`,
        ).bind(...links.flatMap((l) => [l.id, l.label]), key.value),
      );
  }

  // A Circle's name is unique ignoring case, so a name typed in another case joins the saved Circle.
  if (circles) {
    statements.push(
      DB.prepare(`DELETE FROM connection_circles WHERE connection_id IN ${person}`).bind(key.value),
    );

    if (circles.length > 0)
      statements.push(
        DB.prepare(`INSERT OR IGNORE INTO circles (name) VALUES ${rowsOf(circles.length, 1)}`).bind(
          ...circles,
        ),
        DB.prepare(
          `INSERT OR IGNORE INTO connection_circles (connection_id, circle_id) SELECT p.id, c.id FROM connections p, circles c WHERE p.${key.column} = ? AND c.name IN (${circles.map(() => "?").join(", ")})`,
        ).bind(key.value, ...circles),
      );
  }

  return statements;
}

/** Saves a new person and everything `changes` sets in one batch, so a failure saves nobody; returns their id. */
export async function createConnection(
  env: Env,
  name: string,
  changes: ConnectionChanges,
): Promise<number | Refusal> {
  if (await pointsAtNobody(env, null, changes)) return "invalid";
  const trimmed = name.trim();

  try {
    const runs = await env.DB.batch([
      env.DB.prepare("INSERT INTO connections (name) VALUES (?)").bind(trimmed),
      ...changeStatements(env, { column: "name", value: trimmed }, changes),
    ]);

    // D1 answers one run per statement; the 0 only types the empty case.
    return runs.slice(0, 1).reduce((_, { meta }) => meta.last_row_id, 0);
  } catch {
    return "duplicate";
  }
}

/** Saves `changes` to a person in one batch, so a failure keeps every old value. */
export async function updateConnection(
  env: Env,
  id: number,
  changes: ConnectionChanges,
): Promise<"saved" | "missing" | Refusal> {
  if (await pointsAtNobody(env, id, changes)) return "invalid";

  try {
    const runs = await env.DB.batch(changeStatements(env, { column: "id", value: id }, changes));

    return runs.slice(0, 1).some(({ meta }) => meta.changes > 0) ? "saved" : "missing";
  } catch {
    return "duplicate";
  }
}

/** Deletes a person and everything that points at them in one batch; false when they didn't exist. */
export async function deleteConnection(env: Env, id: number) {
  const { DB } = env;

  // D1 may not enforce ON DELETE CASCADE or SET NULL, so the dates, Circle memberships, links, met-through pointers
  // and Interaction links go first, with the Interactions only this person was in.
  const runs = await DB.batch([
    DB.prepare("DELETE FROM connection_dates WHERE connection_id = ?").bind(id),
    DB.prepare("DELETE FROM connection_circles WHERE connection_id = ?").bind(id),
    DB.prepare("DELETE FROM connection_links WHERE connection_id = ? OR other_id = ?").bind(id, id),
    DB.prepare("UPDATE connections SET met_through_id = NULL WHERE met_through_id = ?").bind(id),
    DB.prepare(
      "DELETE FROM interactions WHERE id IN (SELECT interaction_id FROM interaction_connections WHERE connection_id = ?) AND id NOT IN (SELECT interaction_id FROM interaction_connections WHERE connection_id <> ?)",
    ).bind(id, id),
    DB.prepare("DELETE FROM interaction_connections WHERE connection_id = ?").bind(id),
    DB.prepare("DELETE FROM connections WHERE id = ?").bind(id),
  ]);

  return runs.slice(-1).some(({ meta }) => meta.changes > 0);
}
