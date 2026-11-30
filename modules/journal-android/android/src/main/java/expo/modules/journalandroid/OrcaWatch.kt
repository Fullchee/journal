package expo.modules.journalandroid

// Orca's Android package name, not yet confirmed on the phone: check Settings > Apps > Orca > App info.
const val ORCA_PACKAGE = "com.orca.app"

// System windows that open over Orca without leaving it: the notification shade, system dialogs, the share sheet and
// permission prompts. Orca often sends no event when they close, so counting them as a switch would stop the poll.
private val OVERLAYS = setOf(
  "android",
  "com.android.systemui",
  "com.android.intentresolver",
  "com.google.android.intentresolver",
  "com.android.permissioncontroller",
  "com.google.android.permissioncontroller",
)

/**
 * Follows window changes to tell when Orca comes to the front and when another full-screen app replaces it. The app's
 * own Break screen covers Orca on purpose, and keyboards and dialogs float over it, so none of them count.
 */
class OrcaWatch(
  private val ownPackage: String,
  /** The installed keyboards' packages, read on each window change so a newly added keyboard counts too. */
  private val keyboards: () -> Collection<String>,
) {
  var orcaInFront = false
    private set

  /** True when Orca's front state flipped, so the poll starts or stops. */
  fun onWindow(packageName: String, className: String): Boolean {
    if (!isFullScreenApp(packageName, className)) return false
    val inFront = packageName == ORCA_PACKAGE

    if (inFront == orcaInFront) return false
    orcaInFront = inFront

    return true
  }

  // Another app's dialog over Orca, such as a sign-in or rating prompt, is a Dialog class rather than an Activity.
  private fun isFullScreenApp(packageName: String, className: String) =
    packageName != ownPackage &&
      packageName !in OVERLAYS &&
      packageName !in keyboards() &&
      !className.endsWith("Dialog")

  fun leave() {
    orcaInFront = false
  }
}

/** Reads Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, a `:`-separated list of `package/class` names. */
fun accessibilityServiceEnabled(setting: String?, packageName: String, className: String): Boolean =
  setting.orEmpty().split(':').any { it.equals("$packageName/$className", ignoreCase = true) }
