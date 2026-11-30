package expo.modules.journalandroid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val OWN = "dev.fullchee.journal"

class OrcaWatchTest {
  @Test
  fun startsWhenOrcaComesToTheFrontAndStopsWhenAnotherAppReplacesIt() {
    val watch = OrcaWatch(OWN)

    assertTrue(watch.onWindow(ORCA_PACKAGE))
    assertTrue(watch.orcaInFront)
    assertFalse(watch.onWindow(ORCA_PACKAGE))
    assertTrue(watch.onWindow("com.example.mail"))
    assertFalse(watch.orcaInFront)
    assertFalse(watch.onWindow("com.example.maps"))
  }

  @Test
  fun keepsOrcaInFrontUnderTheShadeTheKeyboardAndTheBreakScreen() {
    val watch = OrcaWatch(OWN)
    watch.onWindow(ORCA_PACKAGE)

    assertFalse(watch.onWindow("com.android.systemui"))
    assertFalse(watch.onWindow("com.google.android.inputmethod.latin"))
    assertFalse(watch.onWindow(OWN))
    assertTrue(watch.orcaInFront)
  }

  @Test
  fun leavingOrcaLetsItsNextOpenStartAgain() {
    val watch = OrcaWatch(OWN)
    watch.onWindow(ORCA_PACKAGE)

    watch.leave()

    assertFalse(watch.orcaInFront)
    assertTrue(watch.onWindow(ORCA_PACKAGE))
  }

  @Test
  fun findsTheServiceInTheEnabledAccessibilityList() {
    val cls = "expo.modules.journalandroid.OrcaBlockerService"

    assertTrue(accessibilityServiceEnabled("com.example.reader/.Reader:$OWN/$cls", OWN, cls))
    assertFalse(accessibilityServiceEnabled("com.example.reader/.Reader", OWN, cls))
    assertFalse(accessibilityServiceEnabled(null, OWN, cls))
    assertEquals(true, accessibilityServiceEnabled("${OWN.uppercase()}/$cls", OWN, cls))
  }
}
