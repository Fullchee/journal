import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import notifee, { AndroidImportance, AndroidVisibility } from "react-native-notify-kit";

import {
  CHANNEL,
  CHECK_IN_PROMPT_IDS,
  habitsOnPhone,
  reschedulePlan,
  type AlarmSchedule,
  type UpcomingRing,
} from "@/core";

import { syncAlarmSong, useAlarmSong } from "@/lib/alarms/alarm-song";
import { useAlarmSound } from "@/lib/alarms/alarm-sound";
import {
  isUpcomingId,
  postponedId,
  toNotifyKit,
  UPCOMING_CHANNEL,
  upcomingNotices,
} from "@/lib/alarms/scheduled-rings";
import { useSilencedAlarms } from "@/lib/alarms/silenced-alarms";
import { connectionsQuery } from "@/lib/data/connections";
import { useTodayHabits } from "@/lib/data/habits";
import { usePhones } from "@/lib/data/phones";
import { askNotificationPermissionOnce } from "@/lib/notifications/ask-permission";
import { thisPhone } from "@/lib/phones/android-phone";
import { useHabitRecords } from "@/lib/data/streaks";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../modules/journal-android";

// Android keeps a channel's sound and importance once created, so changing either needs a new channel id.
// The alarm channel is native: notify-kit plays channel sounds at notification volume, not alarm volume.
// The upcoming-alarm notice is low importance: the ring after it is the loud part.
const createChannels = () =>
  notifee.createChannels([
    {
      id: CHANNEL.persistent,
      name: "Persistent",
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
    },
    {
      id: UPCOMING_CHANNEL,
      name: "Upcoming alarms",
      importance: AndroidImportance.LOW,
      visibility: AndroidVisibility.PUBLIC,
    },
  ]);

/** Shows the notices whose ring is inside the lead now, schedules the later ones, and clears the rest. */
async function applyUpcoming(upcoming: UpcomingRing[]) {
  const { dueNow, scheduled } = upcomingNotices(upcoming);
  const keep = new Set(dueNow.map(({ id }) => id));
  const shown = await notifee.getDisplayedNotifications();

  await Promise.all(
    shown.flatMap(({ id }) =>
      id !== undefined && isUpcomingId(id) && !keep.has(id)
        ? [notifee.cancelDisplayedNotification(id)]
        : [],
    ),
  );
  await Promise.all([
    ...dueNow.map((notice) => notifee.displayNotification(notice)),
    ...scheduled.map((notice) => notifee.createTriggerNotification(...notice)),
  ]);
}

async function applySchedule({
  notifications,
  upcoming,
  widgetAlarms,
  postponesKept,
}: AlarmSchedule) {
  // The ask comes with the first Alarm or reminder the owner sets, when the reason is plain, not at first launch.
  // Inside the queue, so a Connections load landing mid-ask waits for the answer instead of asking again.
  if (notifications.length > 0) await askNotificationPermissionOnce();
  await createChannels();

  const channels = {
    sound: JournalAndroid.createAlarmChannel(),
    song: JournalAndroid.createAlarmSongChannel(),
  };

  // Habits and Connections are the source of truth: Android drops exact alarms when the user revokes that setting.
  // The Check-in prompt plans its own triggers from the Check-ins, so they stay.
  const keep = new Set(postponesKept.map((habitId) => postponedId(habitId)));
  const triggerIds = await notifee.getTriggerNotificationIds();
  await notifee.cancelTriggerNotifications(
    triggerIds.filter((id) => !CHECK_IN_PROMPT_IDS.includes(Number(id)) && !keep.has(id)),
  );
  await Promise.all(
    notifications.map((planned) =>
      notifee.createTriggerNotification(...toNotifyKit(planned, channels)),
    ),
  );
  await applyUpcoming(upcoming);
  JournalAndroid.setAlarms(JSON.stringify(widgetAlarms));
}

// One reschedule at a time, so a Connections load landing mid-way can't interleave with a Habits one.
const queue = { latest: Promise.resolve() };

async function applyAfter(previous: Promise<void>, schedule: AlarmSchedule) {
  await Promise.allSettled([previous]);
  await applySchedule(schedule);
}

function reschedule(schedule: AlarmSchedule) {
  queue.latest = applyAfter(queue.latest, schedule);

  return queue.latest;
}

/**
 * Mount once inside the signed-in app. Reschedules on launch (from the persisted cache) and whenever
 * a save or a sync refetches the Habits, their history, Connections or Phone settings with different data, Rest mode starts
 * or ends, or the owner picks a new alarm sound or the song downloads. Each Alarm rings as this Phone's Phone settings say.
 */
export function useAlarmSchedule() {
  const { data: habits } = useTodayHabits();
  const { data: connections } = useQuery(connectionsQuery);
  const { records, whole } = useHabitRecords();
  const sound = useAlarmSound();
  const song = useAlarmSong();
  const silenced = useSilencedAlarms();
  const { data: phones } = usePhones();

  useEffect(() => {
    // Offline or signed out, the saved song keeps ringing and the next launch tries again.
    syncAlarmSong().catch(() => null);
  }, []);

  useEffect(() => {
    // Before the Phone settings first load, every Alarm rings here, as on a new Phone.
    const onPhone =
      habits && habitsOnPhone(habits.habits, phones?.settings ?? [], thisPhone().device);

    const schedule = reschedulePlan(onPhone, connections?.connections, new Date(), {
      records,
      whole,
      silenced,
    });

    if (schedule) void reschedule(schedule);
    // A new sound or song means a new alarm channel, and every alarm must move onto it.
  }, [habits, connections, records, whole, sound, song, silenced, phones]);
}
