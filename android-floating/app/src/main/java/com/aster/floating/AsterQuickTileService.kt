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
            subtitle = if (TermuxBridge.hasPermission(this@AsterQuickTileService)) "Tap to start" else "Permission needed"
            state = Tile.STATE_INACTIVE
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
        val ok = TermuxBridge.run(this, "start")
        Toast.makeText(this, if (ok) "Aster start requested." else "Could not contact Termux. Check its setup.", Toast.LENGTH_LONG).show()
        qsTile?.apply {
            label = "Aster"
            subtitle = if (ok) "Start requested" else "Check setup"
            state = if (ok) Tile.STATE_ACTIVE else Tile.STATE_UNAVAILABLE
            updateTile()
        }
    }
}
