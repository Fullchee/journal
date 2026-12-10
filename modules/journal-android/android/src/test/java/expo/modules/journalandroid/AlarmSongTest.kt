package expo.modules.journalandroid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Test

class AlarmSongTest {
  @Test
  fun keepsOneChannelIdPerSong() {
    val song = "content://media/external/audio/media/42"

    assertEquals(songChannelId(song), songChannelId(song))
    assertNotEquals(songChannelId(song), songChannelId("content://media/external/audio/media/43"))
  }

  // AlarmSound deletes every `alarms-` channel but its own, so the song's channel must sit outside that prefix.
  @Test
  fun survivesTheDefaultSoundsCleanup() {
    assertFalse(songChannelId("content://media/external/audio/media/42").startsWith("alarms"))
  }
}
