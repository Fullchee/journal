import type * as z from "zod/mini";
import type { Ai, Json } from "./env";

/** Unmeasured: spec open question 1 asks to time this against 20 sample sentences before trusting it. */
const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

interface Question<Reply extends z.ZodMiniType> {
  system: string;
  user: string;
  /** Wrap it in `z.catch` to turn an off-format reply into a fallback instead of null. */
  reply: Reply;
  /** Turns on JSON mode, so Workers AI answers in this shape. */
  jsonSchema?: Json;
}

type ModelResponse = Awaited<ReturnType<Ai["run"]>>["response"];

/** JSON mode hands back `response` already parsed; otherwise it is text. A reply with no JSON reaches `reply` as undefined. */
function readReply<Reply extends z.ZodMiniType>(
  response: ModelResponse,
  reply: Reply,
): z.infer<Reply> | null {
  if (response instanceof Object) return reply.safeParse(response).data ?? null;
  const text = response ?? "";
  // The JSON may sit in a code fence or among prose, so it runs from the first brace to the last.
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);

  try {
    return reply.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    return reply.safeParse(undefined).data ?? null;
  }
}

/**
 * The one call to Workers AI: the model's reply checked against `reply`.
 * Null when the model can't be reached or `reply` rejects what it said; never throws.
 */
export async function askModel<Reply extends z.ZodMiniType>(
  ai: Ai,
  { system, user, reply, jsonSchema }: Question<Reply>,
): Promise<z.infer<Reply> | null> {
  try {
    const { response } = await ai.run(MODEL, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      ...(jsonSchema !== undefined && {
        response_format: { type: "json_schema", json_schema: jsonSchema },
      }),
    });

    return readReply(response, reply);
  } catch {
    return null;
  }
}
