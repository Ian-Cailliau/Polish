/*
 * The pen ink approach (claim the firmware pen while shown, release it the moment the view is not, keep the firmware's
 * ink and draw our own copy once the pen rests, follow the pen and not the palm, read the batched samples) is ported
 * from sn-canvas (CanvasView.kt, LiveInk.kt, TouchArbiter.kt, MotionSamples.kt), https://github.com/j-raghavan/sn-canvas
 * Copyright (c) 2026 JRaghavan. MIT License: see SN-CANVAS-LICENSE.txt in this folder.
 */
package com.polskisupernote.pad

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.DisplayMetrics
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowManager
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * The writing pad (`<PolskiInkPad>`, src/pad/InkPad.js). Only the pen writes: fingers and a resting palm never ink.
 *
 * Ink: while [active] and on screen, the view claims Supernote's firmware pen ([FirmwareInk]), so the stroke shows at
 * the speed of a note's own ink, limited to the pad's rectangle ([PadArea], or the whole window with
 * `inkArea="window"`). The view never redraws while the pen writes (a redraw would paint the panel over the ink of the
 * stroke being written); once the pen rests ([pauseMs]) it redraws once, from its own copy of every stroke, so the
 * writing stays when the firmware's overlay is wiped (it is as the pen is given back). Without the firmware service
 * the view draws each stroke itself as it comes in: slower, but it works.
 *
 * The strokes are captured here, from the pen's MotionEvents (with the batched samples between moves), and go to JS
 * once per pause ([Events.onInk]), never per sample.
 *
 * The pen goes back to the note (its own pen set back, ink on) the moment the view is not active or not on screen:
 * [active] false, the view or its window hidden (the panel closing), or the view detached.
 */
