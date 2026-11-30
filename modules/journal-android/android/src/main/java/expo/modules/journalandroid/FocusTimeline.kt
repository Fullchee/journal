package expo.modules.journalandroid

import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject

// The phone's name on the shared timeline; the Worker allows /^[a-z0-9][a-z0-9-]{0,39}$/.
const val PHONE_DEVICE = "phone"

// Opening Orca with nothing running starts the lock's default Section, untitled like a Mac auto-start.
const val AUTO_START_LABEL = "Untitled"
const val AUTO_START_MINUTES = 25

// A Section of 30 minutes or less earns a 5-minute Break.
const val AUTO_START_BREAK_MINUTES = 5

private const val MINUTE_MS = 60_000L

/** The shared timeline's current Section, by its end and its Break's end. */
data class FocusNow(val clientId: String, val sectionEndMs: Long, val breakEndMs: Long) {
  fun toJson(): String =
    JSONObject().put("clientId", clientId).put("sectionEndMs", sectionEndMs).put("breakEndMs", breakEndMs).toString()

  companion object {
    fun fromJson(json: String): FocusNow {
      val stored = JSONObject(json)

      return FocusNow(stored.getString("clientId"), stored.getLong("sectionEndMs"), stored.getLong("breakEndMs"))
    }
  }
}

private fun millis(instant: String) = Instant.parse(instant).toEpochMilli()

private fun instant(ms: Long) = Instant.ofEpochMilli(ms).toString()

/**
 * Reads `{"now": …}` from GET or POST /api/pomodoro/now; null when the timeline is idle. A Section with no `endedAt`
 * ends when its planned minutes run out, so the phone can tell Section from Break by its own clock between polls.
 */
fun parseFocusNow(body: String): FocusNow? {
  val now = JSONObject(body).getJSONObject("now")

  if (now.getString("state") == "idle") return null
  val sectionEnd = if (now.isNull("endedAt")) {
    millis(now.getString("startedAt")) + now.getInt("plannedMinutes") * MINUTE_MS
  } else {
    millis(now.getString("endedAt"))
  }

  return FocusNow(now.getString("clientId"), sectionEnd, sectionEnd + now.getInt("breakMinutes") * MINUTE_MS)
}

/** The phone's own auto-started Section, as the timeline will hold it once the claim lands. */
fun autoStart(clientId: String, startedAtMs: Long): FocusNow {
  val sectionEnd = startedAtMs + AUTO_START_MINUTES * MINUTE_MS

  return FocusNow(clientId, sectionEnd, sectionEnd + AUTO_START_BREAK_MINUTES * MINUTE_MS)
}

/** When an [autoStart] Section began, read back from its end. */
fun autoStartedAt(section: FocusNow) = section.sectionEndMs - AUTO_START_MINUTES * MINUTE_MS

fun claimBody(clientId: String, startedAtMs: Long): String =
  JSONObject()
    .put("clientId", clientId)
    .put("device", PHONE_DEVICE)
    .put("label", AUTO_START_LABEL)
    .put("plannedMinutes", AUTO_START_MINUTES)
    .put("breakMinutes", AUTO_START_BREAK_MINUTES)
    .put("startedAt", instant(startedAtMs))
    .toString()

/** A tamper event waiting for upload; its `clientId` makes a repeated upload store it once. */
data class TamperEvent(val clientId: String, val atMs: Long, val type: String, val detail: String) {
  fun toJson(): JSONObject =
    JSONObject().put("clientId", clientId).put("at", instant(atMs)).put("type", type).put("detail", detail)

  companion object {
    fun fromJson(json: JSONObject) =
      TamperEvent(json.getString("clientId"), millis(json.getString("at")), json.getString("type"), json.getString("detail"))
  }
}

private fun eventsArray(events: List<TamperEvent>) = JSONArray(events.map { it.toJson() })

fun encodeEvents(events: List<TamperEvent>): String = eventsArray(events).toString()

fun decodeEvents(json: String): List<TamperEvent> {
  val array = JSONArray(json)

  return (0 until array.length()).map { TamperEvent.fromJson(array.getJSONObject(it)) }
}

fun eventsBody(events: List<TamperEvent>): String =
  JSONObject().put("device", PHONE_DEVICE).put("events", eventsArray(events)).toString()

/** What the blocker does when Orca is in front. */
sealed interface BlockerAction {
  data class Block(val breakEndMs: Long) : BlockerAction

  data object Claim : BlockerAction

  data object Allow : BlockerAction
}

fun blockerAction(now: FocusNow?, atMs: Long): BlockerAction = when {
  now == null || atMs >= now.breakEndMs -> BlockerAction.Claim
  atMs >= now.sectionEndMs -> BlockerAction.Block(now.breakEndMs)
  else -> BlockerAction.Allow
}

/** "4:05" for the Break screen; a part-second left still shows as a second. */
fun countdown(remainingMs: Long): String {
  val seconds = (remainingMs.coerceAtLeast(0) + 999) / 1000

  return "%d:%02d".format(seconds / 60, seconds % 60)
}
