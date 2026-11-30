package expo.modules.journalandroid

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

// The name src/lib/pomodoro/blocker-token.android.ts registers with AppRegistry.registerHeadlessTask.
const val BLOCKER_TOKEN_TASK = "OrcaBlockerToken"

private const val TASK_TIMEOUT_MS = 30_000L

/**
 * Runs the app's JavaScript without its UI, so the Orca blocker gets a fresh Access token from the app's own sign-in.
 * One refresher, in JavaScript, keeps a rotated refresh token from signing the app out.
 */
class BlockerTokenTask : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?) =
    HeadlessJsTaskConfig(BLOCKER_TOKEN_TASK, Arguments.createMap(), TASK_TIMEOUT_MS, true)
}
