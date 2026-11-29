import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { Alert, Platform } from "react-native";

/** What names the running app in a bug report: the installed APK and the JS bundle it runs. */
export interface RunningApp {
  version: string | null;
  build: string | null;
  update: Pick<typeof Updates, "isEmbeddedLaunch" | "updateId" | "createdAt">;
}

function readRunningApp(): RunningApp {
  return {
    version: Application.nativeApplicationVersion,
    build: Application.nativeBuildVersion,
    update: Updates,
  };
}

function describeApp({ version, build }: RunningApp): string | null {
  if (version === null) return null;

  if (build === null) return `App: ${version}`;

  return `App: ${version} (${build})`;
}

function describeBundle({ update }: RunningApp): string {
  const { updateId, createdAt } = update;

  // expo-updates leaves both null when it is off: dev builds and the web.
  if (updateId === null || createdAt === null) return "JS: Development";

  if (update.isEmbeddedLaunch) return "JS: Built-in";

  const published = createdAt.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return `JS: ${published} · ${updateId.slice(0, 7)}`;
}

/** One labelled line each for the installed app and the JS bundle; unknown lines are left out. */
export function describeVersion(running: RunningApp = readRunningApp()): string {
  return [describeApp(running), describeBundle(running)].filter((line) => line !== null).join("\n");
}

/** React Native Web's Alert does nothing, so the browser's own dialog shows there. */
export function showVersion(): void {
  if (Platform.OS === "web") {
    globalThis.alert(`Version\n\n${describeVersion()}`);

    return;
  }

  Alert.alert("Version", describeVersion());
}
