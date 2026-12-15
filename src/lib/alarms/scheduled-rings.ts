import notifee, {
  AlarmType,
  AndroidCategory,
  RepeatFrequency,
  TriggerType,
  type Notification,
  type Trigger,
  type TimestampTrigger,
} from "react-native-notify-kit";
import * as z from "zod/mini";

import {
  CHANNEL,
  type AlarmAction,
  type AlarmTrigger,
  type PlannedNotification,
  type UpcomingRing,
  UPCOMING_LEAD_MS,
} from "@/core";

import { NOTIFICATION_SMALL_ICON } from "@/lib/notifications/small-icon";

const REPEAT = { day: RepeatFrequency.DAILY, week: RepeatFrequency.WEEKLY } as const;

const REPEAT_OF = new Map<RepeatFrequency | undefined, AlarmTrigger["repeat"]>([
  [RepeatFrequency.DAILY, "day"],
  [RepeatFrequency.WEEKLY, "week"],
]);

// The alarm-clock type wakes a sleeping phone, and a repeat re-arms with the same type.
const ringTrigger = (
  { timestamp, repeat }: AlarmTrigger,
  type = AlarmType.SET_ALARM_CLOCK,
): TimestampTrigger => ({
  type: TriggerType.TIMESTAMP,
  timestamp,
  ...(repeat !== null && { repeatFrequency: REPEAT[repeat] }),
  alarmManager: { type },
});

// Every ring the app schedules is a timestamp trigger.
function alarmTrigger(trigger: Trigger): AlarmTrigger | null {
  if (trigger.type !== TriggerType.TIMESTAMP) return null;
  const { timestamp, repeatFrequency } = trigger;

  return { timestamp, repeat: REPEAT_OF.get(repeatFrequency) ?? null };
}

/** The button every Habit notification carries beside Done and Skip; it logs nothing. */
export const POSTPONE_ACTION = { title: "Postpone", pressAction: { id: "postpone" } } as const;

const POSTPONE_MS = 10 * 60_000;

/** One postponed reminder per Habit: postponing again replaces it. */
export const postponedId = (habitId: string) => `postponed-${habitId}`;

/** The upcoming-alarm notice's own button, beside the ring's Done and Skip: silences today's ring without a log. */
export const DISMISS_RING_ACTION = {
  title: "Dismiss",
  pressAction: { id: "dismiss-ring" },
} as const;

export const UPCOMING_CHANNEL = "upcoming";

const UPCOMING_PREFIX = "upcoming-";

// One notice per ring, so a reschedule replaces it in place.
const upcomingId = (ringId: number) => `${UPCOMING_PREFIX}${ringId}`;

export const isUpcomingId = (id: string) => id.startsWith(UPCOMING_PREFIX);

// Declared by the journal-android module's config plugin.
const ALARM_ACTIVITY = "expo.modules.journalandroid.AlarmActivity";

// The payload every Habit notification carries: `habit` always, `habitId` only on an `alarm` kind ring, and `ring`,
// the id of the ring it comes before, only on an upcoming-alarm notice. Rings already on a phone keep these keys.
const RingData = z.object({
  habit: z.string(),
  habitId: z.optional(z.string()),
  ring: z.optional(z.string()),
});

// An `alarm` kind Habit loops its sound and opens AlarmActivity over the lock screen until Dismiss or Open.
// AlarmActivity has no Done or Skip, so those buttons stop the ring only from the notification of an unlocked phone.
// An unlocked phone shows the ring as a heads-up; a tap opens AlarmActivity, as Android's Clock does, so the tap
// must leave the notification, and its sound, in place.
const ringing = (habitId: string): Partial<Notification> => ({
  data: { habitId },
  android: {
    loopSound: true,
    category: AndroidCategory.ALARM,
    autoCancel: false,
    pressAction: { id: "alarm", launchActivity: ALARM_ACTIVITY },
    fullScreenAction: { id: "alarm", launchActivity: ALARM_ACTIVITY },
  },
});

// No launchActivity: a button runs in the background (`alarm-actions`) without opening the app.
const actionButtons = (actions: AlarmAction[]) =>
  actions.map(({ id, title }) => ({ title, pressAction: { id } }));

const buttons = (habitId: string, actions: AlarmAction[]): Partial<Notification> => ({
  data: { habit: habitId },
  android: { actions: [...actionButtons(actions), POSTPONE_ACTION] },
});

export interface AlarmChannels {
  sound: string;
  /** `null` until the song downloads; a Habit set to the song rings the phone's sound meanwhile. */
  song: string | null;
}

const ringChannel = ({ song }: PlannedNotification["notification"], channels: AlarmChannels) =>
  (song && channels.song) ?? channels.sound;

