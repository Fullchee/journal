package expo.modules.journalandroid

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

private const val BREAK_END_EXTRA = "breakEndMs"
private const val TICK_MS = 1_000L

/** The Break screen the Orca blocker puts over Orca: a countdown to the Break's end, and a way home. */
class BreakActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var remaining: TextView
  private var breakEndMs = 0L

  private val tick = object : Runnable {
    override fun run() {
      val left = breakEndMs - System.currentTimeMillis()

      if (left <= 0) return goHome()
      remaining.text = countdown(left)
      handler.postDelayed(this, TICK_MS)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    breakEndMs = intent.getLongExtra(BREAK_END_EXTRA, 0)
    remaining = TextView(this).apply {
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 64f)
      gravity = Gravity.CENTER
      setPadding(0, 0, 0, dp(48))
    }
    setContentView(layout())
  }

  // singleInstance: a later Break reuses this screen, which must count down to the new end.
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    breakEndMs = intent.getLongExtra(BREAK_END_EXTRA, 0)
  }

  override fun onResume() {
    super.onResume()
    handler.post(tick)
  }

  override fun onPause() {
    handler.removeCallbacks(tick)
    super.onPause()
  }

  // Back must not return to Orca; predictive back is off app-wide, so this still runs on Android 13+.
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    goHome()
  }

  private fun layout() = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER
    setBackgroundColor(Color.BLACK)
    setPadding(dp(32), dp(32), dp(32), dp(32))

    addView(TextView(context).apply {
      text = context.getString(R.string.break_screen_title)
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 32f)
      gravity = Gravity.CENTER
      setPadding(0, 0, 0, dp(16))
    })
    addView(remaining)
    addView(Button(context).apply {
      text = context.getString(R.string.break_screen_home)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
      layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(64))
      setOnClickListener { goHome() }
    })
  }

  private fun goHome() {
    startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    finish()
  }

  private fun dp(value: Int) =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

  companion object {
    fun intent(context: Context, breakEndMs: Long): Intent =
      Intent(context, BreakActivity::class.java)
        .putExtra(BREAK_END_EXTRA, breakEndMs)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
  }
}
