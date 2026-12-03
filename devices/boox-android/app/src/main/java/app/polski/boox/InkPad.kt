package app.polski.boox

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.MotionEvent
import android.view.View
import kotlin.math.max

/** One pen sample in pad pixels; [t] in milliseconds (only differences matter). */
class InkPoint(val x: Float, val y: Float, val t: Long)

/** What a pad reports to its controller (always on the main thread). */
interface PadListener {
    fun onPenDown()
    fun onStroke(points: List<InkPoint>)
}

/** A writing pad: the Onyx raw-drawing pad on a Boox, a plain canvas elsewhere. */
interface InkPad {
    val view: View
    val strokes: List<List<InkPoint>>
    fun clear()
    fun pause()
    fun resume()
    fun release()
}

internal fun inkPaint(widthPx: Float) = Paint().apply {
    color = Color.BLACK
    style = Paint.Style.STROKE
    strokeWidth = widthPx
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
    isAntiAlias = false // black only: grey edges dither on e-ink
}

internal fun framePaint(widthPx: Float) = Paint().apply {
    color = Color.BLACK
    style = Paint.Style.STROKE
    strokeWidth = widthPx
}

internal fun drawStroke(canvas: Canvas, stroke: List<InkPoint>, paint: Paint) {
    if (stroke.isEmpty()) return
    if (stroke.size == 1) {
        canvas.drawPoint(stroke[0].x, stroke[0].y, paint)
        return
    }
    val path = Path()
    path.moveTo(stroke[0].x, stroke[0].y)
    for (i in 1 until stroke.size) path.lineTo(stroke[i].x, stroke[i].y)
    canvas.drawPath(path, paint)
}

internal fun drawFrame(canvas: Canvas, w: Int, h: Int, paint: Paint) {
    val inset = paint.strokeWidth / 2f
    canvas.drawRect(inset, inset, w - inset, h - inset, paint)
}

/**
 * Fallback pad for devices without the Onyx SDK (phones, emulator, or if TouchHelper fails):
 * an ordinary view that draws touch input into a bitmap. Once a stylus has been seen, finger
 * touches are ignored (palm rejection).
 */
@SuppressLint("ViewConstructor")
class CanvasPad(context: Context, private val listener: PadListener) : View(context), InkPad {
    override val view: View get() = this
    private val done = mutableListOf<List<InkPoint>>()
    override val strokes: List<List<InkPoint>> get() = done

    private val density = resources.displayMetrics.density
    private val paint = inkPaint(2.5f * density)
    private val frame = framePaint(max(2f, 1.5f * density))
    private var bitmap: Bitmap? = null
    private var bitmapCanvas: Canvas? = null
    private var current: MutableList<InkPoint>? = null
    private val livePath = Path()
    private var sawStylus = false
    private var inputOn = true

    init {
        setBackgroundColor(Color.WHITE)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        bitmap?.recycle()
        val b = Bitmap.createBitmap(max(w, 1), max(h, 1), Bitmap.Config.ARGB_8888)
        bitmap = b
        bitmapCanvas = Canvas(b).also { c ->
            c.drawColor(Color.WHITE)
            for (s in done) drawStroke(c, s, paint)
        }
    }

    override fun onDraw(canvas: Canvas) {
        bitmap?.let { canvas.drawBitmap(it, 0f, 0f, null) }
        canvas.drawPath(livePath, paint)
        drawFrame(canvas, width, height, frame)
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!inputOn) return true
        val tool = event.getToolType(0)
        if (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER) sawStylus = true
        if (sawStylus && tool == MotionEvent.TOOL_TYPE_FINGER) return true
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                parent?.requestDisallowInterceptTouchEvent(true)
                listener.onPenDown()
                current = mutableListOf()
                livePath.reset()
                livePath.moveTo(event.x, event.y)
                add(event.x, event.y, event.eventTime)
            }
            MotionEvent.ACTION_MOVE -> {
                for (i in 0 until event.historySize) {
                    add(event.getHistoricalX(i), event.getHistoricalY(i), event.getHistoricalEventTime(i))
                }
                add(event.x, event.y, event.eventTime)
            }
            MotionEvent.ACTION_UP -> {
                add(event.x, event.y, event.eventTime)
                finishStroke()
            }
            MotionEvent.ACTION_CANCEL -> finishStroke()
            else -> return true
        }
        invalidate()
        return true
    }

    private fun add(x: Float, y: Float, t: Long) {
        val stroke = current ?: return
        stroke.add(InkPoint(x, y, t))
        if (stroke.size > 1) livePath.lineTo(x, y)
    }

    private fun finishStroke() {
        val stroke = current ?: return
        current = null
        livePath.reset()
        if (stroke.isEmpty()) return
        done.add(stroke)
        bitmapCanvas?.let { drawStroke(it, stroke, paint) }
        listener.onStroke(stroke)
    }

    override fun clear() {
        done.clear()
        current = null
        livePath.reset()
        bitmapCanvas?.drawColor(Color.WHITE)
        invalidate()
    }

    override fun pause() {
        inputOn = false
    }

    override fun resume() {
        inputOn = true
    }

    override fun release() {
        inputOn = false
        bitmap?.recycle()
        bitmap = null
        bitmapCanvas = null
    }
}
