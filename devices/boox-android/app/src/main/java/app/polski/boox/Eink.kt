package app.polski.boox

import android.os.Build
import android.util.Log
import android.view.View
import com.onyx.android.sdk.api.device.epd.EpdController
import com.onyx.android.sdk.api.device.epd.UpdateMode

/**
 * Onyx (Boox) detection and e-ink refresh hints. Every SDK call is guarded: the Onyx library is
 * unreliable across firmware versions, and on other devices it must never be reached.
 */
object Eink {
    private const val TAG = "PolskiEink"

    /** An Onyx device with the pen SDK classes present (the check Notable uses). */
    val isOnyx: Boolean by lazy {
        val onyx = "ONYX".equals(Build.MANUFACTURER, ignoreCase = true) ||
            "ONYX".equals(Build.BRAND, ignoreCase = true)
        onyx && try {
            Class.forName("com.onyx.android.sdk.pen.TouchHelper")
            true
        } catch (t: Throwable) {
            false
        }
    }

    /** The writing pad's view: handwriting repaint mode, REGAL where that is missing (as Notable). */
    fun handwritingMode(view: View) {
        if (!isOnyx) return
        if (!setMode(view, UpdateMode.HAND_WRITING_REPAINT_MODE)) setMode(view, UpdateMode.REGAL)
        safe("enablePost") { EpdController.enablePost(1) }
    }

    /** Gives the view back to the system's refresh mode. */
    fun resetMode(view: View) {
        if (!isOnyx) return
        safe("resetViewUpdateMode") { EpdController.resetViewUpdateMode(view) }
    }

    /** One full, clean redraw of the screen (clears ghosting). */
    fun fullRefresh() {
        if (!isOnyx) return
        safe("repaintEveryThing") { EpdController.repaintEveryThing(UpdateMode.REGAL_PLUS) }
    }

    private fun setMode(view: View, mode: UpdateMode): Boolean = try {
        EpdController.setViewDefaultUpdateMode(view, mode)
        true
    } catch (t: Throwable) {
        Log.d(TAG, "update mode $mode not supported: ${t.message}")
        false
    }

    private inline fun safe(what: String, block: () -> Unit) {
        try {
            block()
        } catch (t: Throwable) {
            Log.w(TAG, "$what failed: ${t.message}")
        }
    }
}
