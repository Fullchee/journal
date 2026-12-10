package expo.modules.journalandroid

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val BLOCKER_PREFS = "orca_blocker"

private class PrefsKeyValues(context: Context) : KeyValues {
  private val prefs = context.getSharedPreferences(BLOCKER_PREFS, Context.MODE_PRIVATE)

  override fun get(key: String): String? = prefs.getString(key, null)

  override fun put(key: String, value: String?) {
    prefs.edit().putString(key, value).apply()
  }
}

// AOSP's ActivityManagerService kills a task swiped from Recents with this description (API 30 to 34).
private const val REMOVE_TASK_DESCRIPTION = "remove task"

// A Recents swipe also reports REASON_USER_REQUESTED, but Android rebinds the blocker service after it.
internal fun isForceStop(reason: Int, description: String?): Boolean =
  reason == ApplicationExitInfo.REASON_USER_REQUESTED && description != REMOVE_TASK_DESCRIPTION

/** Wires [OrcaBlocker] to the phone: SharedPreferences, HTTP, and the app's headless token task. */
object OrcaBlockerAndroid {
  // One thread, so checks, tamper checks and token updates never interleave on the shared store.
  val worker: ExecutorService = Executors.newSingleThreadExecutor()

  fun blocker(context: Context): OrcaBlocker {
    val app = context.applicationContext

    return OrcaBlocker(PrefsKeyValues(app), HttpTransport, System::currentTimeMillis, { UUID.randomUUID().toString() }) {
      requestToken(app)
    }
  }

  // Android may refuse a service start from the background; the app then shares a token on its next open.
  private fun requestToken(context: Context) {
    try {
      context.startService(Intent(context, BlockerTokenTask::class.java))
    } catch (e: IllegalStateException) {
    }
  }

  private fun isServiceEnabled(context: Context) = accessibilityServiceEnabled(
    Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES),
    context.packageName,
    OrcaBlockerService::class.java.name,
  )

  // Android 11 added exit reasons; older phones report no force-stops.
  private fun forceStopsMs(context: Context): List<Long> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return emptyList()
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager

    return manager.getHistoricalProcessExitReasons(context.packageName, 0, 0)
      .filter { isForceStop(it.reason, it.description) }
      .map { it.timestamp }
  }

  fun checkTamper(context: Context) {
    val app = context.applicationContext

    worker.execute { blocker(app).checkTamper(isServiceEnabled(app), forceStopsMs(app)) }
  }

  fun unbound(context: Context) {
    val app = context.applicationContext
    // Read now: a slow check can hold the worker past the owner turning the blocker back on, which hides the gap.
    val serviceEnabled = isServiceEnabled(app)

    worker.execute { blocker(app).unbound(serviceEnabled) }
  }

  fun setAuth(context: Context, origin: String, authorization: String?) {
    val app = context.applicationContext

    worker.execute { blocker(app).setAuth(origin, authorization) }
  }
}
