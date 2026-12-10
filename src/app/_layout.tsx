import "@/lib/array-copy-methods";
import "@/global.css";

import { Button, MarkdownImageSourceProvider, OfflineBar, Text, Toaster } from "@/ui";
import * as Sentry from "@sentry/react-native";
import { useFonts } from "expo-font";
import { router, Stack, ThemeProvider, type ErrorBoundaryProps } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  SafeAreaInsetsContext,
  SafeAreaListener,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import { ENV } from "varlock/env";

import { CelebrationProvider } from "@/components/celebration";
import { TAB_BAR_HEIGHT } from "@/components/tab-bar";
import { useIsWide } from "@/hooks/use-is-wide";
import { useNavigationTheme } from "@/hooks/use-navigation-theme";
import { resolveImageSource } from "@/lib/api/image-source";
import { useAlarmActions } from "@/lib/alarms/alarm-actions";
import { useApkUpdateToast } from "@/lib/apk-update/use-apk-update-toast";
import { useAlarmSchedule } from "@/lib/alarms/use-alarm-schedule";
import { useAuth } from "@/lib/auth/auth-provider";
import { useCheckInPrompt } from "@/lib/check-in-prompt/use-check-in-prompt";
import { useReviewReminders } from "@/lib/review-reminders/use-review-reminders";
import { DataProvider, useIsOnline } from "@/lib/data/data-provider";
import { useHealthConnectAutoLog } from "@/lib/health/health-connect-auto-log";
import { usePhoneSync } from "@/lib/phones/phone-sync";
import { useScreenTimeSync } from "@/lib/screen-time/screen-time";
import { useOrcaBlockerToken } from "@/lib/focus/orca-blocker";
import { useFitbitAutoLog } from "@/lib/health/fitbit-auto-log";
import { FONTS } from "@/lib/fonts";
import { initSentry } from "@/lib/sentry";
import { useHabitWidgets } from "@/lib/widgets/use-habit-widgets";

// Before the first render, so errors and the app start trace from boot are captured.
initSentry(ENV.EXPO_PUBLIC_SENTRY_DSN);

// The stored session and the fonts take a moment to load; the splash covers them so nothing flashes.
void SplashScreen.preventAutoHideAsync();

/** A deep link or launcher shortcut straight to /log or /plan still has the tabs to go back to. */
export const unstable_settings = { anchor: "(tabs)" };

// On web, modals render as plain routes: a transparent one keeps the page visible behind the dialog.
const webModal: { presentation?: "transparentModal"; animation?: "none" } = Platform.select({
  web: { presentation: "transparentModal", animation: "none" },
  default: {},
});

/** A render error lands here on the plate, in plain words; the raw error goes to Sentry, not to the owner. */
function CrashScreen({ retry }: ErrorBoundaryProps) {
  const insets = useSafeAreaInsets();

  async function backToToday() {
    router.replace("/");
    await retry();
  }

  return (
    <View
      className="bg-background flex-1 justify-center gap-4 p-4"
      // oxlint-disable-next-line shadcn/no-inline-styles -- a root crash unmounts the SafeAreaListener, so pt-safe may read no insets
      style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}
    >
      <StatusBar style="auto" />
      <Text aria-level={1} variant="headline">
        This screen stopped working.
      </Text>
      <Text>Nothing you saved is lost. Try again, or go back to Today.</Text>
      <View className="flex-row flex-wrap gap-2">
        <Button className="min-h-12" onPress={() => void retry()}>
          <Text>Retry</Text>
        </Button>
        <Button variant="outline" className="min-h-12" onPress={() => void backToToday()}>
          <Text>Back to Today</Text>
        </Button>
      </View>
    </View>
  );
}

/** React stops a render error at the boundary, so the wrapper reports it to Sentry. */
export const ErrorBoundary = Sentry.wrapExpoRouterErrorBoundary(CrashScreen);

// The gap that keeps the Undo toast just clear of the phone tab bar.
const TOAST_GAP = 8;

