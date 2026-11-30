import { useEffect } from "react";
import { AppRegistry, AppState } from "react-native";

import { API_BASE_URL } from "@/lib/api/config";
import { NetworkError, SignedOutError } from "@/lib/api/errors";
import { authorize, recoverFromUnauthorized, subscribeAuthStatus } from "@/lib/auth/auth";
import type { AuthStatus } from "@/lib/auth/auth-status";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../modules/journal-android";

// BlockerTokenTask.kt starts the headless task by this name.
const TOKEN_TASK = "OrcaBlockerToken";

/** Hands the Orca blocker the app's current Access token; a sign-out clears it. */
export async function shareBlockerToken() {
  try {
    const { headers } = await authorize({});

    JournalAndroid.setBlockerAuth(API_BASE_URL, new Headers(headers).get("authorization"));
  } catch (error) {
    // Offline, the blocker keeps its cached timeline and asks again on its next check.
    if (error instanceof NetworkError) return;

    if (!(error instanceof SignedOutError)) throw error;
    JournalAndroid.setBlockerAuth(API_BASE_URL, null);
  }
}

/** The blocker asks only when it has no token or the Worker refused one, so the cached token is dropped first. */
export async function refreshBlockerToken() {
  await recoverFromUnauthorized();
  await shareBlockerToken();
}

/** Call at module scope from the entry file, so the blocker can wake the app's JavaScript without its UI. */
export function defineOrcaBlockerTask() {
  AppRegistry.registerHeadlessTask(TOKEN_TASK, () => refreshBlockerToken);
}

function clearBlockerTokenOnSignOut(status: AuthStatus) {
  if (status === "signed-out") JournalAndroid.setBlockerAuth(API_BASE_URL, null);
}

/** Mount once inside the signed-in app: shares the token on open and on each return to the front, and clears it on sign-out. */
export function useOrcaBlockerToken() {
  useEffect(() => {
    void shareBlockerToken();

    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void shareBlockerToken();
    });

    // The sign-out announcement reaches this listener before the signed-in tree unmounts.
    const unsubscribe = subscribeAuthStatus(clearBlockerTokenOnSignOut);

    return () => {
      listener.remove();
      unsubscribe();
    };
  }, []);
}
