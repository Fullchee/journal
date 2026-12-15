import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import notifee, { AndroidImportance, AndroidVisibility } from "react-native-notify-kit";

import {
  CHANNEL,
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
import { notificationPlanner } from "@/lib/notifications/planned-notifications.android";
import { thisPhone } from "@/lib/phones/android-phone";
import { useHabitRecords } from "@/lib/data/streaks";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../modules/journal-android";

/** Shows the notices whose ring is inside the lead now and clears the rest; the planner schedules the later ones. */
async function showUpcoming(upcoming: UpcomingRing[]) {
  const { dueNow } = upcomingNotices(upcoming);
  const keep = new Set(dueNow.map(({ id }) => id));
  const shown = await notifee.getDisplayedNotifications();

  await Promise.all(
    shown.flatMap(({ id }) =>
      id !== undefined && isUpcomingId(id) && !keep.has(id)
        ? [notifee.cancelDisplayedNotification(id)]
        : [],
    ),
  );
  await Promise.all(dueNow.map((notice) => notifee.displayNotification(notice)));
}

// Habits and Connections are the source of truth: Android drops exact alarms when the user revokes that setting.
// So each reschedule replaces every trigger no other planner owns, except the Postpones still due.
// One reschedule at a time, so a Connections load landing mid-way can't interleave with a Habits one.
const reschedule = notificationPlanner<AlarmSchedule>({
  unclaimedExcept: ({ postponesKept }) => postponesKept.map((habitId) => postponedId(habitId)),
  // The alarm channel is native: notify-kit plays channel sounds at notification volume, not alarm volume.
  // The upcoming-alarm notice is low importance: the ring after it is the loud part.
  channels: [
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
  ],
  triggers: ({ notifications, upcoming }) => {
    const channels = {
      sound: JournalAndroid.createAlarmChannel(),
      song: JournalAndroid.createAlarmSongChannel(),
    };

    return [
      ...notifications.map((planned) => toNotifyKit(planned, channels)),
      ...upcomingNotices(upcoming).scheduled,
    ];
  },
  afterReplan: async ({ upcoming, widgetAlarms }) => {
    await showUpcoming(upcoming);
    JournalAndroid.setAlarms(JSON.stringify(widgetAlarms));
  },
});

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
