import notifee from "react-native-notify-kit";

import { useReviewReminders } from "@/lib/review-reminders/use-review-reminders";

test("off Android, no review reminder is scheduled or listened for", () => {
  useReviewReminders();

  expect(notifee.createTriggerNotification).not.toHaveBeenCalled();
  expect(notifee.onForegroundEvent).not.toHaveBeenCalled();
});
