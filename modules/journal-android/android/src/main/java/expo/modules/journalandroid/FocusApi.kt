package expo.modules.journalandroid

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.format.DateTimeParseException
import org.json.JSONException

data class HttpResponse(val code: Int, val body: String)

/** Sends one request; throws IOException when the phone is offline. */
fun interface Transport {
  fun send(method: String, url: String, authorization: String, body: String?): HttpResponse
}

private const val TIMEOUT_MS = 10_000

/** HttpURLConnection, with redirects off: Access answers an expired token by redirecting to its login page. */
object HttpTransport : Transport {
  override fun send(method: String, url: String, authorization: String, body: String?): HttpResponse {
    val connection = URL(url).openConnection() as HttpURLConnection

    try {
      connection.requestMethod = method
      connection.instanceFollowRedirects = false
      connection.connectTimeout = TIMEOUT_MS
      connection.readTimeout = TIMEOUT_MS
      connection.setRequestProperty("authorization", authorization)

      if (body != null) {
        connection.doOutput = true
        connection.setRequestProperty("content-type", "application/json")
        connection.outputStream.use { it.write(body.toByteArray()) }
      }
      val code = connection.responseCode
      val stream = if (code < 400) connection.inputStream else connection.errorStream

      return HttpResponse(code, stream?.bufferedReader()?.use { it.readText() }.orEmpty())
    } finally {
      connection.disconnect()
    }
  }
}

sealed interface ApiResult<out T> {
  data class Ok<T>(val value: T) : ApiResult<T>

  /** The token expired or Access revoked it; the app must hand over a new one. */
  data object Unauthorized : ApiResult<Nothing>

  /** Offline, or any other answer: the blocker keeps what it knew and tries again on the next check. */
  data object Failed : ApiResult<Nothing>
}

private const val NOW_PATH = "/api/pomodoro/now"
private const val UPLOAD_PATH = "/api/pomodoro"

private const val OK = 200
private const val NOT_CLAIMED = 409
private const val UNAUTHORIZED = 401
private val REDIRECTS = 300..399

/** The phone's calls to the Worker, as the owner: the shared timeline and tamper event uploads. */
class FocusApi(private val origin: String, private val authorization: String, private val transport: Transport) {
  fun now(): ApiResult<FocusNow?> = call("GET", NOW_PATH, null, setOf(OK)) { parseFocusNow(it) }

  /** Both 200 (claimed) and 409 (another device's Section won) carry the timeline's winner. */
  fun claim(clientId: String, startedAtMs: Long): ApiResult<FocusNow?> =
    call("POST", NOW_PATH, claimBody(clientId, startedAtMs), setOf(OK, NOT_CLAIMED)) { parseFocusNow(it) }

  fun upload(events: List<TamperEvent>): ApiResult<Unit> = call("POST", UPLOAD_PATH, eventsBody(events), setOf(OK)) {}

  private fun <T> call(method: String, path: String, body: String?, accepted: Set<Int>, read: (String) -> T): ApiResult<T> {
    val response = try {
      transport.send(method, origin + path, authorization, body)
    } catch (e: IOException) {
      return ApiResult.Failed
    }

    return when (response.code) {
      in accepted -> parsed(response.body, read)
      UNAUTHORIZED, in REDIRECTS -> ApiResult.Unauthorized
      else -> ApiResult.Failed
    }
  }

  // A captive portal can answer 200 with HTML; an uncaught throw on the blocker's thread would kill the app.
  private fun <T> parsed(body: String, read: (String) -> T): ApiResult<T> = try {
    ApiResult.Ok(read(body))
  } catch (e: JSONException) {
    ApiResult.Failed
  } catch (e: DateTimeParseException) {
    ApiResult.Failed
  }
}
