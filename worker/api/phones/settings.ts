import { ClockTime, PhoneDevice } from "@/core";
import { authorizedBody } from "@worker/lib/auth";
import type { PagesContext } from "@worker/lib/env";
import { json } from "@worker/lib/json";
import * as z from "zod/mini";

const Setting = z.object({ time: z.nullable(ClockTime) });

// `setting` null drops the Phone setting, so the Phone rings at the Habit's time again.
const Put = z.object({ habitId: z.string(), device: PhoneDevice, setting: z.nullable(Setting) });

const UPSERT = `INSERT INTO phone_settings (habit_id, device, alarm_time) VALUES (?, ?, ?)
  ON CONFLICT (habit_id, device) DO UPDATE SET alarm_time = excluded.alarm_time`;

/** Sets or clears one Phone's setting for one Habit's Alarm; either Phone may change any Phone's. */
export async function onRequestPut(context: PagesContext) {
  const body = await authorizedBody(context, Put, "invalid phone setting");

  if (body instanceof Response) return body;
  const { DB } = context.env;

  if (body.setting === null) {
    await DB.prepare("DELETE FROM phone_settings WHERE habit_id = ? AND device = ?")
      .bind(body.habitId, body.device)
      .run();

    return json({ habitId: body.habitId, device: body.device, setting: null });
  }

  try {
    await DB.prepare(UPSERT).bind(body.habitId, body.device, body.setting.time).run();
  } catch {
    // The foreign keys refuse a Habit or Phone that doesn't exist.
    return json({ error: "unknown habit or phone" }, 404);
  }

  return json(body);
}
