import { useQueryClient } from "@tanstack/react-query";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { useEffect } from "react";
import { AppState } from "react-native";

import { quietedRing, type PhoneSetting, PhonesBody } from "@/core";

import { rewriteRings } from "@/lib/alarms/scheduled-rings";
import { syncSilenced } from "@/lib/alarms/silenced-alarms";
import { apiFetch } from "@/lib/api/api-fetch";
import { phonesQuery, registerPhone } from "@/lib/data/phones";
import { thisPhone } from "@/lib/phones/android-phone";

const TASK = "phone-sync";

// Android's floor for a background job; WorkManager picks the exact time.
const TASK_INTERVAL_MINUTES = 15;

/**
 * Applies the other Phone's changes to the rings Android already holds, with the app closed: a Habit turned off here
 * stops ringing, and one silenced today skips today's ring. A new time waits for the app to open and reschedule.
 */
function quietRings(settings: PhoneSetting[], silenced: string[], now: Date) {
  const { device } = thisPhone();

  const off = new Set(
    settings.flatMap((setting) =>
      setting.device === device && setting.time === null ? [setting.habitId] : [],
    ),
  );

  return rewriteRings(({ habitId, trigger }) =>
    quietedRing(trigger, { off: off.has(habitId), silenced: silenced.includes(habitId) }, now),
  );
}

/** Marks this Phone seen, then brings in the Phone settings and today's silences from every Phone. */
async function syncPhone() {
  await registerPhone(thisPhone());

  const [phones, silenced] = await Promise.all([
    apiFetch("/api/phones", {}, PhonesBody),
    syncSilenced(),
  ]);

  return { phones, silenced };
}

/** Call at module scope from the entry file, so the job finds its task when Android starts it without the UI. */
export function definePhoneSyncTask() {
  TaskManager.defineTask(TASK, async () => {
    try {
      const { phones, silenced } = await syncPhone();

      await quietRings(phones.settings, silenced, new Date());

      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/**
 * Mount once inside the signed-in app: syncs on open and on each return to the front, and schedules the job. The
 * Phone settings land in the cache, so the alarm schedule reruns with them.
 */
export function usePhoneSync() {
  const client = useQueryClient();

  useEffect(() => {
    const sync = async () => {
      try {
        const { phones } = await syncPhone();

        client.setQueryData(phonesQuery.queryKey, phones);
      } catch {
        // Offline or signed out: the cached Phone settings stand until the next sync.
      }
    };

    void sync();
    void BackgroundTask.registerTaskAsync(TASK, { minimumInterval: TASK_INTERVAL_MINUTES });

    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync();
    });

    return () => listener.remove();
  }, [client]);
}
