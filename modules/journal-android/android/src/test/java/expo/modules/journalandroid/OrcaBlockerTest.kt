package expo.modules.journalandroid

import java.io.IOException
import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val ORIGIN = "https://journal.example.dev"
private const val NOW_URL = "$ORIGIN/api/pomodoro/now"
private const val UPLOAD_URL = "$ORIGIN/api/pomodoro"

private val START = Instant.parse("2026-11-06T15:00:00Z").toEpochMilli()
private const val MINUTE = 60_000L

private class MapKeyValues : KeyValues {
  val values = mutableMapOf<String, String>()

  override fun get(key: String) = values[key]

  override fun put(key: String, value: String?) {
    if (value == null) values.remove(key) else values[key] = value
  }
}

private fun section(clientId: String, startedAt: Long, endedAt: Long? = null) = """{"now": {
  "state": "section", "clientId": "$clientId", "device": "mac", "label": "Write", "plannedMinutes": 25,
  "breakMinutes": 5, "startedAt": "${Instant.ofEpochMilli(startedAt)}",
  "endedAt": ${endedAt?.let { "\"${Instant.ofEpochMilli(it)}\"" } ?: "null"}, "endsAt": "unused"}}"""

private const val IDLE = """{"now": {"state": "idle"}}"""

/** Answers by "METHOD url"; a missing route is offline. */
private class Routes : Transport {
  val answers = mutableMapOf<String, (String?) -> HttpResponse>()
  val sent = mutableListOf<Pair<String, String?>>()

  override fun send(method: String, url: String, authorization: String, body: String?): HttpResponse {
    sent.add("$method $url" to body)

    return answers["$method $url"]?.invoke(body) ?: throw IOException("offline")
  }
}

private class Harness(signedIn: Boolean = true) {
  val store = MapKeyValues()
  val routes = Routes()
  var now = START
  var ids = 0
  var tokenRequests = 0
  val blocker = OrcaBlocker(store, routes, { now }, { "id-${++ids}" }) { tokenRequests++ }

  init {
    if (signedIn) blocker.setAuth(ORIGIN, "Bearer a1")
  }

  fun sentTo(route: String) = routes.sent.filter { it.first == route }
}