class InkPadView(
    context: Context,
    private val events: Events,
) : View(context) {
    /** What the view tells JS; the view manager sends each as an RN event. */
    interface Events {
        /** Whether firmware ink was claimed (false: the view draws the strokes itself, and [why] says why). */
        fun onReady(
            view: InkPadView,
            firmware: Boolean,
            why: String?,
        )

        /** The pen touched the pad; [strokesBefore] strokes were already in the buffer. */
        fun onPenDown(
            view: InkPadView,
            strokesBefore: Int,
        )

        fun onInk(
            view: InkPadView,
            ink: InkBatch,
        )
    }

    /** One point: view pixels, pressure 0..1, uptime ms. */
    class InkPoint(
        val x: Float,
        val y: Float,
        val p: Float,
        val time: Long,
    )

    class InkStroke(
        val downAt: Long,
    ) {
        val points = ArrayList<InkPoint>()
    }

    /** What onInk carries: the strokes since the last clear, the view's size, and timing for the diagnostics. */
    class InkBatch(
        val strokes: List<InkStroke>,
        val firstDownAt: Long,
        val density: Float,
        val widthPx: Int,
        val heightPx: Int,
        val reason: String,
        val firmware: Boolean,
        val penUpAt: Long,
        val emittedAt: Long,
    )

    private val density = resources.displayMetrics.density
    private val firmware = FirmwareInk(context, APP_NAME)

    private var active = false
    private var pauseMs = DEFAULT_PAUSE_MS
    private var penWidthPx = DEFAULT_PEN_WIDTH_DP * density
    private var inkArea = AREA_VIEW
    private var notePen: FirmwarePen? = null

    // Firmware ink is claimed and on in the pad.
    private var inking = false
    private var lastAreaKey: String? = null
    private var lastReady: String? = null

    private val strokes = ArrayList<InkStroke>()
    private var current: InkStroke? = null
    private var penId = NO_POINTER
    private var firstDownAt = 0L
    private var penUpAt = 0L

    // Our own copy of the ink, drawn as the points come in; shown live only without firmware ink.
    private var bitmap: Bitmap? = null
    private var bitmapCanvas: Canvas? = null
    private val paint =
        Paint().apply {
            color = Color.BLACK
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            strokeWidth = penWidthPx
            isAntiAlias = false
        }

    private val pause = Runnable { emitInk(REASON_PAUSE) }
    private val layoutListener = ViewTreeObserver.OnGlobalLayoutListener { if (inking) applyArea() }

    // ---- props and commands (UI thread) ----

    fun setActive(value: Boolean) {
        if (value == active) return
        active = value
        if (!value) endStroke(keep = true)
        syncPen()
    }

    fun setPauseMs(value: Int) {
        pauseMs = if (value > 0) value.toLong() else DEFAULT_PAUSE_MS
    }

    fun setPenWidth(dp: Float) {
        penWidthPx = (if (dp > 0f) dp else DEFAULT_PEN_WIDTH_DP) * density
        paint.strokeWidth = penWidthPx
        if (inking) firmware.setPen(FirmwarePen.pad(penWidthPx))
        redrawBitmap()
        invalidate()
    }

    fun setInkArea(value: String?) {
        val next = if (value == AREA_WINDOW) AREA_WINDOW else AREA_VIEW
        if (next == inkArea) return
        inkArea = next
        if (inking) {
            lastAreaKey = null
            firmware.setWritable(true)
            applyArea()
        }
    }

    internal fun setNotePen(pen: FirmwarePen?) {
        notePen = pen
    }

    /** Wipes the ink and the buffer. A stroke being written stays (writing on a result = write again: JS clears at onPenDown). */
    fun clear() {
        removeCallbacks(pause)
        strokes.clear()
        current?.let { firstDownAt = it.downAt }
        redrawBitmap()
        firmware.clearAll()
        invalidate()
    }

    /** Sends onInk now, if there are strokes. */
    fun flush() = emitInk(REASON_FLUSH)

    /** The view manager drops the view. */
    fun dispose() {
        removeCallbacks(pause)
        release(panelStillShown = isPanelShowing())
    }

    // ---- the pen: claimed while active and shown, given back the moment it is not ----

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        viewTreeObserver.addOnGlobalLayoutListener(layoutListener)
        syncPen()
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(pause)
        viewTreeObserver.removeOnGlobalLayoutListener(layoutListener)
        // The view goes while the panel may stay (another screen of the plugin): keep the pen off the rest of it.
        release(panelStillShown = isPanelShowing())
        super.onDetachedFromWindow()
    }

    // Closing the plugin hides the view before the note takes the pen back, so the pen is released right then.
    override fun onVisibilityChanged(
        changedView: View,
        visibility: Int,
    ) {
        super.onVisibilityChanged(changedView, visibility)
        syncPen()
    }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        syncPen()
    }

    // The firmware drops the pen whenever another window takes focus, so it is claimed again on every return.
    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        super.onWindowFocusChanged(hasWindowFocus)
        if (hasWindowFocus) syncPen()
    }

    private fun isPanelShowing(): Boolean = isAttachedToWindow && windowVisibility == VISIBLE && hasWindowFocus()

    private fun syncPen() {
        if (!isAttachedToWindow) return
        val shown = isShown && windowVisibility == VISIBLE
        if (active && shown) {
            claim()
            // The note turns ink off over the whole screen as the plugin's panel opens, which can land after this claim
            // (the pad is the first screen of the panel): claim again once the panel has settled.
            removeCallbacks(reassertLater)
            for (ms in REASSERT_AFTER_MS) postDelayed(reassertLater, ms)
        } else {
            removeCallbacks(reassertLater)
            release(panelStillShown = shown)
        }
    }

    private val reassertLater = Runnable { reassert(force = true) }
    private var lastAssertAt = 0L

    /**
     * Turns the firmware ink back on in the pad without wiping it: the pen claimed again, ink on, the pad's area sent
     * again. Cheap binder calls; done as the pen comes near (hover) or lands, at most every [REASSERT_MIN_MS], so ink
     * the note switched off after our claim comes back before the stroke.
     */
    private fun reassert(force: Boolean = false) {
        if (!active || !isAttachedToWindow || !(isShown && windowVisibility == VISIBLE)) return
        val now = SystemClock.uptimeMillis()
        if (!force && now - lastAssertAt < REASSERT_MIN_MS) return
        lastAssertAt = now
        if (!inking) {
            claim()
            return
        }
        if (!firmware.setup(FirmwarePen.pad(penWidthPx))) return
        firmware.setWritable(true)
        lastAreaKey = null
        applyArea()
    }

    // The pen comes near the pad (EMR hover): make sure the firmware will ink before it lands.
    override fun onHoverEvent(event: MotionEvent): Boolean {
        if (active && event.getToolType(0) == MotionEvent.TOOL_TYPE_STYLUS &&
            (event.actionMasked == MotionEvent.ACTION_HOVER_ENTER || event.actionMasked == MotionEvent.ACTION_HOVER_MOVE)
        ) {
            reassert()
            return true
        }
        return super.onHoverEvent(event)
    }

    private fun claim() {
        val ok = firmware.setup(FirmwarePen.pad(penWidthPx))
        inking = ok
        if (ok) {
            firmware.setWritable(true)
            lastAreaKey = null
            applyArea()
            // Whatever the pen inked before (outside the pad, or a previous claim) goes; our own copy shows the strokes.
            firmware.clearAll()
            invalidate()
        }
        Log.i(TAG, "pad ink: ${if (ok) "firmware ($inkArea)" else "software (no firmware ink service)"}")
        ready(ok, if (ok) null else WHY_NO_SERVICE)
    }

    private fun release(panelStillShown: Boolean) {
        removeCallbacks(pause)
        removeCallbacks(reassertLater)
        if (firmware.claimed) {
            firmware.teardown(notePen, if (panelStillShown) wholeScreenArea() else null)
            Log.i(TAG, "pad ink released: pen back to the note (note pen: ${notePen ?: "unknown"}, panel still shown: $panelStillShown)")
            // The overlay was wiped: our own copy shows the strokes from now on.
            invalidate()
        }
        inking = false
        lastAreaKey = null
    }

    private fun ready(
        firmwareInk: Boolean,
        why: String?,
    ) {
        val key = "$firmwareInk:$why"
        if (key == lastReady) return
        lastReady = key
        events.onReady(this, firmwareInk, why)
    }

    /**
     * Sends where the firmware may ink, only when it changed: the pad's rectangle (default: the bands around it are
     * disabled areas), or the whole window ("window": sn-canvas's way, the "ink on" sentinel alone, already sent by
     * [claim] and [setInkArea]).
     */
    private fun applyArea() {
        if (!inking) return
        if (inkArea == AREA_WINDOW) {
            lastAreaKey = AREA_WINDOW
            return
        }
        if (width == 0 || height == 0) return
        val at = IntArray(2)
        getLocationOnScreen(at)
        val (w, h, rotation) = screen()
        val areas = PadArea.around(intArrayOf(at[0], at[1], at[0] + width, at[1] + height), w, h, rotation)
        val key = PadArea.key(areas)
        if (key == lastAreaKey) return
        lastAreaKey = key
        firmware.setDisabledAreas(areas)
        Log.i(TAG, "pad ink area: $key (screen ${w}x$h, rotation $rotation)")
    }

    private fun wholeScreenArea(): IntArray {
        val (w, h, rotation) = screen()
        return PadArea.whole(w, h, rotation)
    }

    /** The screen's size in the current orientation, and the rotation. */
    @Suppress("DEPRECATION")
    private fun screen(): Triple<Int, Int, Int> {
        val metrics = DisplayMetrics()
        val display = display ?: (context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager)?.defaultDisplay
        if (display == null) {
            val m = resources.displayMetrics
            return Triple(m.widthPixels, m.heightPixels, PadArea.ROTATION_0)
        }
        display.getRealMetrics(metrics)
        return Triple(metrics.widthPixels, metrics.heightPixels, display.rotation)
    }

    // ---- capture: the pen only ----

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!active) return false
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                val index = event.actionIndex
                if (penId == NO_POINTER && event.getToolType(index) == MotionEvent.TOOL_TYPE_STYLUS) {
                    reassert()
                    startStroke(event, index)
                }
            }
            MotionEvent.ACTION_MOVE -> if (penId != NO_POINTER) addSamples(event)
            MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_UP ->
                if (penId != NO_POINTER && event.getPointerId(event.actionIndex) == penId) {
                    addSamples(event)
                    endStroke(keep = true)
                }
            // The system took the stream away: the stroke is kept as drawn.
            MotionEvent.ACTION_CANCEL -> if (penId != NO_POINTER) endStroke(keep = true)
        }
        // Every touch is taken, so a palm landing first does not send the pen's stream elsewhere; fingers ink nothing.
        return true
    }

    private fun startStroke(
        event: MotionEvent,
        index: Int,
    ) {
        removeCallbacks(pause)
        parent?.requestDisallowInterceptTouchEvent(true)
        penId = event.getPointerId(index)
        val downAt = event.eventTime
        if (strokes.isEmpty()) firstDownAt = downAt
        val stroke = InkStroke(downAt)
        current = stroke
        add(stroke, event.getX(index), event.getY(index), event.getPressure(index), downAt)
        events.onPenDown(this, strokes.size)
    }

    /** The pen's batched positions since the previous event, oldest first, then the current one. */
    private fun addSamples(event: MotionEvent) {
        val stroke = current ?: return
        val index = event.findPointerIndex(penId)
        if (index < 0) return
        for (h in 0 until event.historySize) {
            add(stroke, event.getHistoricalX(index, h), event.getHistoricalY(index, h), event.getHistoricalPressure(index, h), event.getHistoricalEventTime(h))
        }
        add(stroke, event.getX(index), event.getY(index), event.getPressure(index), event.eventTime)
    }

    private fun add(
        stroke: InkStroke,
        x: Float,
        y: Float,
        pressure: Float,
        time: Long,
    ) {
        val last = stroke.points.lastOrNull()
        if (last != null && hypot(x - last.x, y - last.y) < MIN_STEP_PX) return
        val point = InkPoint(x, y, pressure.coerceIn(0f, 1f), time)
        stroke.points.add(point)
        drawSegment(last, point)
    }

    private fun endStroke(keep: Boolean) {
        val stroke = current ?: return
        current = null
        penId = NO_POINTER
        if (keep && stroke.points.isNotEmpty()) strokes.add(stroke)
        penUpAt = System.currentTimeMillis()
        removeCallbacks(pause)
        if (active) postDelayed(pause, pauseMs)
    }

    private fun emitInk(reason: String) {
        removeCallbacks(pause)
        if (strokes.isEmpty()) return
        // The pen rests: draw our own copy under the firmware ink, so the writing stays when the overlay is wiped.
        if (inking) invalidate()
        val batch =
            InkBatch(
                strokes = strokes.toList(),
                firstDownAt = firstDownAt,
                density = density,
                widthPx = width,
                heightPx = height,
                reason = reason,
                firmware = inking,
                penUpAt = penUpAt,
                emittedAt = System.currentTimeMillis(),
            )
        events.onInk(this, batch)
    }

    // ---- our own copy of the ink ----

    override fun onSizeChanged(
        w: Int,
        h: Int,
        oldw: Int,
        oldh: Int,
    ) {
        super.onSizeChanged(w, h, oldw, oldh)
        bitmap?.recycle()
        bitmap = null
        bitmapCanvas = null
        if (w > 0 && h > 0) {
            val next = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            bitmap = next
            bitmapCanvas = Canvas(next)
            redrawBitmap()
        }
        if (inking) applyArea()
    }

    private fun redrawBitmap() {
        val canvas = bitmapCanvas ?: return
        bitmap?.eraseColor(Color.TRANSPARENT)
        for (stroke in strokes) drawStroke(canvas, stroke)
        current?.let { drawStroke(canvas, it) }
    }

    private fun drawStroke(
        canvas: Canvas,
        stroke: InkStroke,
    ) {
        var last: InkPoint? = null
        for (point in stroke.points) {
            drawOn(canvas, last, point)
            last = point
        }
    }

    /** Adds one segment to our copy; without firmware ink, shows it at once (only the segment's box is redrawn). */
    @Suppress("DEPRECATION")
    private fun drawSegment(
        from: InkPoint?,
        to: InkPoint,
    ) {
        val canvas = bitmapCanvas ?: return
        drawOn(canvas, from, to)
        if (inking) return
        val pad = penWidthPx + 2f
        val x0 = from?.x ?: to.x
        val y0 = from?.y ?: to.y
        invalidate(
            (min(x0, to.x) - pad).toInt(),
            (min(y0, to.y) - pad).toInt(),
            (max(x0, to.x) + pad).toInt() + 1,
            (max(y0, to.y) + pad).toInt() + 1,
        )
    }

    private fun drawOn(
        canvas: Canvas,
        from: InkPoint?,
        to: InkPoint,
    ) {
        if (from == null) canvas.drawPoint(to.x, to.y, paint) else canvas.drawLine(from.x, from.y, to.x, to.y, paint)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        bitmap?.let { canvas.drawBitmap(it, 0f, 0f, null) }
    }

    companion object {
        private val REASSERT_AFTER_MS = longArrayOf(250L, 800L, 2000L)
        private const val REASSERT_MIN_MS = 400L
        const val TAG = "PolskiInkPad"
        const val APP_NAME = "PolskiPad"
        const val AREA_VIEW = "view"
        const val AREA_WINDOW = "window"
        const val REASON_PAUSE = "pause"
        const val REASON_FLUSH = "flush"
        const val WHY_NO_SERVICE = "no firmware ink service: the pad draws the strokes itself"
        private const val DEFAULT_PAUSE_MS = 1200L
        private const val DEFAULT_PEN_WIDTH_DP = 3f
        private const val NO_POINTER = -1

        // Samples closer than this (px) to the previous one add nothing.
        private const val MIN_STEP_PX = 0.5f
    }
}