function RootLayout() {
  const theme = useNavigationTheme();
  const insets = useSafeAreaInsets();
  const aboveTabBar = useIsWide() ? 0 : TAB_BAR_HEIGHT;

  // The Toaster's swipe to dismiss needs the gesture root above every screen.
  return (
    // oxlint-disable-next-line shadcn/no-inline-styles -- GestureHandlerRootView takes no className
    <GestureHandlerRootView style={styles.root}>
      {/* Uniwind's pt-safe and pb-safe classes read the insets this listener hands it. */}
      <SafeAreaListener
        testID="safe-area-listener"
        onChange={({ insets }) => Uniwind.updateInsets(insets)}
      >
        <DataProvider>
          <ThemeProvider value={theme}>
            <StatusBar style="auto" />
            <MarkdownImageSourceProvider value={resolveImageSource}>
              <OfflineFrame>
                <CelebrationProvider>
                  <RootStack />
                </CelebrationProvider>
              </OfflineFrame>
              <Toaster bottomOffset={insets.bottom + aboveTabBar + TOAST_GAP} />
            </MarkdownImageSourceProvider>
          </ThemeProvider>
        </DataProvider>
      </SafeAreaListener>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);

const styles = StyleSheet.create({ root: { flex: 1 } });

// The bar takes the status bar's inset, so the screens below it get a top inset of 0 and add no gap of their own.
// The provider always renders, so going offline never remounts the screens.
function OfflineFrame({ children }: { children: ReactNode }) {
  const isOnline = useIsOnline();
  const insets = useSafeAreaInsets();

  return (
    <View className="flex-1">
      {!isOnline && (
        <>
          {/* The bar inverts the theme's ink, so the status bar icons over it invert too. */}
          <StatusBar style="inverted" />
          <OfflineBar />
        </>
      )}
      <SafeAreaInsetsContext value={isOnline ? insets : { ...insets, top: 0 }}>
        {children}
      </SafeAreaInsetsContext>
    </View>
  );
}

function RootStack() {
  const { status } = useAuth();
  const signedIn = status === "signed-in";

  // Signed out too: while this client lives, a notification button must queue through it, not a second one.
  useAlarmActions();

  // A font that fails to load falls back to the system face rather than holding the splash forever.
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const ready = status !== "loading" && (fontsLoaded || fontError !== null);

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return null;

  return (
    <>
      <BackgroundJobs signedIn={signedIn} />
      <Stack>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="session-brief" options={{ title: "Session brief" }} />
          <Stack.Screen name="weekly-review" options={{ title: "Weekly retro" }} />
          <Stack.Screen name="close-period" options={{ title: "Close a period" }} />
          <Stack.Screen name="focus" options={{ title: "Focus" }} />
          <Stack.Screen name="focus/day" options={{ title: "Day timeline" }} />
          <Stack.Screen
            name="log"
            options={{ headerShown: false, presentation: "modal", ...webModal }}
          />
          {/* Full screen on phone: a half-height sheet fights the Android keyboard. */}
          <Stack.Screen
            name="habit/[id]/index"
            options={{ headerShown: false, presentation: "fullScreenModal", ...webModal }}
          />
          <Stack.Screen name="habit/[id]/history" options={{ title: "History" }} />
          {/* The Android Habits widget's tick and the Quick Settings tile's stop link here. */}
          <Stack.Screen name="habit/[id]/done" options={{ title: "Done" }} />
          <Stack.Screen name="habit/[id]/duration" options={{ title: "Duration entry" }} />
          <Stack.Screen
            name="log-entry"
            options={{ headerShown: false, presentation: "fullScreenModal", ...webModal }}
          />
          <Stack.Screen
            name="one-off"
            options={{ headerShown: false, presentation: "fullScreenModal", ...webModal }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

// Long enough for the first screen's own requests to go first; short enough that a busy JS thread can't hold the jobs off.
const BACKGROUND_JOBS_TIMEOUT_MS = 2000;

/**
 * Mounts with the first screen and starts the launch jobs once the JS thread first idles, so their GitHub check,
 * Health Connect reads, uploads and alarm scheduling don't compete with the screen the owner is waiting on.
 */
function BackgroundJobs({ signedIn }: { signedIn: boolean }) {
  // Off Android every job is a no-op stub, so waiting buys nothing (and Safari has no requestIdleCallback).
  const [idle, setIdle] = useState(Platform.OS !== "android");

  useEffect(() => {
    if (idle) return;

    const handle = requestIdleCallback(() => setIdle(true), {
      timeout: BACKGROUND_JOBS_TIMEOUT_MS,
    });

    return () => cancelIdleCallback(handle);
  }, [idle]);

  if (!idle) return null;

  return (
    <>
      <ApkUpdateToast />
      {signedIn && (
        <>
          <AlarmSchedule />
          <CheckInPrompt />
          <ReviewReminders />
          <HealthConnectAutoLog />
          <HabitWidgets />
          <FitbitAutoLog />
          <ScreenTimeSync />
          <PhoneSync />
          <OrcaBlockerToken />
        </>
      )}
    </>
  );
}

// Signed out too: it offers a newer APK whose native code this install lacks.
function ApkUpdateToast() {
  useApkUpdateToast();

  return null;
}

// Signed in only: the schedule reads the owner's Habits and Connections, and asks for notifications with the first Alarm.
function AlarmSchedule() {
  useAlarmSchedule();

  return null;
}

// Signed in only: it plans the midday Check-in prompt from the owner's Check-ins and opens Today on a tap.
function CheckInPrompt() {
  useCheckInPrompt();

  return null;
}

// Signed in only: it plans the 9 PM review reminders from what the owner has reviewed and opens the review on a tap.
function ReviewReminders() {
  useReviewReminders();

  return null;
}

// Signed in only: it pushes today's open Habits to the Android widget and Quick Settings tile.
function HabitWidgets() {
  useHabitWidgets();

  return null;
}

// Signed in only: it posts each linked app's new Health Connect sessions to its Habit.
function HealthConnectAutoLog() {
  useHealthConnectAutoLog();

  return null;
}

// Signed in only: it sends this phone's screen-on minutes per Day.
function ScreenTimeSync() {
  useScreenTimeSync();

  return null;
}

// Signed in only: it registers this Phone and brings in the other Phone's Phone settings and silences.
function PhoneSync() {
  usePhoneSync();

  return null;
}

// Signed in only: it hands the Android Orca blocker the app's Access token.
function OrcaBlockerToken() {
  useOrcaBlockerToken();

  return null;
}

// Signed in only: it completes the linked Habits from Fitbit's Health Connect data.
function FitbitAutoLog() {
  useFitbitAutoLog();

  return null;
}
