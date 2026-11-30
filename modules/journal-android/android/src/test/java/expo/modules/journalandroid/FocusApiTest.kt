package expo.modules.journalandroid

import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private const val ORIGIN = "https://journal.example.dev"
private const val IDLE = """{"now": {"state": "idle"}}"""

private class Sent(val method: String, val url: String, val authorization: String, val body: String?)

private class FakeTransport(private val answer: () -> HttpResponse) : Transport {
  val sent = mutableListOf<Sent>()

  override fun send(method: String, url: String, authorization: String, body: String?): HttpResponse {
    sent.add(Sent(method, url, authorization, body))

    return answer()
  }
}

class FocusApiTest {
  @Test
  fun readsTheTimelineWithTheBearerToken() {
    val transport = FakeTransport { HttpResponse(200, IDLE) }

    assertEquals(ApiResult.Ok(null), FocusApi(ORIGIN, "Bearer a1", transport).now())
    assertEquals("GET", transport.sent[0].method)
    assertEquals("$ORIGIN/api/pomodoro/now", transport.sent[0].url)
    assertEquals("Bearer a1", transport.sent[0].authorization)
    assertNull(transport.sent[0].body)
  }

  @Test
  fun failsOnAnOkAnswerThatIsNotTheTimeline() {
    val badDate = """{"now": {"state": "section", "clientId": "c1", "startedAt": "soon", "endedAt": null,
      "plannedMinutes": 25, "breakMinutes": 5}}"""

    for (body in listOf("<html>Sign in to Wi-Fi</html>", badDate)) {
      assertEquals(ApiResult.Failed, FocusApi(ORIGIN, "Bearer a1", FakeTransport { HttpResponse(200, body) }).now())
    }
  }

  @Test
  fun readsTheWinnerFromALostClaim() {
    val transport = FakeTransport { HttpResponse(409, """{"error": "not claimed", "now": {"state": "idle"}}""") }

    assertEquals(ApiResult.Ok(null), FocusApi(ORIGIN, "Bearer a1", transport).claim("c1", 0))
    assertEquals("POST", transport.sent[0].method)
    assertEquals(claimBody("c1", 0), transport.sent[0].body)
  }

  @Test
  fun uploadsTamperEvents() {
    val transport = FakeTransport { HttpResponse(200, """{"stored": {"sections": 0, "events": 1}}""") }
    val events = listOf(TamperEvent("e1", 0, TAMPER_FORCE_STOPPED, "stopped"))

    assertEquals(ApiResult.Ok(Unit), FocusApi(ORIGIN, "Bearer a1", transport).upload(events))
    assertEquals("$ORIGIN/api/pomodoro", transport.sent[0].url)
    assertEquals(eventsBody(events), transport.sent[0].body)
  }

  @Test
  fun readsA401OrAccessLoginRedirectAsAnExpiredToken() {
    assertEquals(ApiResult.Unauthorized, FocusApi(ORIGIN, "Bearer a1", FakeTransport { HttpResponse(401, "") }).now())
    assertEquals(ApiResult.Unauthorized, FocusApi(ORIGIN, "Bearer a1", FakeTransport { HttpResponse(302, "") }).now())
  }

  @Test
  fun failsOnAnyOtherAnswerOrOffline() {
    assertEquals(ApiResult.Failed, FocusApi(ORIGIN, "Bearer a1", FakeTransport { HttpResponse(503, "") }).now())
    assertEquals(ApiResult.Failed, FocusApi(ORIGIN, "Bearer a1", FakeTransport { throw IOException("offline") }).now())
  }

  @Test
  fun httpTransportSendsTheRequestAndReadsBothBodies() {
    val server = ServerSocket(0, 0, InetAddress.getLoopbackAddress())
    val received = mutableListOf<String>()
    // One canned HTTP/1.1 answer per request path; Connection: close keeps each exchange to one socket.
    val answers = mapOf(
      "/ok" to "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nfine",
      "/login" to "HTTP/1.1 302 Found\r\nLocation: /elsewhere\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
      "/broken" to "HTTP/1.1 500 Internal Server Error\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnope",
    )
    val serving = thread {
      repeat(answers.size) {
        server.accept().use { socket ->
          val reader = socket.getInputStream().bufferedReader()
          val head = generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.toList()
          val length = head.firstOrNull { it.startsWith("content-length:", ignoreCase = true) }
            ?.substringAfter(':')?.trim()?.toInt() ?: 0
          val body = CharArray(length).also { reader.read(it) }.concatToString()
          val headers = head.drop(1).map { it.lowercase() }

          received.add("${head[0]} ${headers.filter { it.startsWith("authorization") || it.startsWith("content-type") }} $body")
          socket.getOutputStream().write(answers.getValue(head[0].split(' ')[1]).toByteArray())
        }
      }
    }
    val base = "http://127.0.0.1:${server.localPort}"

    try {
      assertEquals(HttpResponse(200, "fine"), HttpTransport.send("POST", "$base/ok", "Bearer a1", "{}"))
      assertEquals(302, HttpTransport.send("GET", "$base/login", "Bearer a1", null).code)
      assertEquals(HttpResponse(500, "nope"), HttpTransport.send("GET", "$base/broken", "Bearer a1", null))
      serving.join()
      assertEquals(
        "POST /ok HTTP/1.1 [authorization: bearer a1, content-type: application/json] {}",
        received[0],
      )
    } finally {
      server.close()
    }
  }
}
