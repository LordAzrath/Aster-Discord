package com.aster.floating

import android.content.Intent
import android.graphics.drawable.Icon
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast

class AsterQuickTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            label = "Aster"
            val controls = getSharedPreferences("aster_controls", MODE_PRIVATE)
            val verified = controls.getString("verified_state", "unknown")
            val checkedAt = controls.getLong("verified_at", 0L)
            val fresh = checkedAt > 0L && System.currentTimeMillis() - checkedAt < 90000L
            val pending = controls.getBoolean("command_pending", false) && System.currentTimeMillis() - controls.getLong("pending_since", 0L) < 900000L
            val pendingOperation = controls.getString("pending_operation", "command")
            subtitle = when {
                pending -> "Working: " + pendingOperation
                !TermuxBridge.hasPermission(this@AsterQuickTileService) -> "Permission needed"
                !fresh -> "State unknown · tap to check"
                verified == "running" -> "Running · tap to stop"
                verified == "stopped" -> "Stopped · tap to start"
                else -> "State unknown · tap to check"
            }
            state = if (fresh && verified == "running") Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        if (!TermuxBridge.hasPermission(this)) {
            Toast.makeText(this, "Open Aster Companion and grant Termux command permission first.", Toast.LENGTH_LONG).show()
            TermuxBridge.openCompanionForPermission(this)
            return
        }
        val controls = getSharedPreferences("aster_controls", MODE_PRIVATE)
        val verified = controls.getString("verified_state", "unknown")
        val checkedAt = controls.getLong("verified_at", 0L)
        val fresh = checkedAt > 0L && System.currentTimeMillis() - checkedAt < 90000L
        val pending = controls.getBoolean("command_pending", false) && System.currentTimeMillis() - controls.getLong("pending_since", 0L) < 900000L
        if (pending) {
            Toast.makeText(this, "Aster is already processing a Termux command.", Toast.LENGTH_LONG).show()
            return
        }
        if (!fresh || verified == "unknown") {
            val check = TermuxBridge.run(this, "status", "tile")
            Toast.makeText(this, when { check != null -> "Checking Aster status. Try the tile again shortly."; TermuxBridge.isCommandBusy(this) -> "Another Termux operation is still running."; else -> "Could not check Aster status. Open Companion." }, Toast.LENGTH_LONG).show()
            qsTile?.apply { subtitle = "Checking status"; state = Tile.STATE_INACTIVE; updateTile() }
            return
        }
        val operation = if (verified == "running") "stop" else "start"
        val requestId = TermuxBridge.run(this, operation, "tile")
        Toast.makeText(this, when { requestId != null -> "Aster $operation sent. Status will be verified after completion."; TermuxBridge.isCommandBusy(this) -> "Another Termux operation is still running."; else -> "Could not contact Termux. Check its setup." }, Toast.LENGTH_LONG).show()
        qsTile?.apply {
            label = "Aster"
            subtitle = if (requestId != null) "Command sent · verifying" else "Check setup"
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }
}
