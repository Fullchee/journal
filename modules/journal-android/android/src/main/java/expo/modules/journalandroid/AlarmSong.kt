package expo.modules.journalandroid

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File

private const val SONG_PREFS = "alarm_song"
private const val URI_KEY = "uri"
private const val TITLE_KEY = "title"
private const val ETAG_KEY = "etag"
private const val SONG_CHANNEL = "alarm-song"

/** Android fixes a channel's sound once created, so each saved song gets its own channel id. */
fun songChannelId(songUri: String) = "$SONG_CHANNEL-${Integer.toHexString(songUri.hashCode())}"

/**
 * The song the app downloads from R2, which a Habit can ring instead of [AlarmSound].
 * It lives in the phone's Alarms folder, where the system can play it and the alarm sound picker lists it.
 */
object AlarmSong {
  private fun prefs(context: Context) = context.getSharedPreferences(SONG_PREFS, Context.MODE_PRIVATE)

  private fun uri(context: Context) = prefs(context).getString(URI_KEY, null)?.let(Uri::parse)

  fun title(context: Context): String? = prefs(context).getString(TITLE_KEY, null)

  /** The R2 ETag of the saved song, so the app downloads a new one only when the bytes change. */
  fun etag(context: Context): String? = prefs(context).getString(ETAG_KEY, null)

  /**
   * Copies the downloaded file into the Alarms folder and replaces the earlier song.
   * Android 9 and older need a storage permission to write there, so they keep no song.
   */
  fun save(context: Context, path: String, title: String, mimeType: String, etag: String): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false

    val resolver = context.contentResolver
    val details = ContentValues().apply {
      put(MediaStore.Audio.Media.DISPLAY_NAME, title)
      put(MediaStore.Audio.Media.TITLE, title)
      put(MediaStore.Audio.Media.MIME_TYPE, mimeType)
      put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_ALARMS)
      put(MediaStore.Audio.Media.IS_ALARM, 1)
      put(MediaStore.Audio.Media.IS_PENDING, 1)
    }
    val saved = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, details) ?: return false

    resolver.openOutputStream(saved)?.use { out -> File(Uri.parse(path).path!!).inputStream().use { it.copyTo(out) } }
    resolver.update(saved, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)

    uri(context)?.let { earlier -> runCatching { resolver.delete(earlier, null, null) } }
    prefs(context).edit()
      .putString(URI_KEY, saved.toString())
      .putString(TITLE_KEY, title)
      .putString(ETAG_KEY, etag)
      .apply()

    return true
  }

  /** Creates the channel for the saved song and returns its id; `null` until a song is saved. */
  fun createChannel(context: Context): String? {
    val song = uri(context) ?: return null
    val id = songChannelId(song.toString())

    replaceAlarmChannel(context, id, "Alarms with the song", song) { it.startsWith("$SONG_CHANNEL-") }

    return id
  }
}
