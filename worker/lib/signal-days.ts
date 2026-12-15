import { authorizeWriter } from "./auth";
import type { Env } from "./env";
import { json } from "./json";
import { EVERY_DAY, readSignalDays } from "./period-reads";

/** Lists a Work table under `key`, in `query`'s order; a service token can read it as well as write it. */
export async function listDays(request: Request, env: Env, key: string, query: string) {
  const viewer = await authorizeWriter(request, env);

  if (viewer instanceof Response) return viewer;
  const { results } = await env.DB.prepare(query).bind().all();

  return json({ [key]: results });
}

/** Lists every Day of a Signal under its name, newest first; a service token can read it as well as write it. */
export async function listSignalDays(request: Request, env: Env, signal: "sleep" | "activity") {
  const viewer = await authorizeWriter(request, env);

  if (viewer instanceof Response) return viewer;
  const days = await readSignalDays(env, EVERY_DAY, [signal]);

  return json({ [signal]: days[signal].toReversed() });
}
