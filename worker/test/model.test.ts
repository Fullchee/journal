import assert from "node:assert/strict";
import type { Ai } from "@worker/lib/env";
import { askModel } from "@worker/lib/model";
import * as z from "zod/mini";

const Reply = z.object({ action: z.string() });

const replying = (response: Awaited<ReturnType<Ai["run"]>>["response"]): Ai => ({
  run: () => Promise.resolve({ response }),
});

const ask = (ai: Ai, reply: z.ZodMiniType = Reply) =>
  askModel(ai, { system: "rules", user: "sentence", reply });

test("askModel sends the system and user messages to one model, in JSON mode only with a jsonSchema", async () => {
  const calls: Parameters<Ai["run"]>[] = [];

  const ai: Ai = {
    run: (...args) => {
      calls.push(args);

      return Promise.resolve({ response: '{"action":"ask"}' });
    },
  };

  const jsonSchema = { type: "object" };

  await askModel(ai, { system: "rules", user: "sentence", reply: Reply });
  await askModel(ai, { system: "rules", user: "sentence", reply: Reply, jsonSchema });

  const messages = [
    { role: "system", content: "rules" },
    { role: "user", content: "sentence" },
  ];

  assert.deepEqual(calls[0]?.[1], { messages });
  assert.deepEqual(calls[1]?.[1], {
    messages,
    response_format: { type: "json_schema", json_schema: jsonSchema },
  });
  assert.equal(calls[0][0], calls[1][0]);
});

test("askModel reads a reply Workers AI already parsed", async () => {
  assert.deepEqual(await ask(replying({ action: "log" })), { action: "log" });
});

test("askModel reads the JSON object a text reply wraps in prose or a code fence", async () => {
  assert.deepEqual(await ask(replying('Sure: ```json\n{"action":"ask"}\n``` done')), {
    action: "ask",
  });
});

test("askModel gives null for no JSON, broken JSON or a reply the schema rejects", async () => {
  for (const response of [undefined, "no json", "{ not json }", '{"action":1}', [], { action: 1 }])
    assert.equal(await ask(replying(response)), null, JSON.stringify(response));
});

test("askModel gives null when the model can't be reached", async () => {
  assert.equal(await ask({ run: () => Promise.reject(new Error("down")) }), null);
});

test("askModel hands an off-format reply to the schema, so a caught schema gives its fallback", async () => {
  const Lenient = z.catch(Reply, { action: "unclear" });

  for (const response of [undefined, "no json", "{ not json }", []])
    assert.deepEqual(await ask(replying(response), Lenient), { action: "unclear" });
  assert.equal(await ask({ run: () => Promise.reject(new Error("down")) }, Lenient), null);
});
