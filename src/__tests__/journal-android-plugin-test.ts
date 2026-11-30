import type { AndroidManifest } from "expo/config-plugins";

// eslint-disable-next-line no-restricted-imports -- modules/ sits outside src, so no @/ alias reaches it
import {
  ALARM_ACTIVITY,
  addAlarmActivity,
  addHabitsWidgetConfig,
  addOrcaBlocker,
  BLOCKER_TOKEN_TASK,
  BREAK_ACTIVITY,
  ORCA_BLOCKER_SERVICE,
  addTimedHabitTile,
  addUsageStatsPermission,
  addWidgets,
  HABITS_WIDGET_CONFIG,
  TIMED_HABIT_TILE,
} from "../../modules/journal-android/app.plugin";

const emptyManifest = (): AndroidManifest => ({
  manifest: {
    $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
    queries: [],
    application: [{ $: { "android:name": ".MainApplication" }, activity: [] }],
  },
});

const alarmActivities = (manifest: AndroidManifest) =>
  manifest.manifest.application?.[0]?.activity?.filter(
    (activity) => activity.$["android:name"] === ALARM_ACTIVITY,
  );

describe("addAlarmActivity", () => {
  it("declares the ring screen to show over the lock screen", () => {
    const [activity] = alarmActivities(addAlarmActivity(emptyManifest())) ?? [];

    expect(activity?.$).toMatchObject({
      "android:showWhenLocked": "true",
      "android:turnScreenOn": "true",
      "android:exported": "false",
    });
  });

  it("asks for exact alarms, full-screen intents, notifications and boot", () => {
    const permissions = addAlarmActivity(emptyManifest()).manifest["uses-permission"]?.map(
      (permission) => permission.$["android:name"],
    );

    expect(permissions).toEqual([
      "android.permission.USE_EXACT_ALARM",
      "android.permission.USE_FULL_SCREEN_INTENT",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.RECEIVE_BOOT_COMPLETED",
    ]);
  });

  it("declares the activity once when prebuild runs again", () => {
    const manifest = addAlarmActivity(addAlarmActivity(emptyManifest()));

    expect(alarmActivities(manifest)).toHaveLength(1);
  });
});

const configActivities = (manifest: AndroidManifest) =>
  manifest.manifest.application?.[0]?.activity?.filter(
    (activity) => activity.$["android:name"] === HABITS_WIDGET_CONFIG,
  );

describe("addHabitsWidgetConfig", () => {
  it("lets the launcher open the Habits widget's filter when the widget is placed", () => {
    const [activity] = configActivities(addHabitsWidgetConfig(emptyManifest())) ?? [];

    expect(activity).toMatchObject({
      $: { "android:exported": "true", "android:theme": "@style/HabitsWidgetConfig" },
      "intent-filter": [
        {
          action: [{ $: { "android:name": "android.appwidget.action.APPWIDGET_CONFIGURE" } }],
        },
      ],
    });
  });

  it("declares the filter screen once when prebuild runs again", () => {
    const manifest = addHabitsWidgetConfig(addHabitsWidgetConfig(emptyManifest()));

    expect(configActivities(manifest)).toHaveLength(1);
  });
});

const receivers = (manifest: AndroidManifest) => manifest.manifest.application?.[0]?.receiver ?? [];

const widget = (name: string, label: string, info: string) => ({
  $: { "android:name": `expo.modules.journalandroid.${name}`, "android:label": label },
  "meta-data": [{ $: { "android:name": "android.appwidget.provider", "android:resource": info } }],
});

