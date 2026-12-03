package app.polski.boox

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.util.Log
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import com.onyx.android.sdk.data.note.TouchPoint
import com.onyx.android.sdk.pen.RawInputCallback
import com.onyx.android.sdk.pen.TouchHelper
import com.onyx.android.sdk.pen.data.TouchPointList
import kotlin.math.max

/**
 * The Boox writing pad: Onyx `TouchHelper` raw drawing over a SurfaceView (as Onyx's pen demo
 * and Notable do). The firmware draws the ink itself in its fast mode while the app receives the
 * points of each stroke; the strokes are also painted into the surface so they stay when raw
 * drawing is switched off and on (clear, pause, resume).
 *
 * If the SDK fails on this device, [onFailed] is called and the controller swaps in [CanvasPad].
 */
@SuppressLint("ViewConstructor")
class OnyxPad(
    context: Context,
    private val listener: PadListener,
    private val onFailed: () -> Unit,
) : SurfaceView(context), InkPad, SurfaceHolder.Callback {
    override val view: View get() = this
    private val done = mutableListOf<List<InkPoint>>()
    override val strokes: List<List<InkPoint>> get() = done

    private val density = resources.displayMetrics.density
    private val strokePx = 2.5f * density
    private val paint = inkPaint(strokePx)
    private val frame = framePaint(max(2f, 1.5f * density))
    private var helper: TouchHelper? = null
    private var wanted = true // raw drawing should be on (false while the activity is paused)

    private val callback = object : RawInputCallback() {
        override fun onBeginRawDrawing(b: Boolean, p: TouchPoint?) {
            post { listener.onPenDown() }
        }

        override fun onEndRawDrawing(b: Boolean, p: TouchPoint?) {}

        override fun onRawDrawingTouchPointMoveReceived(p: TouchPoint?) {}

        override fun onRawDrawingTouchPointListReceived(list: TouchPointList?) {
            val points = list?.points ?: return
            if (points.isEmpty()) return
            val stroke = points.map { InkPoint(it.x, it.y, it.timestamp) }
            post {
                done.add(stroke)
                listener.onStroke(stroke)
            }
        }

        override fun onBeginRawErasing(b: Boolean, p: TouchPoint?) {}

        override fun onEndRawErasing(b: Boolean, p: TouchPoint?) {}

        override fun onRawErasingTouchPointMoveReceived(p: TouchPoint?) {}

        // The pen's eraser end (or button) wipes the pad.
        override fun onRawErasingTouchPointListReceived(list: TouchPointList?) {
            post { clear() }
        }
    }

    init {
        holder.addCallback(this)
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        paintSurface()
        try {
            val h = TouchHelper.create(this, callback)
            helper = h
            h.setLimitRect(mutableListOf(Rect(0, 0, width, height)))
            h.setExcludeRect(mutableListOf<Rect>())
            h.openRawDrawing()
            Eink.handwritingMode(this)
            if (wanted) startDrawing(h)
        } catch (t: Throwable) {
            Log.w(TAG, "TouchHelper failed, falling back to the canvas pad: ${t.message}")
            helper = null
            onFailed()
        }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {}

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        closeHelper()
    }

    /** Raw drawing on; the pen style again after it (enabling resets the pen defaults). */
    private fun startDrawing(h: TouchHelper) {
        h.setRawDrawingEnabled(true)
        h.setStrokeStyle(TouchHelper.STROKE_STYLE_PENCIL)
        h.setStrokeWidth(strokePx)
        h.setStrokeColor(Color.BLACK)
    }

    /** White, the frame and the strokes so far, posted while raw drawing is off. */
    private fun paintSurface() {
        val c: Canvas = (try { holder.lockCanvas() } catch (e: Exception) { null }) ?: return
        try {
            c.drawColor(Color.WHITE)
            for (s in done) drawStroke(c, s, paint)
            drawFrame(c, width, height, frame)
        } finally {
            try {
                holder.unlockCanvasAndPost(c)
            } catch (e: Exception) {
                Log.w(TAG, "surface released while drawing: ${e.message}")
            }
        }
    }

    // Finger touches on the pad do nothing, and must not reach the page underneath.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean = true

    override fun clear() {
        done.clear()
        val h = helper
        guard("clear") { h?.setRawDrawingEnabled(false) }
        paintSurface()
        if (h != null && wanted) guard("clear") { startDrawing(h) }
    }

    override fun pause() {
        wanted = false
        guard("pause") { helper?.setRawDrawingEnabled(false) }
    }

    override fun resume() {
        wanted = true
        val h = helper ?: return
        paintSurface()
        guard("resume") { startDrawing(h) }
    }

    override fun release() {
        wanted = false
        closeHelper()
        Eink.resetMode(this)
        holder.removeCallback(this)
    }

    private fun closeHelper() {
        val h = helper ?: return
        helper = null
        guard("close") {
            h.setRawDrawingEnabled(false)
            h.closeRawDrawing()
        }
    }

    private inline fun guard(what: String, block: () -> Unit) {
        try {
            block()
        } catch (t: Throwable) {
            Log.w(TAG, "$what: ${t.message}")
        }
    }

    private companion object {
        const val TAG = "PolskiOnyxPad"
    }
}
