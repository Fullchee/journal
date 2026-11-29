import { Alert, Platform } from "react-native";
import { ENV } from "varlock/env";

/** The build inlines ENV.*, so a test passes its own date. */
export function describeVersion(commitDate: string = ENV.EXPO_PUBLIC_COMMIT_DATE): string {
  return new Date(commitDate).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** React Native Web's Alert does nothing, so the browser's own dialog shows there. */
export function showVersion(): void {
  if (Platform.OS === "web") {
    globalThis.alert(`Version\n\n${describeVersion()}`);

    return;
  }

  Alert.alert("Version", describeVersion());
}
