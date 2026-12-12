package com.aster.floating

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView

/** Branded in-app feedback surface; never falls back to Android's grey system Toast. */
object CompanionFeedback {
    private const val TAG = "aster_companion_feedback"
    private val handler = Handler(Looper.getMainLooper())

    fun show(activity: Activity, message: CharSequence, duration: Int = 0) {
        val value = message.toString().trim()
        if (value.isEmpty() || activity.isFinishing || activity.isDestroyed) return
        activity.runOnUiThread {
            val host = activity.findViewById<ViewGroup>(android.R.id.content) ?: return@runOnUiThread
            host.findViewWithTag<View>(TAG)?.let { old ->
                handler.removeCallbacksAndMessages(old)
                host.removeView(old)
            }
            val density = activity.resources.displayMetrics.density
            fun dp(v: Int) = (v * density).toInt()
            val surface = TextView(activity).apply {
                tag = TAG
                text = value
                textSize = 13f
                setTextColor(Color.rgb(239, 246, 252))
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                maxLines = 3
                ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(dp(18), dp(13), dp(18), dp(13))
                background = GradientDrawable().apply {
                    setColor(Color.rgb(23, 39, 56))
                    cornerRadius = dp(16).toFloat()
                    setStroke(dp(1), Color.rgb(88, 145, 177))
                }
                elevation = dp(10).toFloat()
                alpha = 0f
                translationY = dp(12).toFloat()
                contentDescription = value
            }
            val params = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            ).apply {
                leftMargin = dp(18)
                rightMargin = dp(18)
                bottomMargin = dp(84)
            }
            host.addView(surface, params)
            surface.animate().alpha(1f).translationY(0f).setDuration(160).start()
            val delay = if (duration == 1) 3400L else 2100L
            handler.postDelayed({
                if (surface.parent === host) {
                    surface.animate().alpha(0f).translationY(dp(10).toFloat()).setDuration(180)
                        .withEndAction { if (surface.parent === host) host.removeView(surface) }.start()
                }
            }, delay)
        }
    }
}
