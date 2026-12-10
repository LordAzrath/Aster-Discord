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
            val last = getSharedPreferences("aster_controls", MODE_PRIVATE).getString("last_operation", "stop")
            subtitle = if (!TermuxBridge.hasPermission(this@AsterQuickTileService)) "Permission needed" else if (last == "start" || last == "restart") "Tap to stop" else "Tap to start"
            state = if (last == "start" || last == "restart") Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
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
        val last = getSharedPreferences("aster_controls", MODE_PRIVATE).getString("last_operation", "stop")
        val operation = if (last == "start" || last == "restart") "stop" else "start"
        val requestId = TermuxBridge.run(this, operation, "tile")
        Toast.makeText(this, if (requestId != null) "Aster $operation sent to Termux. Waiting for result." else "Could not contact Termux. Check its setup.", Toast.LENGTH_LONG).show()
        qsTile?.apply {
            label = "Aster"
            subtitle = if (requestId != null) "Command sent" else "Check setup"
            state = if (requestId != null) Tile.STATE_ACTIVE else Tile.STATE_UNAVAILABLE
            updateTile()
        }
    }
}