/** A planned ring or reminder as notify-kit schedules it. */
export function toNotifyKit(
  { notification, trigger }: PlannedNotification,
  channels: AlarmChannels,
) {
  const { id, habitId, actions = [], title, body, ongoing, autoCancel } = notification;

  const channelId =
    notification.channelId === CHANNEL.alarm
      ? ringChannel(notification, channels)
      : notification.channelId;

  const alarm =
    habitId !== undefined && notification.channelId === CHANNEL.alarm ? ringing(habitId) : {};

  const habit = habitId === undefined ? {} : buttons(habitId, actions);

  const shown: Notification = {
    id: String(id),
    title,
    body,
    data: { ...habit.data, ...alarm.data },
    android: {
      channelId,
      ...(ongoing !== undefined && { ongoing }),
      autoCancel,
      smallIcon: NOTIFICATION_SMALL_ICON,
      pressAction: { id: "default" },
      ...habit.android,
      ...alarm.android,
    },
  };

  return [shown, ringTrigger(trigger)] as const;
}

// `ring` lets a button skip the ring itself; the notice leaves on its own once the ring is due.
const upcomingNotice = (
  { ringId, habitId, title, body, actions }: UpcomingRing,
  timeoutAfter: number,
): Notification => ({
  id: upcomingId(ringId),
  title,
  body,
  data: { habit: habitId, ring: String(ringId) },
  android: {
    channelId: UPCOMING_CHANNEL,
    smallIcon: NOTIFICATION_SMALL_ICON,
    timeoutAfter,
    onlyAlertOnce: true,
    pressAction: { id: "default" },
    actions: [...actionButtons(actions), DISMISS_RING_ACTION],
  },
});

/** The notices to show now, whose ring is inside the lead, and the later ones to schedule. */
export function upcomingNotices(upcoming: UpcomingRing[]) {
  const dueNow = upcoming.flatMap((ring) =>
    ring.showNowForMs === null ? [] : [upcomingNotice(ring, ring.showNowForMs)],
  );

  // A notice needs no alarm-clock icon in the status bar, only an exact time.
  const scheduled = upcoming.flatMap(({ trigger, ...ring }) =>
    trigger === null
      ? []
      : [
          [
            upcomingNotice({ trigger, ...ring }, UPCOMING_LEAD_MS),
            ringTrigger(trigger, AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE),
          ] as const,
        ],
  );

  return { dueNow, scheduled };
}

/** What a Habit notification says about itself. */
export interface DecodedRing {
  /** The notification's own id. */
  id: string;
  habitId: string;
  /** On an upcoming-alarm notice, the id of the ring it comes before. */
  ringId?: string;
  /** An `alarm` kind ring: it loops and opens the alarm screen. */
  isRinging: boolean;
}

/** The Habit notification `notification` is, or null for any other notification. */
export function decodeRing({ id, data }: Notification): DecodedRing | null {
  const decoded = RingData.safeParse(data).data;

  if (id === undefined || decoded === undefined) return null;

  return {
    id,
    habitId: decoded.habit,
    ...(decoded.ring !== undefined && { ringId: decoded.ring }),
    isRinging: decoded.habitId !== undefined,
  };
}

/** Shows `shown` again in 10 minutes, as its Habit's one postponed reminder. */
export const postponeRing = (shown: Notification, habitId: string) =>
  notifee.createTriggerNotification(
    { ...shown, id: postponedId(habitId) },
    ringTrigger({ timestamp: Date.now() + POSTPONE_MS, repeat: null }),
  );

export interface ScheduledRing extends DecodedRing {
  trigger: AlarmTrigger;
}

/** What a rewrite does to one ring: leave it, cancel it, or move it onto a new trigger. */
export type RingRewrite = "keep" | "cancel" | AlarmTrigger;

/**
 * Applies `decide` to every Habit notification Android holds. Android keeps them with the app closed, so a rewrite
 * works without a reschedule; a moved ring keeps its notification and rings on an alarm-clock trigger.
 */
export async function rewriteRings(decide: (ring: ScheduledRing) => RingRewrite) {
  const held = await notifee.getTriggerNotifications();

  await Promise.all(
    held.flatMap(({ notification, trigger }) => {
      const ring = decodeRing(notification);
      const alarm = alarmTrigger(trigger);

      if (ring === null || alarm === null) return [];
      const rewrite = decide({ ...ring, trigger: alarm });

      if (rewrite === "keep") return [];

      return [
        rewrite === "cancel"
          ? notifee.cancelTriggerNotification(ring.id)
          : notifee.createTriggerNotification(notification, ringTrigger(rewrite)),
      ];
    }),
  );
}
