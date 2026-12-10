import storage from "expo-sqlite/kv-store";
import { useSyncExternalStore } from "react";

import { SilencedAlarms, torontoDay } from "@/core";

import { apiFetch } from "@/lib/api/api-fetch";

const SILENCED_KEY = "alarms.silenced";

export const canSilence = () => true;

// Only one Day's silences are kept: a ring silenced yesterday rings again today.
type Silenced = SilencedAlarms;

const NONE: string[] = [];

const listeners = new Set<() => void>();

// Read from the phone on first use, then replaced by each toggle.
interface SilencedStore {
  silenced: Silenced | null;
}

const store: SilencedStore = { silenced: null };

function stored(): Silenced {
  const text = storage.getItemSync(SILENCED_KEY);

  return text === null ? { day: "", habits: [] } : SilencedAlarms.parse(JSON.parse(text));
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function silencedToday() {
  const { day, habits } = (store.silenced ??= stored());

  return day === torontoDay(new Date()) ? habits : NONE;
}

/** The Habits whose ring the owner silenced today; kept on the phone too, so a silence holds offline and after a relaunch. */
export const useSilencedAlarms = () => useSyncExternalStore(subscribe, silencedToday);

function keep(silenced: Silenced) {
  storage.setItemSync(SILENCED_KEY, JSON.stringify(silenced));
  store.silenced = silenced;

  for (const listener of listeners) listener();
}

// A silence holds on every Phone. Offline, it stays on this phone until the next toggle sends the whole Day again.
async function send(silenced: Silenced) {
  try {
    await apiFetch("/api/silenced-alarms", { method: "PUT", body: silenced });
  } catch {
    // This phone keeps the silence either way.
  }
}

function save(habits: string[]) {
  const silenced = { day: torontoDay(new Date()), habits };

  keep(silenced);
  void send(silenced);
}

/** Takes today's silences from the server, where the other Phone's silences land too. */
export async function syncSilenced() {
  const params = new URLSearchParams({ day: torontoDay(new Date()) });
  const silenced = await apiFetch(`/api/silenced-alarms?${params}`, {}, SilencedAlarms);

  keep(silenced);

  return silenced.habits;
}

/** Silences today's ring for one Habit, or brings it back. */
export function toggleSilenced(habitId: string) {
  const was = silencedToday();

  save(was.includes(habitId) ? was.filter((id) => id !== habitId) : [...was, habitId]);
}

/** Silences today's ring for one Habit; the upcoming-alarm notice's Dismiss can't bring it back. */
export function silenceToday(habitId: string) {
  const was = silencedToday();

  if (!was.includes(habitId)) save([...was, habitId]);
}
