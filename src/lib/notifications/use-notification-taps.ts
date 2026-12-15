import { useRouter, type Href } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";
import notifee, { EventType, type EventDetail } from "react-native-notify-kit";

/** Where a tap goes, and the key that names the tap, so it navigates once. */
export interface NotificationTap {
  href: Href;
  key: string;
}

// Each tap reaches both the foreground event and `getInitialNotification`, so one tap navigates once.
const handledTaps = new Set<string>();

/**
 * Routes a tap on a notification to the screen `pressedTap` names; null leaves the tap to other handlers. A key
 * already handled navigates nowhere. Pass a module-level function, so the listeners attach once.
 */
export function useNotificationTaps(pressedTap: (detail: EventDetail) => NotificationTap | null) {
  const { navigate } = useRouter();

  useEffect(() => {
    const open = (detail: EventDetail) => {
      const tap = pressedTap(detail);

      if (tap === null || handledTaps.has(tap.key)) return;
      handledTaps.add(tap.key);
      navigate(tap.href);
    };

    // A tap with the app in the background or closed waits here until the app comes back.
    const openInitial = async () => {
      const initial = await notifee.getInitialNotification();

      if (initial !== null) open(initial);
    };

    void openInitial();

    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void openInitial();
    });

    const unsubscribe = notifee.onForegroundEvent(({ type, detail }) => {
      if (type === EventType.PRESS || type === EventType.ACTION_PRESS) open(detail);
    });

    return () => {
      appState.remove();
      unsubscribe();
    };
  }, [navigate, pressedTap]);
}
