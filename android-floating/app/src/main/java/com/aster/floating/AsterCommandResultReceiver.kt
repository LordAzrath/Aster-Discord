package com.aster.floating

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

class AsterCommandResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra("command_id", -1)
        if (id < 0) return
        val bundle = intent.getBundleExtra("result")
        val output = if (bundle == null) {
            "Termux returned no result bundle. Check that Termux is version 0.109 or newer."
        } else {
            val stdout = bundle.getString("stdout").orEmpty()
            val stderr = bundle.getString("stderr").orEmpty()
            val exitCode = bundle.getInt("exitCode", -1)
            val error = bundle.getString("errmsg").orEmpty()
            buildString {
                append("Exit code: ").append(exitCode).append("\n")
                if (stdout.isNotBlank()) append(stdout)
                if (stderr.isNotBlank()) append("\n--- STDERR ---\n").append(stderr)
                if (error.isNotBlank()) append("\n--- TERMUX ERROR ---\n").append(error)
                if (isBlank()) append("(Command completed with no output.)")
            }
        }.takeLast(20000)
        val prefs = context.getSharedPreferences("aster_terminal", Context.MODE_PRIVATE)
        prefs.edit().putString("result_$id", output).putLong("result_time_$id", System.currentTimeMillis()).apply()
    }
}