class OrcaBlockerTest {
  @Test
  fun allowsOrcaDuringAMacSection() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, section("mac-1", START - 10 * MINUTE)) }

    assertEquals(BlockerAction.Allow, h.blocker.check())
  }

  @Test
  fun blocksOrcaDuringAMacBreakUntilItEnds() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, section("mac-1", START - 27 * MINUTE)) }

    assertEquals(BlockerAction.Block(START + 3 * MINUTE), h.blocker.check())
  }

  @Test
  fun claimsA25MinuteSectionWhenOrcaOpensWithNothingRunning() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, IDLE) }
    h.routes.answers["POST $NOW_URL"] = { HttpResponse(200, section("id-1", START)) }

    assertEquals(BlockerAction.Allow, h.blocker.check())
    assertEquals(claimBody("id-1", START), h.sentTo("POST $NOW_URL").single().second)
  }

  @Test
  fun followsTheWinnerWhenAnotherDevicesSectionKeepsTheTimeline() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, IDLE) }
    h.routes.answers["POST $NOW_URL"] = {
      HttpResponse(409, section("mac-1", START - 26 * MINUTE).replace("{\"now\"", "{\"error\": \"not claimed\", \"now\""))
    }

    assertEquals(BlockerAction.Block(START + 4 * MINUTE), h.blocker.check())
  }

  @Test
  fun runsItsOwnSectionOfflineThenBlocksItsBreakAndPostsTheClaimLater() {
    val h = Harness()

    assertEquals(BlockerAction.Allow, h.blocker.check())

    h.now = START + 26 * MINUTE
    assertEquals(BlockerAction.Block(START + 30 * MINUTE), h.blocker.check())

    h.routes.answers["POST $NOW_URL"] = { HttpResponse(200, section("id-1", START)) }
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, section("id-1", START)) }
    h.now = START + 27 * MINUTE
    h.blocker.check()

    assertEquals(claimBody("id-1", START), h.sentTo("POST $NOW_URL").last().second)
    h.blocker.check()
    // The claim landed, so the next check only reads the timeline.
    assertEquals(3, h.sentTo("POST $NOW_URL").size)
  }

  @Test
  fun dropsAnOfflineClaimWhoseBreakIsAlreadyOver() {
    val h = Harness()
    h.blocker.check()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, section("mac-1", START + 40 * MINUTE)) }
    h.routes.answers["POST $NOW_URL"] = { HttpResponse(200, IDLE) }
    h.now = START + 41 * MINUTE

    assertEquals(BlockerAction.Allow, h.blocker.check())
    assertEquals(1, h.sentTo("POST $NOW_URL").size)
  }

  @Test
  fun keepsAnOfflineClaimWhileTheWorkerFails() {
    val h = Harness()
    h.blocker.check()
    h.routes.answers["POST $NOW_URL"] = { HttpResponse(503, "") }
    h.now = START + MINUTE

    h.blocker.check()
    h.blocker.check()

    assertEquals(3, h.sentTo("POST $NOW_URL").size)
  }

  @Test
  fun keepsARefusedClaimsSectionWhenTheTimelineReadsIdle() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, IDLE) }
    h.routes.answers["POST $NOW_URL"] = { HttpResponse(400, "") }
    h.blocker.check()
    h.now = START + 26 * MINUTE

    assertEquals(BlockerAction.Block(START + 30 * MINUTE), h.blocker.check())
  }

  @Test
  fun usesTheLastTimelineItReadWhileOffline() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, section("mac-1", START - 10 * MINUTE)) }
    h.blocker.check()
    h.routes.answers.clear()
    h.now = START + 16 * MINUTE

    assertEquals(BlockerAction.Block(START + 20 * MINUTE), h.blocker.check())
  }

  @Test
  fun asksTheAppForATokenWhenItHasNone() {
    val h = Harness(signedIn = false)

    assertEquals(BlockerAction.Allow, h.blocker.check())
    assertEquals(1, h.tokenRequests)
    assertTrue(h.routes.sent.isEmpty())
  }

  @Test
  fun dropsARefusedTokenAndAsksForANewOne() {
    val h = Harness()
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(401, "") }

    h.blocker.check()

    assertNull(h.store.get("authorization"))
    assertEquals(1, h.tokenRequests)
    h.blocker.setAuth(ORIGIN, "Bearer a2")
    assertEquals("Bearer a2", h.store.get("authorization"))
  }

  @Test
  fun logsTurningTheBlockerOffAsTamperingAndUploadsIt() {
    val h = Harness()
    h.routes.answers["POST $UPLOAD_URL"] = { HttpResponse(200, """{"stored": {"sections": 0, "events": 1}}""") }
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())
    h.now = START + MINUTE

    h.blocker.checkTamper(serviceEnabled = false, forceStopsMs = emptyList())

    val event = JSONObject(h.sentTo("POST $UPLOAD_URL").single().second!!).getJSONArray("events").getJSONObject(0)
    assertEquals(TAMPER_BLOCKER_DISABLED, event.getString("type"))
    assertEquals(Instant.ofEpochMilli(START + MINUTE).toString(), event.getString("at"))
    assertNull(h.store.get("events"))
  }

  @Test
  fun logsTheOffPeriodWhenTheBlockerComesBackOnBeforeTheAppOpens() {
    val h = Harness()
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())
    h.now = START + MINUTE
    h.blocker.unbound(serviceEnabled = false)
    h.now = START + 13 * MINUTE

    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())

    val event = decodeEvents(h.store.get("events")!!).single()
    assertEquals(TAMPER_BLOCKER_DISABLED, event.type)
    assertEquals(START + MINUTE, event.atMs)
    assertTrue(event.detail.endsWith("for 12 min"))
    assertNull(h.store.get("offSince"))
  }

  @Test
  fun stampsTheGapWhenTheBlockerWasTurnedOffThenLogsItOnceWhenTheAppFindsItOff() {
    val h = Harness()
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())
    h.now = START + MINUTE
    h.blocker.unbound(serviceEnabled = false)
    h.now = START + 2 * MINUTE
    h.blocker.unbound(serviceEnabled = false)
    h.now = START + 5 * MINUTE

    h.blocker.checkTamper(serviceEnabled = false, forceStopsMs = emptyList())
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())

    assertEquals(listOf(START + MINUTE), decodeEvents(h.store.get("events")!!).map { it.atMs })
  }

  @Test
  fun logsNothingWhenTheSystemRestartsTheServiceWhileItStaysOn() {
    val h = Harness()
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())
    h.blocker.unbound(serviceEnabled = true)
    h.now = START + MINUTE

    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())

    assertNull(h.store.get("events"))
    assertNull(h.store.get("offSince"))
  }

  @Test
  fun logsEachForceStopSinceTheLastCheckWhileTheBlockerWasOn() {
    val h = Harness()
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = listOf(START - MINUTE))
    h.now = START + 10 * MINUTE

    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = listOf(START - MINUTE, START + 3 * MINUTE, START + 2 * MINUTE))

    val queued = decodeEvents(h.store.get("events")!!)
    assertEquals(listOf(START + 2 * MINUTE, START + 3 * MINUTE), queued.map { it.atMs })
    assertEquals(setOf(TAMPER_FORCE_STOPPED), queued.map { it.type }.toSet())
  }

  @Test
  fun skipsForceStopsBeforeTheFirstCheckAndWhileTheBlockerWasOff() {
    val h = Harness()

    h.blocker.checkTamper(serviceEnabled = false, forceStopsMs = listOf(START - MINUTE))
    h.now = START + 10 * MINUTE
    h.blocker.checkTamper(serviceEnabled = false, forceStopsMs = listOf(START + MINUTE))
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())

    assertNull(h.store.get("events"))
  }

  @Test
  fun keepsTamperEventsQueuedUntilAnUploadSucceeds() {
    val h = Harness()
    h.blocker.checkTamper(serviceEnabled = true, forceStopsMs = emptyList())

    h.blocker.checkTamper(serviceEnabled = false, forceStopsMs = emptyList())
    assertEquals(1, decodeEvents(h.store.get("events")!!).size)

    h.routes.answers["POST $UPLOAD_URL"] = { HttpResponse(200, "{}") }
    h.routes.answers["GET $NOW_URL"] = { HttpResponse(200, section("mac-1", START)) }
    h.blocker.check()
    assertNull(h.store.get("events"))
  }
}
