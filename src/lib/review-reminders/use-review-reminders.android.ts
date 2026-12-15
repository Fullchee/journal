import { useQuery } from "@tanstack/react-query";
import type { Href } from "expo-router";
import { useEffect, useState } from "react";
import { AndroidImportance, type EventDetail, type Notification } from "react-native-notify-kit";
import * as z from "zod/mini";

import {
  REVIEW_KINDS,
  REVIEW_REMINDER_IDS,
  reviewPeriodsOf,
  reviewReminderPlan,
  torontoDay,
  type ReviewKind,
  type ReviewReminder,
} from "@/core";

import { reviewStatusQuery } from "@/lib/data/review-status";
import { useHabitRecords } from "@/lib/data/streaks";
import { exactAt, notificationPlanner } from "@/lib/notifications/planned-notifications.android";
import { NOTIFICATION_SMALL_ICON } from "@/lib/notifications/small-icon";
import {
  useNotificationTaps,
  type NotificationTap,
} from "@/lib/notifications/use-notification-taps";

const CHANNEL_ID = "review-reminder";

const toNotifyKit = ({ id, title, body, review, period }: ReviewReminder): Notification => ({
  id: String(id),
  title,
  body,
  data: { review, period },
  android: {
    channelId: CHANNEL_ID,
    autoCancel: true,
    smallIcon: NOTIFICATION_SMALL_ICON,
    pressAction: { id: "default", launchActivity: "default" },
  },
});

// The owner turns the reminders off in Android's settings for this channel; the app has no setting of its own.
// One re-plan at a time, so a review saved mid-way can't leave a stale reminder.
const replan = notificationPlanner<ReviewReminder[]>({
  ids: REVIEW_REMINDER_IDS,
  channels: [{ id: CHANNEL_ID, name: "Review reminders", importance: AndroidImportance.DEFAULT }],
  triggers: (reminders) =>
    reminders.map((reminder) => [toNotifyKit(reminder), exactAt(reminder.at)]),
});

const HREFS: Record<ReviewKind, (period: string) => Href> = {
  year: (period) => ({ pathname: "/close-period", params: { kind: "year", period } }),
  quarter: (period) => ({ pathname: "/close-period", params: { kind: "quarter", period } }),
  week: (week) => ({ pathname: "/weekly-review", params: { week } }),
  day: () => "/evening-review",
};

const ReminderData = z.object({ review: z.enum(REVIEW_KINDS), period: z.string() });

const ReminderPress = z.object({ notification: z.object({ id: z.string(), data: ReminderData }) });

function pressedTap(detail: EventDetail): NotificationTap | null {
  const press = ReminderPress.safeParse(detail).data;

  if (press === undefined) return null;
  const { id, data } = press.notification;

  return { href: HREFS[data.review](data.period), key: `${id}|${data.period}` };
}

/**
 * Mount once inside the signed-in app. Plans one 9 PM review reminder per evening for the next week, skipping reviews
 * already done, and opens the review on a tap.
 */
export function useReviewReminders() {
  const [today] = useState(() => torontoDay(new Date()));
  const { data } = useQuery(reviewStatusQuery(reviewPeriodsOf(today)));
  const { restPeriods } = useHabitRecords().records;

  useEffect(() => {
    if (data === undefined) return;

    const reminders = reviewReminderPlan({ done: data.done, restPeriods, now: new Date() });

    void replan(reminders);
  }, [data, restPeriods]);

  useNotificationTaps(pressedTap);
}
