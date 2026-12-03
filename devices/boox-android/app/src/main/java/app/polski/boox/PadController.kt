package app.polski.boox

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The native writing pad over the web app's answer box: places the pad (and its two buttons),
 * recognises the ink after a pause or on "Gotowe", and reports to the page through [emit].
 * Main thread only.
 */
class PadController(
    private val activity: Activity,
    private val root: FrameLayout,
    private val recognizer: InkRecognizer,
    private val emit: (type: String, data: JSONObject) -> Unit,
) : PadListener {
    private val handler = Handler(Looper.getMainLooper())
    private var pad: InkPad? = null
    private var bar: LinearLayout? = null
    private var placed = IntArray(4) // x, y, w, h in screen pixels
    private var dpr = 1f
    private var lang = "pl"
    private var pauseMs = DEFAULT_PAUSE_MS
    private var preContext = ""
    private var engineChoice = "auto"
    private var refreshOnClose = false
    private var activityPaused = false
    private var seq = 0 // newest recognition request; older answers are dropped
    private val autoRecognize = Runnable { recognize(final = false) }

    val isOpen: Boolean get() = pad != null

    /** "onyx" or "canvas": the pad in use, or the one that would be used. */
    val engine: String
        get() = when (pad) {
            is OnyxPad -> "onyx"
            is CanvasPad -> "canvas"
            else -> if (Eink.isOnyx) "onyx" else "canvas"
        }

    /**
     * Opens the pad over [rectJson] = {x, y, w, h, dpr} (CSS pixels of the page, as from
     * getBoundingClientRect, and window.devicePixelRatio). Options: buttons (true), pauseMs (900;
     * 0 = only on Gotowe), preContext (""), keep (false: start empty), engine ("auto" | "canvas"),
     * refreshOnClose (false).
     */
    fun open(rectJson: String, language: String, optsJson: String) {
        val r = JSONObject(rectJson)
        val o = if (optsJson.isBlank()) JSONObject() else JSONObject(optsJson)
        val density = activity.resources.displayMetrics.density
        dpr = r.optDouble("dpr", density.toDouble()).toFloat().takeIf { it > 0f } ?: density
        val x = (r.optDouble("x", 0.0) * dpr).roundToInt()
        val y = (r.optDouble("y", 0.0) * dpr).roundToInt()
        val w = max((r.optDouble("w", 0.0) * dpr).roundToInt(), MIN_SIDE_PX)
        val h = max((r.optDouble("h", 0.0) * dpr).roundToInt(), MIN_SIDE_PX)
        lang = language.ifBlank { "pl" }
        pauseMs = o.optLong("pauseMs", DEFAULT_PAUSE_MS)
        preContext = o.optString("preContext", "")
        engineChoice = o.optString("engine", "auto")
        refreshOnClose = o.optBoolean("refreshOnClose", false)
        val keep = o.optBoolean("keep", false)
        val buttons = o.optBoolean("buttons", true)
        recognizer.ensure(lang)

        val same = pad != null && placed.contentEquals(intArrayOf(x, y, w, h))
        if (same) {
            if (!keep) clear()
        } else {
            removeViews()
            placed = intArrayOf(x, y, w, h)
            val p = makePad()
            pad = p
            root.addView(p.view, frameParams(x, y, w, h))
            if (activityPaused) p.pause()
        }
        bar?.let { root.removeView(it) }
        bar = if (buttons) makeBar(x, y, w, h) else null
    }

    fun clear() {
        handler.removeCallbacks(autoRecognize)
        seq++
        pad?.clear()
    }

    /** Closes the pad; [reason] (e.g. "back") is reported to the page, null = asked by the page. */
    fun close(reason: String?) {
        val wasOpen = isOpen
        removeViews()
        if (wasOpen && refreshOnClose) handler.postDelayed({ Eink.fullRefresh() }, 60)
        if (wasOpen && reason != null) emit("close", JSONObject().put("reason", reason))
    }

    fun pause() {
        activityPaused = true
        handler.removeCallbacks(autoRecognize)
        pad?.pause()
    }

    fun resume() {
        activityPaused = false
        pad?.resume()
    }

    /** Recognises everything on the pad; [final] = "Gotowe" (else: after a pause in writing). */
    fun recognize(final: Boolean) {
        handler.removeCallbacks(autoRecognize)
        val p = pad ?: return
        val strokes = p.strokes.map { it.toList() }
        val id = ++seq
        val ink = inkJson(strokes)
        if (strokes.isEmpty()) {
            emit("result", resultJson(emptyList(), ink, final, null))
            return
        }
        recognizer.recognize(lang, strokes, placed[2].toFloat(), placed[3].toFloat(), preContext) { candidates, error ->
            if (id == seq || final) emit("result", resultJson(candidates, ink, final, error))
        }
    }

    override fun onPenDown() {
        handler.removeCallbacks(autoRecognize)
    }

    override fun onStroke(points: List<InkPoint>) {
        handler.removeCallbacks(autoRecognize)
        if (pauseMs > 0) handler.postDelayed(autoRecognize, pauseMs)
    }

    private fun makePad(): InkPad =
        if (engineChoice != "canvas" && Eink.isOnyx) {
            OnyxPad(activity, this) { handler.post { fallBackToCanvas() } }
        } else {
            CanvasPad(activity, this)
        }

    private fun fallBackToCanvas() {
        val old = pad as? OnyxPad ?: return
        val params = old.layoutParams
        old.release()
        root.removeView(old)
        val p = CanvasPad(activity, this)
        pad = p
        root.addView(p, params)
        if (activityPaused) p.pause()
        emit("status", JSONObject().put("engine", "canvas").put("reason", "onyx-failed"))
    }

    private fun removeViews() {
        handler.removeCallbacks(autoRecognize)
        seq++
        pad?.let {
            it.release()
            root.removeView(it.view)
        }
        bar?.let { root.removeView(it) }
        pad = null
        bar = null
    }

    private fun frameParams(x: Int, y: Int, w: Int, h: Int) =
        FrameLayout.LayoutParams(w, h).apply {
            gravity = Gravity.TOP or Gravity.START
            leftMargin = x
            topMargin = y
        }

    /** "Wyczyść" and "Gotowe" under the box (above it if there is no room), right-aligned. */
    private fun makeBar(x: Int, y: Int, w: Int, h: Int): LinearLayout {
        val barH = (BAR_CSS * dpr).roundToInt()
        val gap = (GAP_CSS * dpr).roundToInt()
        val bottom = root.height - root.paddingBottom
        val top = if (y + h + gap + barH <= bottom) y + h + gap else max(0, y - gap - barH)
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        row.addView(
            button("Wyczyść") { clear() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT)
                .apply { marginEnd = gap },
        )
        row.addView(
            button("Gotowe") { recognize(final = true) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )
        root.addView(row, frameParams(x, top, max(w, (2 * BUTTON_MIN_CSS * dpr + gap).roundToInt()), barH))
        return row
    }

    // Black on white with a thick border; no ripple, no state animation (e-ink).
    private fun button(label: String, onTap: () -> Unit) = TextView(activity).apply {
        text = label
        setTextColor(Color.BLACK)
        setTextSize(TypedValue.COMPLEX_UNIT_PX, TEXT_CSS * dpr)
        typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        minWidth = (BUTTON_MIN_CSS * dpr).roundToInt()
        val side = (16 * dpr).roundToInt()
        setPadding(side, 0, side, 0)
        background = GradientDrawable().apply {
            setColor(Color.WHITE)
            setStroke(max(2, (3 * dpr).roundToInt()), Color.BLACK)
        }
        isSoundEffectsEnabled = false
        setOnClickListener { onTap() }
    }

    /** Strokes in CSS pixels of the box (one decimal), t in ms from the first point. */
    private fun inkJson(strokes: List<List<InkPoint>>): JSONObject {
        val t0 = strokes.firstOrNull()?.firstOrNull()?.t ?: 0L
        val all = JSONArray()
        for (s in strokes) {
            val flat = JSONArray()
            for (p in s) {
                flat.put(css(p.x))
                flat.put(css(p.y))
                flat.put(p.t - t0)
            }
            all.put(flat)
        }
        return JSONObject()
            .put("w", css(placed[2].toFloat()))
            .put("h", css(placed[3].toFloat()))
            .put("s", all)
    }

    private fun css(px: Float): Double = Math.round(px / dpr * 10.0) / 10.0

    private fun resultJson(candidates: List<Candidate>, ink: JSONObject, final: Boolean, error: String?): JSONObject {
        val texts = JSONArray()
        val scores = JSONArray()
        for (c in candidates) {
            texts.put(c.text)
            scores.put(c.score?.toDouble() ?: JSONObject.NULL)
        }
        val out = JSONObject()
            .put("candidates", texts)
            .put("scores", scores)
            .put("ink", ink)
            .put("final", final)
            .put("lang", lang)
            .put("engine", engine)
        if (error != null) out.put("error", error)
        return out
    }

    private companion object {
        const val DEFAULT_PAUSE_MS = 900L
        const val MIN_SIDE_PX = 48
        const val BAR_CSS = 60f // Papier: targets ≥ 54 px
        const val GAP_CSS = 8f
        const val BUTTON_MIN_CSS = 120f
        const val TEXT_CSS = 20f
    }
}
