import { PHONE_SEEN_DAYS, PhoneDevice, shiftDay, torontoDay, type PhonesBody } from "@/core";
import { authorize, authorizedBody } from "@worker/lib/auth";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import * as z from "zod/mini";

const Register = z.object({ device: PhoneDevice, name: z.string().check(z.maxLength(100)) });

const REGISTER = `INSERT INTO phones (device, name, last_seen) VALUES (?, ?, ?)
  ON CONFLICT (device) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen`;

/** The Phones seen in the last 30 Days, and every Phone setting on them. */
export async function onRequestGet({ request, env }: PagesContext) {
  const viewer = await authorize(request, env);

  if (viewer instanceof Response) return viewer;
  const seenFrom = shiftDay(torontoDay(new Date()), -PHONE_SEEN_DAYS);

  const [phones, settings] = await Promise.all([
    env.DB.prepare("SELECT device, name FROM phones WHERE last_seen >= ? ORDER BY name")
      .bind(seenFrom)
      .all<PhonesBody["phones"][number]>(),
    env.DB.prepare(
      `SELECT s.habit_id AS habitId, s.device, s.alarm_time AS time FROM phone_settings s
        JOIN phones p ON p.device = s.device WHERE p.last_seen >= ?`,
    )
      .bind(seenFrom)
      .all<PhonesBody["settings"][number]>(),
  ]);

  return json({ phones: phones.results, settings: settings.results } satisfies PhonesBody);
}

/** A Phone registers each time the app opens, which marks it seen today. */
export async function onRequestPost(context: PagesContext) {
  const body = await authorizedBody(context, Register, "invalid phone");

  if (body instanceof Response) return body;

  await context.env.DB.prepare(REGISTER).bind(body.device, body.name, torontoDay(new Date())).run();

  return json({ device: body.device });
}
