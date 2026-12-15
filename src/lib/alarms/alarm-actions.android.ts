import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  persistQueryClientRestore,
  persistQueryClientSave,
} from "@tanstack/react-query-persist-client";
import { useEffect } from "react";
import notifee, { EventType, type Event, type Notification } from "react-native-notify-kit";
import * as z from "zod/mini";

import {
  afterNextRing,
  ALARM_ACTION_IDS,
  alarmActionCheck,
  torontoDay,
  type AlarmActionId,
} from "@/core";

import { WRITE_DELAY_MS } from "@/lib/data/cache-persister";
import { persistOptions } from "@/lib/data/data-provider";
import { queueHabitCheck, storedCount } from "@/lib/data/habits";
import { createQueryClient, resumeQueuedMutations } from "@/lib/data/query-client";
import {
  decodeRing,
  DISMISS_RING_ACTION,
  POSTPONE_ACTION,
  postponedId,
  postponeRing,
  rewriteRings,
  type DecodedRing,
} from "@/lib/alarms/scheduled-rings";
import { silenceToday } from "@/lib/alarms/silenced-alarms";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../modules/journal-android";

/** A button tap on a Habit notification. */
interface Press {
  actionId: string;
  ring: DecodedRing;
  shown: Notification;
}

function buttonPress({ type, detail: { pressAction, notification } }: Event): Press | null {
  if (pressAction === undefined || notification === undefined || type !== EventType.ACTION_PRESS)
    return null;
  const ring = decodeRing(notification);

  return ring && { actionId: pressAction.id, ring, shown: notification };
}

/** A Done or Skip tap. */
interface Check {
  action: AlarmActionId;
  ring: DecodedRing;
}

const AlarmActionIdSchema = z.enum(ALARM_ACTION_IDS);

// The shown notification goes only once its copy is scheduled, so a failed schedule leaves the reminder up.
async function postpone({ shown, ring }: Press) {
  await postponeRing(shown, ring.habitId);
  await notifee.cancelDisplayedNotification(ring.id);
}

/** Moves a ring past its next time. */
function skipNextRing(ringId: string) {
  const now = new Date();

  return rewriteRings(({ id, trigger }) =>
    id === ringId ? (afterNextRing(trigger, now) ?? "cancel") : "keep",
  );
}

// The silence keeps the next reschedule from bringing today's ring back.
async function dismissRing({ habitId, ringId, id }: DecodedRing & { ringId: string }) {
  silenceToday(habitId);
  await skipNextRing(ringId);
  await notifee.cancelDisplayedNotification(id);
}

// Offline, a check waits in the queue and its promise never settles, so a background task stops waiting after this.
const SAVE_WAIT_MS = 10_000;

// Offline with no Habit list cached, the count's fetch never settles; it gives up well inside the save wait.
const COUNT_WAIT_MS = 4000;

/** `work`'s result, or `fallback` once `ms` pass first. */
async function within<T>(work: Promise<T>, ms: number, fallback: T) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });

  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Counting from 0 when the stored count can't load keeps the tap; a lost tap is worse than a count one too low.
async function countBeforeTap(client: QueryClient, date: string, habit: string) {
  try {
    return await within(storedCount(client, date, habit), COUNT_WAIT_MS, 0);
  } catch {
    return 0;
  }
}

async function runAction(client: QueryClient, { action, ring }: Check) {
  const date = torontoDay(new Date());
  const { habitId: habit } = ring;
  // Only a count Habit's Done reads the count, so Done and Skip work offline with nothing cached.
  const count = action === "add-one" ? await countBeforeTap(client, date, habit) : 0;

  // A refused check shows in "Couldn't save …" like a tap's, so its rejection needs nothing here.
  const saved = Promise.allSettled([
    queueHabitCheck(client, alarmActionCheck(action, { date, habit, count })),
  ]);

  // Only the shown notification goes, once the check is queued: its trigger still rings on the next due day.
  // Cancelling stops a looping alarm.
  await notifee.cancelDisplayedNotification(ring.id);
  await notifee.cancelTriggerNotification(postponedId(habit));

  // From an upcoming-alarm notice, a logged Day needs no ring; a count's one more tap may still fall short.
  if (action !== "add-one" && ring.ringId !== undefined) await skipNextRing(ring.ringId);
  await saved;
}

const settleWithinSaveWait = (work: Promise<void>) => within(work, SAVE_WAIT_MS, undefined);

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** The app's client while it runs, so a tap with the app in the background joins its queue. */
interface RunningApp {
  client: QueryClient | null;
}

const app: RunningApp = { client: null };

// With the app closed, nothing holds a client: this one restores the stored queue, adds the check and stores it again.
async function runWithoutApp(pressed: Check) {
  const client = createQueryClient();

  await persistQueryClientRestore({ queryClient: client, ...persistOptions });
  // Captures share one scope, so an earlier unsent one must go first or the new check never runs.
  void resumeQueuedMutations(client);

  try {
    await settleWithinSaveWait(runAction(client, pressed));
  } finally {
    await persistQueryClientSave({ queryClient: client, ...persistOptions });
    // Android may stop the task once it resolves, so it outlives the persister's delayed write.
    await wait(WRITE_DELAY_MS * 2);
  }
}

// Postpone and Dismiss log nothing, so they need no client.
async function answer(event: Event, check: (pressed: Check) => Promise<void>) {
  const press = buttonPress(event);

  if (press === null) return;
  const { actionId, ring } = press;

  if (actionId === DISMISS_RING_ACTION.pressAction.id) {
    if (ring.ringId !== undefined) await dismissRing({ ...ring, ringId: ring.ringId });

    return;
  }

  if (actionId === POSTPONE_ACTION.pressAction.id) return postpone(press);
  const action = AlarmActionIdSchema.safeParse(actionId).data;

  if (action !== undefined) await check({ action, ring });
}

const onBackgroundEvent = (event: Event) =>
  answer(event, (pressed) =>
    app.client === null
      ? runWithoutApp(pressed)
      : settleWithinSaveWait(runAction(app.client, pressed)),
  );

// Android shows a full-screen ring as a heads-up while the phone is in use, but lets the app on screen open it.
function showRingingAlarm({ type, detail: { notification } }: Event) {
  if (notification === undefined || type !== EventType.DELIVERED) return;

  if (decodeRing(notification)?.isRinging === true) JournalAndroid.showAlarmScreen();
}

/** Call once at app start, outside React: Android runs a button tap with the app closed as a headless task. */
export function registerAlarmActions() {
  notifee.onBackgroundEvent(onBackgroundEvent);
}

/** Mount once inside `DataProvider`, signed in or not: taps on a notification's buttons save through its client's queue. */
export function useAlarmActions() {
  const client = useQueryClient();

  useEffect(() => {
    app.client = client;

    const unsubscribe = notifee.onForegroundEvent((event) => {
      showRingingAlarm(event);
      void answer(event, (pressed) => runAction(client, pressed));
    });

    return () => {
      app.client = null;
      unsubscribe();
    };
  }, [client]);
}
