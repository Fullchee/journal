package expo.modules.journalandroid

import android.app.ApplicationExitInfo
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ForceStopTest {
  @Test
  fun `a Recents task removal is not a force-stop`() {
    assertFalse(isForceStop(ApplicationExitInfo.REASON_USER_REQUESTED, "remove task"))
  }

  @Test
  fun `a user-requested exit with another description is a force-stop`() {
    assertTrue(isForceStop(ApplicationExitInfo.REASON_USER_REQUESTED, "stop com.example.app"))
  }

  @Test
  fun `a user-requested exit with no description is a force-stop`() {
    assertTrue(isForceStop(ApplicationExitInfo.REASON_USER_REQUESTED, null))
  }

  @Test
  fun `other exit reasons are not force-stops`() {
    assertFalse(isForceStop(ApplicationExitInfo.REASON_CRASH, null))
    assertFalse(isForceStop(ApplicationExitInfo.REASON_LOW_MEMORY, "stop com.example.app"))
  }
}
