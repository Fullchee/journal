import { showActionToast } from "@/ui";
import { File, Paths } from "expo-file-system";
import * as IntentLauncher from "expo-intent-launcher";
import * as Updates from "expo-updates";
import { useEffect } from "react";
import { AppState, Linking } from "react-native";

const RELEASES = "https://github.com/Fullchee/journal/releases/latest/download";

// scripts/build-apk.sh uploads it beside the APK.
const RUNTIME_VERSION_URL = `${RELEASES}/runtime-version.txt`;

const APK_URL = `${RELEASES}/journal.apk`;

const TOAST_ID = "apk-update";

const APK_MIME_TYPE = "application/vnd.android.package-archive";

// Android's Intent.FLAG_GRANT_READ_URI_PERMISSION: the installer reads the APK from Journal's cache.
const GRANT_READ_URI_PERMISSION = 1;

// onProgress fires per chunk; a toast for each would re-render it hundreds of times.
const PROGRESS_STEP = 10;

async function latestApkRuntimeVersion() {
  const response = await fetch(RUNTIME_VERSION_URL);

  // Releases from before the file existed answer 404.
  if (!response.ok) return null;
  const text = await response.text();

  return text.trim();
}

function openInstaller(apk: File) {
  IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
    data: apk.contentUri,
    type: APK_MIME_TYPE,
    flags: GRANT_READ_URI_PERMISSION,
  }).catch(() => Linking.openURL(APK_URL));
}

/** Android blocks activity starts from the background, so the installer waits for Journal to return. */
function whenForeground(run: () => void) {
  if (AppState.currentState === "active") {
    run();

    return;
  }

  const subscription = AppState.addEventListener("change", (state) => {
    if (state !== "active") return;
    subscription.remove();
    run();
  });
}

function showDownloadProgress(percent: number | null, download: AbortController) {
  showActionToast({
    id: TOAST_ID,
    message: percent === null ? "Downloading Journal…" : `Downloading Journal… ${percent}%`,
    actionLabel: "Cancel",
    onAction: () => download.abort(),
    duration: Infinity,
  });
}

/** Downloads the APK into Journal's cache and opens Android's installer on it, so Chrome never opens. */
async function downloadAndInstall() {
  const download = new AbortController();
  let shownPercent = 0;

  showDownloadProgress(null, download);

  try {
    const apk = await File.downloadFileAsync(APK_URL, new File(Paths.cache, "journal.apk"), {
      idempotent: true,
      signal: download.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        // GitHub's CDN sends a Content-Length; without one the toast keeps its plain message.
        if (totalBytes <= 0) return;

        const percent =
          Math.floor(((bytesWritten / totalBytes) * 100) / PROGRESS_STEP) * PROGRESS_STEP;

        if (percent <= shownPercent || download.signal.aborted) return;
        shownPercent = percent;
        showDownloadProgress(percent, download);
      },
    });

    whenForeground(() => openInstaller(apk));
    // The installer may close first to ask for "Install unknown apps"; this reopens it.
    showActionToast({
      id: TOAST_ID,
      message: "The new version of Journal is downloaded.",
      actionLabel: "Install",
      onAction: () => openInstaller(apk),
      duration: Infinity,
    });
  } catch {
    if (download.signal.aborted) return;
    showActionToast({
      id: TOAST_ID,
      message: "Journal couldn't download the new version.",
      actionLabel: "Try again",
      onAction: () => void downloadAndInstall(),
    });
  }
}

/**
 * Mount once. On launch, offers to install the latest APK when its native code differs from this one's:
 * EAS updates stop reaching an APK once the fingerprint moves, so only a reinstall brings new code.
 */
export function useApkUpdateToast() {
  useEffect(() => {
    const installed = Updates.runtimeVersion;

    // A development build runs Metro's bundle, not EAS updates.
    if (installed === null || !Updates.isEnabled) return;

    latestApkRuntimeVersion()
      .then((latest) => {
        if (latest === null || latest === installed) return;

        showActionToast({
          id: TOAST_ID,
          message: "A new version of Journal is ready to install.",
          actionLabel: "Install",
          onAction: () => void downloadAndInstall(),
        });
      })
      .catch(() => {
        // Offline or GitHub down: the next launch checks again.
      });
  }, []);
}
