import assert from "node:assert/strict";
import type * as z from "zod/mini";

/** Asserts the status, then returns the body parsed by `schema`; without one it stays as loose as `Response#json`. */
export async function expectJson(
  response: Response | Promise<Response>,
  status?: number,
): ReturnType<Response["json"]>;

export async function expectJson<Schema extends z.ZodMiniType>(
  response: Response | Promise<Response>,
  status: number,
  schema: Schema,
): Promise<z.infer<Schema>>;

export async function expectJson(
  response: Response | Promise<Response>,
  status = 200,
  schema?: z.ZodMiniType,
) {
  const res = await response;
  assert.equal(res.status, status);
  const body: unknown = await res.json();

  return schema === undefined ? body : schema.parse(body);
}
