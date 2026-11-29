import assert from "node:assert/strict";
import { onRequestPost as postUndo } from "@worker/api/log/undo";
import { onRequestPost as postOneOff } from "@worker/api/log/one-off";
import type { Env } from "@worker/lib/env";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { makeD1, rows } from "@worker/test/helpers/d1";
import { makeEnv } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

// Undo deletes a Habit the log box created; a row that references it must keep it, or D1's foreign key fails the whole Undo.
test("Undo's delete of a created Habit checks every foreign key to habits", async () => {
  const DB = makeD1();
  const sqls: string[] = [];

  const env: Env = {
    ...makeEnv(),
    DB: {
      ...DB,
      prepare: (sql) => {
        sqls.push(sql);

        return DB.prepare(sql);
      },
    },
  };

  const saved = call(postOneOff, env, "POST /api/log/one-off", {
    body: {
      text: "go portaging",
      one_off: { name: "Go portaging", date: "2099-06-01", why: "", usual_when: "" },
    },
  });

  const { action } = await expectJson(saved, 200, z.object({ action: z.number() }));

  await call(postUndo, env, `POST /api/log/${action}/undo`, { params: { id: String(action) } });

  const createdHabitDelete = sqls.find((sql) => sql.startsWith("DELETE FROM habits"));

  const references = await rows<{ tbl: string; col: string }>(
    { DB },
    'SELECT m.name AS tbl, f."from" AS col FROM sqlite_master m, pragma_foreign_key_list(m.name) f ' +
      "WHERE m.type = 'table' AND f.\"table\" = 'habits'",
  );

  assert.ok(references.length > 0);

  const unchecked = references.filter(
    ({ tbl, col }) =>
      !new RegExp(String.raw`SELECT 1 FROM ${tbl} WHERE [^)]*\b${col} = \?1`).test(
        createdHabitDelete ?? "",
      ),
  );

  assert.deepEqual(unchecked, []);
});
