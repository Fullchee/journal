package expo.modules.journalandroid

import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/** String storage the blocker survives restarts with; SharedPreferences on the phone, a map in tests. */
interface KeyValues {
  fun get(key: String): String?

  fun put(key: String, value: String?)
}

private const val ORIGIN = "origin"
private const val AUTHORIZATION = "authorization"
private const val TIMELINE = "timeline"
private const val PENDING_CLAIM = "pendingClaim"
private const val EVENTS = "events"
private const val SERVICE_ENABLED = "serviceEnabled"
private const val EXITS_CHECKED_AT = "exitsCheckedAt"
private const val OFF_SINCE = "offSince"

const val TAMPER_BLOCKER_DISABLED = "tamper-blocker-disabled"
const val TAMPER_FORCE_STOPPED = "tamper-app-force-stopped"

/**
 * The Orca blocker's state and decisions, apart from Android. The app hands it an Access token; it reads the shared
 * timeline, claims a Section when Orca opens with nothing running, and queues tamper events until they upload.
 */
class OrcaBlocker(
  private val store: KeyValues,
  private val transport: Transport,
  private val clock: () -> Long,
  private val newId: () -> String,
  /** Asks the app for a fresh token; it answers later through [setAuth]. */
  private val requestToken: () -> Unit,
) {
  private var tokenRequested = false

  fun setAuth(origin: String, authorization: String?) {
    tokenRequested = false
    store.put(ORIGIN, origin)
    store.put(AUTHORIZATION, authorization)
  }

  /** Runs when Orca comes to the front and on each poll while it stays there. Does network I/O. */
  fun check(): BlockerAction {
    upload()
    repostClaim()
    val action = blockerAction(timeline(), clock())

    return if (action == BlockerAction.Claim) claim() else action
  }

  /**
   * Runs when Android unbinds the service. Only turning it off in Accessibility settings stamps the start of a gap;
   * an app update or a system restart unbinds it while it stays on.
   */
  fun unbound(serviceEnabled: Boolean) {
    if (!serviceEnabled && store.get(OFF_SINCE) == null) store.put(OFF_SINCE, clock().toString())
  }

  /**
   * Runs on each app launch and service start. Turning the blocker off, or force-stopping the app while it was on,
   * becomes a tamper event, stamped when it was turned off, found off, or when Android recorded the stop.
   */
  fun checkTamper(serviceEnabled: Boolean, forceStopsMs: List<Long>) {
    val wasEnabled = store.get(SERVICE_ENABLED) == "true"
    val checkedAt = store.get(EXITS_CHECKED_AT)?.toLong()
    val offSince = store.get(OFF_SINCE)?.toLong()

    // Each gap logs one event: when the app finds the blocker off, or when it comes back on before the app opens.
    if (wasEnabled && !serviceEnabled) {
      record(offSince ?: clock(), TAMPER_BLOCKER_DISABLED, "The Orca blocker was turned off in Accessibility settings")
    } else if (wasEnabled && offSince != null) {
      val minutes = (clock() - offSince) / 60_000

      record(offSince, TAMPER_BLOCKER_DISABLED, "The Orca blocker was turned off in Accessibility settings for $minutes min")
    }
    store.put(OFF_SINCE, null)
    // The first check has no baseline, so force-stops from before the blocker existed are skipped.
    if (wasEnabled && checkedAt != null) {
      forceStopsMs.filter { it > checkedAt }.sorted().forEach {
        record(it, TAMPER_FORCE_STOPPED, "The Journal app was force-stopped while the Orca blocker was on")
      }
    }
    store.put(SERVICE_ENABLED, serviceEnabled.toString())
    store.put(EXITS_CHECKED_AT, (listOf(clock()) + forceStopsMs).max().toString())
    upload()
  }

  private fun record(atMs: Long, type: String, detail: String) {
    store.put(EVENTS, encodeEvents(pending() + TamperEvent(newId(), atMs, type, detail)))
  }

  private fun pending() = store.get(EVENTS)?.let(::decodeEvents).orEmpty()

  private fun upload() {
    val events = pending()

    if (events.isNotEmpty() && online { it.upload(events) } is ApiResult.Ok) store.put(EVENTS, null)
  }

  private fun timeline(): FocusNow? {
    val fetched = online { it.now() }

    // An idle timeline hasn't seen the phone's unsent claim yet, so the phone keeps running that Section.
    if (fetched is ApiResult.Ok) store.put(TIMELINE, (fetched.value ?: pendingClaim())?.toJson())

    return store.get(TIMELINE)?.let(FocusNow::fromJson)
  }

  // Offline, the phone runs its own Section and Break by its clock, then posts the claim when it can; the Worker
  // keeps the earlier start when two devices started offline.
  private fun claim(): BlockerAction {
    val section = autoStart(newId(), clock())
    val claimed = online { it.claim(section.clientId, autoStartedAt(section)) }

    if (claimed is ApiResult.Ok) {
      store.put(TIMELINE, claimed.value?.toJson())

      return blockerAction(claimed.value, clock())
    }
    store.put(TIMELINE, section.toJson())
    store.put(PENDING_CLAIM, section.toJson())

    return blockerAction(section, clock())
  }

  // A claim whose Break is over can no longer take the timeline, so it is dropped unsent.
  private fun pendingClaim() = store.get(PENDING_CLAIM)?.let(FocusNow::fromJson)

  private fun repostClaim() {
    val section = pendingClaim() ?: return

    if (clock() >= section.breakEndMs || online { it.claim(section.clientId, autoStartedAt(section)) } is ApiResult.Ok) {
      store.put(PENDING_CLAIM, null)
    }
  }

  private fun <T> online(call: (FocusApi) -> ApiResult<T>): ApiResult<T> {
    val authorization = store.get(AUTHORIZATION)
    val origin = store.get(ORIGIN)

    if (authorization == null || origin == null) {
      askForToken()
      return ApiResult.Failed
    }
    val result = call(FocusApi(origin, authorization, transport))

    if (result == ApiResult.Unauthorized) {
      store.put(AUTHORIZATION, null)
      askForToken()
    }

    return result
  }

  // Each ask boots the app's JavaScript, so one check asks at most once.
  private fun askForToken() {
    if (tokenRequested) return
    tokenRequested = true
    requestToken()
  }
}

/**
 * Lets one blocker check run or wait at a time. On a slow network, polls would otherwise queue on the worker thread
 * and act on stale state, so a poll that fires while a check is in flight is skipped.
 */
class CheckGate(private val executor: Executor) {
  private val busy = AtomicBoolean(false)

  /** False when a check is already in flight, so this one was skipped. */
  fun submit(check: () -> Unit): Boolean {
    if (!busy.compareAndSet(false, true)) return false
    executor.execute {
      try {
        check()
      } finally {
        busy.set(false)
      }
    }

    return true
  }
}
