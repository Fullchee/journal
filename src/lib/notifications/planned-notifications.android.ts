import notifee, {
  AlarmType,
  TriggerType,
  type AndroidChannel,
  type Notification,
  type TimestampTrigger,
  type Trigger,
} from "react-native-notify-kit";

import { askNotificationPermissionOnce } from "@/lib/notifications/ask-permission";

export type PlannedTrigger = readonly [Notification, Trigger];

/** Which trigger ids a planner replaces on each replan; the rest belong to other planners. */
type Ownership<P> =
  | { ids: readonly number[] }
  /** Every id no `ids` planner claims, minus the ones `plan` keeps. The Alarm schedule owns these. */
  | { unclaimedExcept: (plan: P) => readonly string[] };

export type NotificationPlanner<P> = Ownership<P> & {
  /** Created before each replan. Android keeps a channel's first settings, so a change needs a new id. */
  channels: AndroidChannel[];
  /** Runs inside the queue once the channels exist, so it may create native channels too. */
  triggers: (plan: P) => readonly PlannedTrigger[];
  /** Runs inside the queue after the triggers are set. */
  afterReplan?: (plan: P) => void | Promise<void>;
};

const claimed = new Set<string>();

/** An exact time that fires in Doze too, for a notification that needs no alarm-clock icon. */
export const exactAt = (iso: string): TimestampTrigger => ({
  type: TriggerType.TIMESTAMP,
  timestamp: Date.parse(iso),
  alarmManager: { type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE },
});

async function ownedTriggerIds<P>(planner: NotificationPlanner<P>, plan: P) {
  if ("ids" in planner) return planner.ids.map(String);
  const kept = new Set(planner.unclaimedExcept(plan));
  const held = await notifee.getTriggerNotificationIds();

  return held.filter((id) => !claimed.has(id) && !kept.has(id));
}

/**
 * Registers a planner at module load and returns its `replan`. Each replan waits for the one before it, so a refetch
 * landing mid-way can't interleave, then replaces only the triggers the planner owns.
 */
export function notificationPlanner<P>(planner: NotificationPlanner<P>) {
  if ("ids" in planner) for (const id of planner.ids) claimed.add(String(id));
  const queue = { latest: Promise.resolve() };

  async function apply(plan: P) {
    await notifee.createChannels(planner.channels);
    const triggers = planner.triggers(plan);

    // The ask comes with the first notification the owner sets, when the reason is plain, not at first launch.
    // Inside the queue, so a refetch landing mid-ask waits for the answer instead of asking again.
    if (triggers.length > 0) await askNotificationPermissionOnce();
    await notifee.cancelTriggerNotifications(await ownedTriggerIds(planner, plan));
    await Promise.all(triggers.map((trigger) => notifee.createTriggerNotification(...trigger)));
    await planner.afterReplan?.(plan);
  }

  async function applyAfter(previous: Promise<void>, plan: P) {
    await Promise.allSettled([previous]);
    await apply(plan);
  }

  return function replan(plan: P) {
    queue.latest = applyAfter(queue.latest, plan);

    return queue.latest;
  };
}
