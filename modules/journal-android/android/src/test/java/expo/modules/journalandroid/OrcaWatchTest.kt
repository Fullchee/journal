package expo.modules.journalandroid

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val OWN = "dev.fullchee.journal"
private const val KEYBOARD = "com.example.keyboard"
private const val ACTIVITY = "com.example.MainActivity"

private fun watch() = OrcaWatch(OWN) { listOf(KEYBOARD) }

private fun OrcaWatch.open(packageName: String) = onWindow(packageName, ACTIVITY)

class OrcaWatchTest {
  @Test
  fun startsWhenOrcaComesToTheFrontAndStopsWhenAnotherAppReplacesIt() {
    val watch = watch()

    assertTrue(watch.open(ORCA_PACKAGE))
    assertTrue(watch.orcaInFront)
    assertFalse(watch.open(ORCA_PACKAGE))
    assertTrue(watch.open("com.example.mail"))
    assertFalse(watch.orcaInFront)
    assertFalse(watch.open("com.example.maps"))
  }

  @Test
  fun keepsOrcaInFrontUnderTheShadeAKeyboardADialogAndTheBreakScreen() {
    val watch = watch()
    watch.open(ORCA_PACKAGE)

    assertFalse(watch.open("com.android.systemui"))
    assertFalse(watch.onWindow(KEYBOARD, "android.inputmethodservice.SoftInputWindow"))
    assertFalse(watch.onWindow("com.example.mail", "android.app.Dialog"))
    assertFalse(watch.open(OWN))
    assertTrue(watch.orcaInFront)
  }

  @Test
  fun keepsPollingWhenAShareSheetOrPermissionPromptOpensAndClosesOverOrca() {
    val watch = watch()
    watch.open(ORCA_PACKAGE)

    assertFalse(watch.onWindow("com.google.android.intentresolver", "com.android.intentresolver.ChooserActivity"))
    assertFalse(watch.onWindow("com.google.android.permissioncontroller", "GrantPermissionsActivity"))
    // Orca sends no event when they close, so the watch must still think it is in front.
    assertTrue(watch.orcaInFront)
    assertTrue(watch.open("com.example.mail"))
  }

  @Test
  fun leavingOrcaLetsItsNextOpenStartAgain() {
    val watch = watch()
    watch.open(ORCA_PACKAGE)

    watch.leave()

    assertFalse(watch.orcaInFront)
    assertTrue(watch.open(ORCA_PACKAGE))
  }

  @Test
  fun findsTheServiceInTheEnabledAccessibilityList() {
    val cls = "expo.modules.journalandroid.OrcaBlockerService"

    assertTrue(accessibilityServiceEnabled("com.example.reader/.Reader:$OWN/$cls", OWN, cls))
    assertFalse(accessibilityServiceEnabled("com.example.reader/.Reader", OWN, cls))
    assertFalse(accessibilityServiceEnabled(null, OWN, cls))
    assertTrue(accessibilityServiceEnabled("${OWN.uppercase()}/$cls", OWN, cls))
  }
}