describe("addWidgets", () => {
  it("declares the four widgets, each with its picker name and provider info", () => {
    const manifest = addWidgets(emptyManifest());

    expect(receivers(manifest)).toMatchObject([
      widget("CheckInWidget", "Check-in", "@xml/check_in_widget_info"),
      widget("AlarmsWidget", "Next alarms", "@xml/alarms_widget_info"),
      widget("LogWidget", "Log", "@xml/log_widget_info"),
      widget("HabitsWidget", "Habits today", "@xml/habits_widget_info"),
    ]);
  });

  it("redraws the Habits widget when the app pushes new Habits", () => {
    const habits = receivers(addWidgets(emptyManifest())).find(
      (receiver) => receiver.$["android:name"] === "expo.modules.journalandroid.HabitsWidget",
    );

    expect(
      habits?.["intent-filter"]?.[0]?.action?.map((action) => action.$["android:name"]),
    ).toEqual([
      "android.appwidget.action.APPWIDGET_UPDATE",
      "expo.modules.journalandroid.HABITS_CHANGED",
    ]);
  });

  it("redraws the alarms widget when the app saves new alarms", () => {
    const alarms = receivers(addWidgets(emptyManifest())).find(
      (receiver) => receiver.$["android:name"] === "expo.modules.journalandroid.AlarmsWidget",
    );

    expect(
      alarms?.["intent-filter"]?.[0]?.action?.map((action) => action.$["android:name"]),
    ).toEqual([
      "android.appwidget.action.APPWIDGET_UPDATE",
      "expo.modules.journalandroid.ALARMS_CHANGED",
    ]);
  });

  it("declares each widget once when prebuild runs again", () => {
    const rebuilt = addWidgets(addWidgets(emptyManifest()));

    expect(receivers(rebuilt)).toHaveLength(4);
  });
});

const tiles = (manifest: AndroidManifest) =>
  manifest.manifest.application?.[0]?.service?.filter(
    (service) => service.$["android:name"] === TIMED_HABIT_TILE,
  );

describe("addTimedHabitTile", () => {
  it("lets only the system bind the Quick Settings tile", () => {
    const [tile] = tiles(addTimedHabitTile(emptyManifest())) ?? [];

    expect(tile).toMatchObject({
      $: {
        "android:exported": "true",
        "android:permission": "android.permission.BIND_QUICK_SETTINGS_TILE",
      },
      "intent-filter": [
        { action: [{ $: { "android:name": "android.service.quicksettings.action.QS_TILE" } }] },
      ],
    });
  });

  it("declares the tile once when prebuild runs again", () => {
    const rebuilt = addTimedHabitTile(addTimedHabitTile(emptyManifest()));

    expect(tiles(rebuilt)).toHaveLength(1);
  });
});

describe("addUsageStatsPermission", () => {
  it("declares usage stats once, telling lint it is meant", () => {
    const manifest = addUsageStatsPermission(addUsageStatsPermission(emptyManifest()));

    expect(manifest.manifest.$["xmlns:tools"]).toBe("http://schemas.android.com/tools");
    expect(manifest.manifest["uses-permission"]).toEqual([
      {
        $: {
          "android:name": "android.permission.PACKAGE_USAGE_STATS",
          "tools:ignore": "ProtectedPermissions",
        },
      },
    ]);
  });
});

const named = <T extends { $: { "android:name": string } }>(items: T[] | undefined, name: string) =>
  items?.filter((item) => item.$["android:name"] === name) ?? [];

describe("addOrcaBlocker", () => {
  it("lets only the system bind the accessibility service", () => {
    const application = addOrcaBlocker(emptyManifest()).manifest.application?.[0];
    const [blocker] = named(application?.service, ORCA_BLOCKER_SERVICE);

    expect(blocker).toMatchObject({
      $: { "android:permission": "android.permission.BIND_ACCESSIBILITY_SERVICE" },
      "intent-filter": [
        {
          action: [{ $: { "android:name": "android.accessibilityservice.AccessibilityService" } }],
        },
      ],
      "meta-data": [
        {
          $: {
            "android:name": "android.accessibilityservice",
            "android:resource": "@xml/orca_blocker_service",
          },
        },
      ],
    });
  });

  it("keeps the token task and the Break screen private to the app", () => {
    const application = addOrcaBlocker(emptyManifest()).manifest.application?.[0];
    const [task] = named(application?.service, BLOCKER_TOKEN_TASK);
    const [breakScreen] = named(application?.activity, BREAK_ACTIVITY);

    expect(task?.$["android:exported"]).toBe("false");
    expect(breakScreen?.$).toMatchObject({
      "android:exported": "false",
      "android:excludeFromRecents": "true",
    });
  });

  it("declares each part once when prebuild runs again", () => {
    const application = addOrcaBlocker(addOrcaBlocker(emptyManifest())).manifest.application?.[0];

    expect(named(application?.service, ORCA_BLOCKER_SERVICE)).toHaveLength(1);
    expect(named(application?.service, BLOCKER_TOKEN_TASK)).toHaveLength(1);
    expect(named(application?.activity, BREAK_ACTIVITY)).toHaveLength(1);
  });
});
