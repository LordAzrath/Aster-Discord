package com.aster.floating

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.graphics.drawable.GradientDrawable

/** Error-only, fully themed UI. Successful actions are reflected in their owning screen. */
object CompanionFeedback {
    fun showError(activity: Activity, message: CharSequence) {
        val value = message.toString().trim()
        if (value.isEmpty() || activity.isFinishing || activity.isDestroyed) return
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            val dialog = AlertDialog.Builder(activity)
                .setTitle("Couldn't complete that")
                .setMessage(value)
                .setPositiveButton("Got it", null)
                .create()
            dialog.show()
            dialog.window?.setBackgroundDrawable(GradientDrawable().apply {
                setColor(Color.rgb(19, 31, 45))
                cornerRadius = 22f * activity.resources.displayMetrics.density
                setStroke(activity.resources.displayMetrics.density.toInt().coerceAtLeast(1), Color.rgb(88, 145, 177))
            })
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)?.setTextColor(Color.rgb(128, 200, 209))
        }
    }
}
