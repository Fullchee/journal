package expo.modules.journalandroid

// Windows that open over Orca without leaving it: the notification shade and the keyboard.
private val OVERLAYS = setOf("com.android.systemui", "com.google.android.inputmethod.latin", "com.samsung.android.honeyboard")

/** Follows window changes to tell when Orca comes to the front and when another app replaces it. */
class OrcaWatch(private val ownPackage: String) {
  var orcaInFront = false
    private set

  /** True when Orca's front state flipped, so the poll starts or stops. */
  fun onWindow(packageName: String): Boolean {
    // The app's own Break screen covers Orca on purpose; the shade and keyboard only overlay it.
    if (packageName == ownPackage || packageName in OVERLAYS) return false
    val inFront = packageName == ORCA_PACKAGE

    if (inFront == orcaInFront) return false
    orcaInFront = inFront

    return true
  }

  fun leave() {
    orcaInFront = false
  }
}

/** Reads Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, a `:`-separated list of `package/class` names. */
fun accessibilityServiceEnabled(setting: String?, packageName: String, className: String): Boolean =
  setting.orEmpty().split(':').any { it.equals("$packageName/$className", ignoreCase = true) }
