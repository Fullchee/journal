import type { Env, PagesContext } from "@worker/lib/env";
import { accessHeaders, apiRequest, OWNER, type RequestBody } from "@worker/test/helpers/env";

type Handler = (context: PagesContext<string>) => Promise<Response>;

interface CallOptions {
  body?: RequestBody;
  /** `null` sends no Access token. */
  email?: string | null;
  /** Replaces the owner's Access header, e.g. with a service token's. */
  headers?: Record<string, string>;
  /** Defaults to `{ id: ["7"] }` for a path ending in `/7`, as the `[[id]]` routes read it. */
  params?: PagesContext<string>["params"];
}

/** Calls `handler` as the router would for `request`, such as "PATCH /api/circles/7", from the owner by default. */
export function call(
  handler: Handler,
  env: Env,
  request: string,
  { body, email = OWNER, headers, params }: CallOptions = {},
) {
  const space = request.indexOf(" ");
  const path = request.slice(space + 1);
  const id = /\/(\d+)$/.exec(path)?.[1];

  return handler({
    env,
    params: params ?? (id === undefined ? {} : { id: [id] }),
    request: apiRequest(request.slice(0, space), `https://x${path}`, {
      body,
      headers: headers ?? accessHeaders(email),
    }),
  });
}
