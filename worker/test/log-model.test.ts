import assert from "node:assert/strict";
import { askLogModel, type ModelContext } from "@worker/lib/log-model";

const context: ModelContext = { habits: [], today: "2026-11-06", time: "10:00", entries: {} };

test("askLogModel reads an off-format reply as one that says nothing, so the log box asks again", async () => {
  const ai = { run: () => Promise.resolve({ response: "no json" }) };

  assert.deepEqual(await askLogModel(ai, context, "x"), {});
});

test("askLogModel gives null when Workers AI can't be reached", async () => {
  const ai = { run: () => Promise.reject(new Error("down")) };

  assert.equal(await askLogModel(ai, context, "x"), null);
});
