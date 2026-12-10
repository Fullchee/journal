import "expo-router/entry";

import { registerAlarmActions } from "@/lib/alarms/alarm-actions";
import { defineOrcaBlockerTask } from "@/lib/focus/orca-blocker";
import { definePhoneSyncTask } from "@/lib/phones/phone-sync";
import { defineScreenTimeTask } from "@/lib/screen-time/screen-time";

// Android starts a notification button's headless task, the daily screen time job, the Phone sync job and the Orca
// blocker's token task from this bundle without rendering a route.
registerAlarmActions();

defineScreenTimeTask();

definePhoneSyncTask();

defineOrcaBlockerTask();
