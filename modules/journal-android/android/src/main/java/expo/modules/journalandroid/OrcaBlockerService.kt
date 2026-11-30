package expo.modules.journalandroid

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.inputmethod.InputMethodManager

// The shared timeline changes at most once a Break; a 30 s poll catches a Mac's Break within half a minute.
private const val POLL_MS = 30_000L

/**
 * Blocks Orca during a Break: covers it with the Break screen and sends the owner home. Opening Orca with nothing
 * running claims a Section. The owner turns it on in Settings > Accessibility; turning it off is a tamper event.
 */
class OrcaBlockerService : AccessibilityService() {
  private val handler = Handler(Looper.getMainLooper())
  private val watch by lazy {
    OrcaWatch(packageName) {
      getSystemService(InputMethodManager::class.java).enabledInputMethodList.map { it.packageName }
    }
  }
  private val checks = CheckGate(OrcaBlockerAndroid.worker)

  private val poll = object : Runnable {
    override fun run() {
      check()
      handler.postDelayed(this, POLL_MS)
    }
  }

  override fun onServiceConnected() {
    OrcaBlockerAndroid.checkTamper(this)
  }

  override fun onUnbind(intent: Intent?): Boolean {
    OrcaBlockerAndroid.unbound(this)

    return super.onUnbind(intent)
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent) {
    if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val front = event.packageName?.toString() ?: return

    if (!watch.onWindow(front, event.className?.toString().orEmpty())) return
    handler.removeCallbacks(poll)
    if (watch.orcaInFront) handler.post(poll)
  }

  private fun check() {
    checks.submit {
      val action = OrcaBlockerAndroid.blocker(this).check()

      if (action is BlockerAction.Block) handler.post { block(action.breakEndMs) }
    }
  }

  // Home first, so leaving the Break screen lands on the home screen, not back in Orca.
  private fun block(breakEndMs: Long) {
    if (!watch.orcaInFront) return
    watch.leave()
    handler.removeCallbacks(poll)
    performGlobalAction(GLOBAL_ACTION_HOME)
    startActivity(BreakActivity.intent(this, breakEndMs))
  }

  override fun onInterrupt() {
    handler.removeCallbacks(poll)
  }

  override fun onDestroy() {
    handler.removeCallbacks(poll)
    super.onDestroy()
  }
}
