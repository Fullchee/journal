import { useEffect } from "react";
import {
  AndroidImportance,
  AndroidVisibility,
  type EventDetail,
  type Notification,
} from "react-native-notify-kit";
import * as z from "zod/mini";

import {
  CHECK_IN_PROMPT_IDS,
  checkInPromptPlan,
  latestZone,
  ZONES,
  type CheckInPrompt,
} from "@/core";

import { useCheckIns } from "@/lib/data/check-ins";
import { useHabitRecords } from "@/lib/data/streaks";
import { exactAt, notificationPlanner } from "@/lib/notifications/planned-notifications.android";
import { NOTIFICATION_SMALL_ICON } from "@/lib/notifications/small-icon";
import {
  useNotificationTaps,
  type NotificationTap,
} from "@/lib/notifications/use-notification-taps";

const CHANNEL_ID = "check-in-prompt";

// `launchActivity` opens the app, where the press handler below routes to Today.
const toNotifyKit = ({ id, day, title, body, zones }: CheckInPrompt): Notification => ({
  id: String(id),
  title,
  body,
  data: { checkInPrompt: day },
  android: {
    channelId: CHANNEL_ID,
    autoCancel: true,
    smallIcon: NOTIFICATION_SMALL_ICON,
    pressAction: { id: "default", launchActivity: "default" },
    actions: zones.map((zone) => ({
      title: zone,
      pressAction: { id: zone, launchActivity: "default" },
    })),
  },
});

// The owner turns the prompt off in Android's settings for this channel; the app has no setting of its own.
// One re-plan at a time, so a Check-in saved mid-way can't leave a stale prompt for today.
const replan = notificationPlanner<CheckInPrompt[]>({
  ids: CHECK_IN_PROMPT_IDS,
  channels: [
    {
      id: CHANNEL_ID,
      name: "Check-in prompt",
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
    },
  ],
  triggers: (prompts) => prompts.map((prompt) => [toNotifyKit(prompt), exactAt(prompt.at)]),
});

/** The `data` this hook puts on its notifications; other notifications lack it. */
const PromptData = z.object({ checkInPrompt: z.string() });

// A zone button opens Today's Check-in in that zone; the body opens Today.
function pressedTap(detail: EventDetail): NotificationTap | null {
  const PromptPress = z.object({
    pressAction: z.object({ id: z.string() }),
    notification: z.object({ data: PromptData }),
  });

  const press = PromptPress.safeParse(detail).data;

  if (press === undefined) return null;
  const key = `${press.notification.data.checkInPrompt}|${press.pressAction.id}`;
  const zone = ZONES.find((z) => z === press.pressAction.id);

  return { href: zone === undefined ? "/" : { pathname: "/", params: { zone } }, key };
}

/**
 * Mount once inside the signed-in app. Plans the midday Check-in prompt on launch and whenever the Check-ins or Rest
 * periods change, and routes a tap on it to Today's `?zone` Check-in, as the Check-in widget does.
 */
export function useCheckInPrompt() {
  const { data } = useCheckIns();
  const { restPeriods } = useHabitRecords().records;

  useEffect(() => {
    if (data === undefined) return;

    const prompts = checkInPromptPlan({
      checkedInAt: data.checkIns.map((c) => c.checkedInAt),
      restPeriods,
      lastZone: latestZone(data.checkIns),
      now: new Date(),
    });

    void replan(prompts);
  }, [data, restPeriods]);

  useNotificationTaps(pressedTap);
}
