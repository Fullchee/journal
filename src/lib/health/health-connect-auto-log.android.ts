import {
  HEALTH_CONNECT_ORIGINS,
  HealthConnectSession,
  healthConnectReadFrom,
  sourceSessions,
  type HealthConnectSource,
} from "@/core";
import storage from "expo-sqlite/kv-store";
import { useEffect } from "react";
import { AppState } from "react-native";
import {
  getGrantedPermissions,
  requestPermission,
  type Permission,
} from "react-native-health-connect";
import * as z from "zod/mini";

import { useImportDurations, useTodayHabits } from "@/lib/data/habits";
import type {
  CalmAutoLog,
  ImportDurations,
  LinkResult,
} from "@/lib/health/health-connect-auto-log";
import {
  canRead,
  linkStore,
  oneReadAtATime,
  readAll,
  ready,
  type Granted,
} from "@/lib/health/health-connect.android";

// A phone logs each source on one Habit; `readAt` is when the last read finished, null before the first.
const Link = z.object({ habit: z.string(), readAt: z.nullable(z.string()) });

type Link = z.infer<typeof Link>;

// Calm's key predates Hevy; keeping the pattern keeps a phone's existing Calm link.
const sourceLinks = linkStore(Link, (source: HealthConnectSource) => `${source}-auto-log`);

const readPermission = (source: HealthConnectSource): Permission => ({
  accessType: "read",
  recordType: HEALTH_CONNECT_ORIGINS[source].recordType,
});

const canReadSource = (source: HealthConnectSource, granted: Granted) =>
  canRead(HEALTH_CONNECT_ORIGINS[source].recordType, granted);

async function sourceRecords(source: HealthConnectSource, from: string) {
  const origin = HEALTH_CONNECT_ORIGINS[source];

  const records = await readAll(origin.recordType, {
    origin: origin.package,
    timeRange: { operator: "after", startTime: from },
  });

  return records.flatMap((record) => HealthConnectSession.safeParse(record).data ?? []);
}

// The read time is kept only once the import succeeds, so a failed one is retried from the same point.
async function logNewSessions(
  source: HealthConnectSource,
  link: Link,
  importDurations: ImportDurations,
) {
  const now = new Date();
  const records = await sourceRecords(source, healthConnectReadFrom(link.readAt, now));
  const entries = sourceSessions(source, records);
  const added = entries.length === 0 ? 0 : await importDurations({ habit: link.habit, entries });

  await sourceLinks.set(source, { ...link, readAt: now.toISOString() });

  return added;
}

async function link(habit: string, importDurations: ImportDurations): Promise<LinkResult> {
  if (!(await ready())) return { status: "unavailable" };

  if (!canReadSource("calm", await requestPermission([readPermission("calm")])))
    return { status: "denied" };

  const fresh = { habit, readAt: null };

  await sourceLinks.set("calm", fresh);

  return { status: "linked", added: await logNewSessions("calm", fresh, importDurations) };
}

async function linkedHabit() {
  const stored = await sourceLinks.get("calm");

  return stored?.habit ?? null;
}

export const calmAutoLog: CalmAutoLog = {
  linkedHabit,
  link,
  unlink: () => sourceLinks.remove("calm"),
};

// Android shows its permission screen once; after a denial the owner grants Exercise in Health Connect's settings.
const HEVY_ASKED_KEY = "hevy-auto-log:asked";

async function canReadHevy(granted: Granted) {
  if (canReadSource("hevy", granted)) return true;

  if ((await storage.getItem(HEVY_ASKED_KEY)) !== null) return false;
  await storage.setItem(HEVY_ASKED_KEY, "1");

  return canReadSource("hevy", await requestPermission([readPermission("hevy")]));
}

// A new Hevy Habit starts over: its read time belonged to the old one.
async function logHevy(hevyHabit: string, granted: Granted, importDurations: ImportDurations) {
  if (!(await canReadHevy(granted))) return;
  const stored = await sourceLinks.get("hevy");
  const hevyLink = stored?.habit === hevyHabit ? stored : { habit: hevyHabit, readAt: null };

  await logNewSessions("hevy", hevyLink, importDurations);
}

async function readSources(importDurations: ImportDurations, hevyHabit: string | undefined) {
  const calmLink = await sourceLinks.get("calm");

  if ((calmLink === null && hevyHabit === undefined) || !(await ready())) return;
  const granted = await getGrantedPermissions();

  if (calmLink !== null && canReadSource("calm", granted))
    await logNewSessions("calm", calmLink, importDurations);

  if (hevyHabit !== undefined) await logHevy(hevyHabit, granted, importDurations);
}

const readOnce = oneReadAtATime(readSources);

/**
 * Mount once inside the signed-in app: when the app opens or returns to the front, logs new Calm sessions on the
 * linked Habit and new Hevy workouts on the Worker's `HEVY_HABIT`.
 */
export function useHealthConnectAutoLog() {
  const { mutateAsync } = useImportDurations();
  const habits = useTodayHabits();
  const hevyHabit = habits.data?.hevyHabit;
  // A read started before the Habits load would hold off the one that knows Hevy's Habit.
  const loaded = !habits.isPending;

  useEffect(() => {
    if (!loaded) return;
    void readOnce(mutateAsync, hevyHabit);

    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void readOnce(mutateAsync, hevyHabit);
    });

    return () => listener.remove();
  }, [mutateAsync, hevyHabit, loaded]);
}
