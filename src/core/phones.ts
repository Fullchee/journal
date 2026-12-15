import * as z from "zod/mini";

import { ClockTime, type Habit } from "./habits-view";
import { DEVICE_NAME } from "./screen-time";

/** A Phone's id: the slug of its Android device name, picked once when the app first runs there. */
export const PhoneDevice = z.string().check(z.regex(DEVICE_NAME));

/** An Android phone that opened the app in the last 30 days; `name` is its Android device name. */
const Phone = z.object({ device: PhoneDevice, name: z.string() });

export type Phone = z.infer<typeof Phone>;

/** One Phone's change to one Habit's Alarm: `time` null turns it off there, a time moves it there. */
const PhoneSetting = z.object({
  habitId: z.string(),
  device: PhoneDevice,
  time: z.nullable(ClockTime),
});

export type PhoneSetting = z.infer<typeof PhoneSetting>;

export const PhonesBody = z.object({ phones: z.array(Phone), settings: z.array(PhoneSetting) });

export type PhonesBody = z.infer<typeof PhonesBody>;

/** A Phone unseen this many Days drops off the list; its Phone settings stay for when it comes back. */
export const PHONE_SEEN_DAYS = 30;

/** `device`'s Phone settings by Habit id; a Phone holds at most one setting per Habit. */
export function phoneSettingsFor(
  settings: PhoneSetting[],
  device: string,
): Map<string, PhoneSetting> {
  return new Map(
    settings.flatMap((setting) => (setting.device === device ? [[setting.habitId, setting]] : [])),
  );
}

/** The Habits as `device` rings them: its Phone settings turn an Alarm off or move it to another time. */
export function habitsOnPhone(habits: Habit[], settings: PhoneSetting[], device: string): Habit[] {
  const mine = phoneSettingsFor(settings, device);

  return habits.map((habit) => {
    const setting = mine.get(habit.id);

    if (setting === undefined || habit.alarm === null) return habit;

    return {
      ...habit,
      alarm: setting.time === null ? null : { ...habit.alarm, time: setting.time },
    };
  });
}

/** The Habits whose ring the owner silenced on `day`; a silence holds on every Phone. */
export const SilencedAlarms = z.object({ day: z.string(), habits: z.array(z.string()) });

export type SilencedAlarms = z.infer<typeof SilencedAlarms>;
