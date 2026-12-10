import { useRouter, type Href } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";
import notifee, { EventType, type EventDetail } from "react-native-notify-kit";

/**
 * Routes a tap on a notification to the screen `pressedHref` names; null leaves the tap to other handlers. Pass a
 * module-level function, so the listeners attach once.
 */
export function useNotificationTaps(pressedHref: (detail: EventDetail) => Href | null) {
  const { navigate } = useRouter();

  useEffect(() => {
    const open = (detail: EventDetail) => {
      const href = pressedHref(detail);

      if (href !== null) navigate(href);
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
  }, [navigate, pressedHref]);
}
