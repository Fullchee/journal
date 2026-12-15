import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { D1, D1Statement, Env, SqlValue } from "@worker/lib/env";

const MIGRATIONS = path.join(__dirname, "../../migrations");
const SEED = path.join(__dirname, "../fixtures/seed.sql");

/** The rows a raw SQLite query returns. */
export const sqliteRows = (db: DatabaseSync, sql: string, ...args: SqlValue[]) =>
  // Copied into the test realm: node:sqlite builds rows in the outer one, which fail strict deepEqual.
  Array.from(db.prepare(sql).all(...args), (row) => ({ ...row }));

const migrationSql = (file: string) => readFileSync(path.join(MIGRATIONS, file), "utf8");

const migrationFiles = () =>
  readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .toSorted((a, b) => a.localeCompare(b));

/**
 * In-memory SQLite with every migration before `migration` applied, so a test can seed old-shape rows.
 * `migrate` then runs `migration` in one transaction, as D1 does.
 */
export function beforeMigration(migration: string) {
  const db = new DatabaseSync(":memory:");

  for (const file of migrationFiles()) {
    if (file >= migration) break;
    db.exec(migrationSql(file));
  }

  const migrate = () => {
    db.exec("BEGIN");
    db.exec(migrationSql(migration));
    db.exec("COMMIT");
  };

  return { db, migrate };
}

/** One bound statement. D1 reports a failed one as a rejected promise, never a synchronous throw. */
function boundStatement(db: DatabaseSync, sql: string, args: SqlValue[]): D1Statement {
  const run = () => {
    const { changes, lastInsertRowid } = db.prepare(sql).run(...args);

    return {
      success: true,
      meta: { changes: Number(changes), last_row_id: Number(lastInsertRowid) },
    };
  };

  const rows = () => sqliteRows(db, sql, ...args);

  return {
    run: () => Promise.try(run),
    // SAFETY: SQLite rows are plain objects whose columns the caller names in `Row`.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- implements D1Statement's generic `all`
    all: <Row>() => Promise.try(() => ({ results: rows() as Row[] })),
  };
}

/** Wraps `db` so the `nth` (1-based) statement whose SQL matches `sql` reads no rows, as if another request deleted them in between. */
export function withVanishingRows(db: D1, sql: RegExp, nth = 1): D1 {
  let seen = 0;

  return {
    ...db,
    prepare: (text) => ({
      bind: (...args) => {
        const statement = db.prepare(text).bind(...args);

        if (!sql.test(text)) return statement;
        seen += 1;

        return seen === nth
          ? { ...statement, all: () => Promise.resolve({ results: [] }) }
          : statement;
      },
    }),
  };
}

/** Wraps `db` so every statement whose SQL matches `sql` fails, as a constraint or outage would mid-batch. */
export function withFailingStatement(db: D1, sql: RegExp): D1 {
  return {
    ...db,
    prepare: (text) => ({
      bind: (...args) => {
        const statement = db.prepare(text).bind(...args);

        return sql.test(text)
          ? { ...statement, run: () => Promise.reject(new Error(`failed: ${text}`)) }
          : statement;
      },
    }),
  };
}

/** The fake also runs raw SQL scripts, so tests can seed rows the API has no route for. */
export type TestD1 = D1 & { exec: (sql: string) => Promise<void> };

/**
 * In-memory SQLite exposing the slice of the D1 API the handlers use, built from the real migrations plus the example rows in `fixtures/seed.sql`.
 * `seeded: false` starts goals empty.
 */
export function makeD1({ seeded = true } = {}): TestD1 {
  const db = new DatabaseSync(":memory:");

  for (const file of migrationFiles()) db.exec(migrationSql(file));
  db.exec(readFileSync(SEED, "utf8"));

  if (!seeded) db.exec("DELETE FROM goals;");

  return {
    exec: (sql) =>
      Promise.try(() => {
        db.exec(sql);
      }),
    // Each bound statement runs synchronously underneath, so a transaction around them matches D1's batch.
    batch: async (statements) => {
      db.exec("BEGIN");

      try {
        const results = [];

        for (const statement of statements) results.push(await statement.run());
        db.exec("COMMIT");

        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    prepare: (sql) => ({ bind: (...args) => boundStatement(db, sql, args) }),
  };
}

/** Runs one statement, e.g. to seed a row. */
export const sql = ({ DB }: Pick<Env, "DB">, text: string, ...args: SqlValue[]) =>
  DB.prepare(text)
    .bind(...args)
    .run();

/** The rows a SELECT returns. */
export const rows = async <Row>({ DB }: Pick<Env, "DB">, text: string, ...args: SqlValue[]) =>
  (
    await DB.prepare(text)
      .bind(...args)
      .all<Row>()
  ).results;
