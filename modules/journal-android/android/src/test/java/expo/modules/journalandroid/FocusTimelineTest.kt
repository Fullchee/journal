package expo.modules.journalandroid

import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private fun ms(instant: String) = Instant.parse(instant).toEpochMilli()

private fun nowBody(endedAt: String?, state: String = "section") = """{"now": {
  "state": "$state", "clientId": "c1", "device": "mac", "label": "Write the spec", "plannedMinutes": 25,
  "breakMinutes": 5, "startedAt": "2026-11-06T15:00:00.000Z", "endedAt": ${endedAt?.let { "\"$it\"" } ?: "null"},
  "endsAt": "2026-11-06T15:25:00.000Z"}}"""

class FocusTimelineTest {
  @Test
  fun readsAnIdleTimelineAsNothingRunning() {
    assertNull(parseFocusNow("""{"now": {"state": "idle"}}"""))
  }

  @Test
  fun endsASectionWhenItsPlannedMinutesRunOut() {
    assertEquals(
      FocusNow("c1", ms("2026-11-06T15:25:00Z"), ms("2026-11-06T15:30:00Z")),
      parseFocusNow(nowBody(endedAt = null)),
    )
  }

  @Test
  fun endsASectionFinishedEarlyAtItsEndedAt() {
    assertEquals(
      FocusNow("c1", ms("2026-11-06T15:10:00Z"), ms("2026-11-06T15:15:00Z")),
      parseFocusNow(nowBody(endedAt = "2026-11-06T15:10:00.000Z", state = "break")),
    )
  }

  @Test
  fun storesATimelineAndReadsItBack() {
    val now = FocusNow("c1", 1_000, 2_000)

    assertEquals(now, FocusNow.fromJson(now.toJson()))
  }

  @Test
  fun autoStartsA25MinuteSectionWithA5MinuteBreak() {
    val start = ms("2026-11-06T15:00:00Z")

    assertEquals(FocusNow("c2", ms("2026-11-06T15:25:00Z"), ms("2026-11-06T15:30:00Z")), autoStart("c2", start))
  }

  @Test
  fun claimsAsThePhoneWithTheAutoStartsMinutes() {
    val body = JSONObject(claimBody("c2", ms("2026-11-06T15:00:00Z")))

    assertEquals("c2", body.getString("clientId"))
    assertEquals("phone", body.getString("device"))
    assertEquals("Untitled", body.getString("label"))
    assertEquals(25, body.getInt("plannedMinutes"))
    assertEquals(5, body.getInt("breakMinutes"))
    assertEquals("2026-11-06T15:00:00Z", body.getString("startedAt"))
  }

  @Test
  fun uploadsTamperEventsAsThePhone() {
    val event = TamperEvent("e1", ms("2026-11-06T15:00:00Z"), TAMPER_BLOCKER_DISABLED, "turned off")
    val body = JSONObject(eventsBody(listOf(event)))
    val sent = body.getJSONArray("events").getJSONObject(0)

    assertEquals("phone", body.getString("device"))
    assertEquals("e1", sent.getString("clientId"))
    assertEquals("2026-11-06T15:00:00Z", sent.getString("at"))
    assertEquals("tamper-blocker-disabled", sent.getString("type"))
    assertEquals("turned off", sent.getString("detail"))
  }

  @Test
  fun storesQueuedEventsAndReadsThemBack() {
    val events = listOf(TamperEvent("e1", 1_000, TAMPER_FORCE_STOPPED, "stopped"))

    assertEquals(events, decodeEvents(encodeEvents(events)))
  }

  @Test
  fun allowsOrcaDuringASection() {
    assertEquals(BlockerAction.Allow, blockerAction(FocusNow("c1", 2_000, 3_000), 1_999))
  }

  @Test
  fun blocksOrcaFromTheSectionsEndUntilTheBreaksEnd() {
    assertEquals(BlockerAction.Block(3_000), blockerAction(FocusNow("c1", 2_000, 3_000), 2_000))
    assertEquals(BlockerAction.Block(3_000), blockerAction(FocusNow("c1", 2_000, 3_000), 2_999))
  }

  @Test
  fun claimsASectionOnceTheBreakIsOverOrNothingRuns() {
    assertEquals(BlockerAction.Claim, blockerAction(FocusNow("c1", 2_000, 3_000), 3_000))
    assertEquals(BlockerAction.Claim, blockerAction(null, 3_000))
  }

  @Test
  fun countsDownInMinutesAndSecondsRoundingUp() {
    assertEquals("4:05", countdown(245_000))
    assertEquals("0:01", countdown(1))
    assertEquals("0:00", countdown(-5))
  }
}
