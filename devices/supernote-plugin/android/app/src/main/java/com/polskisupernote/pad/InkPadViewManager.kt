/*
 * The command and event plumbing (both receiveCommand overloads, direct events through UIManagerHelper's dispatcher)
 * is ported from sn-canvas (CanvasViewManager.kt), https://github.com/j-raghavan/sn-canvas
 * Copyright (c) 2026 JRaghavan. MIT License: see SN-CANVAS-LICENSE.txt in this folder.
 */
package com.polskisupernote.pad

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import kotlin.math.roundToLong

/**
 * Exposes [InkPadView] to React Native as `PolskiInkPad` (src/pad/InkPad.js). Props: `active`, `pauseMs`, `penWidth`
 * (dp), `inkArea` ("view" | "window"), `notePen` ({type, width, color} from getPenInfo). Commands: `clear`, `flush`.
 * Events: `onReady({firmware, why?})`, `onPenDown({strokesBefore})`, `onInk({strokes, width, height, reason, ...})`.
 *
 * Commands arrive through both [receiveCommand] overloads (an Int-keyed and a String-keyed one; which the runtime
 * calls depends on whether the view's tag is a Paper or a Fabric tag at the interop boundary), so both are handled.
 */
class InkPadViewManager : SimpleViewManager<InkPadView>() {
    override fun getName(): String = NAME

    override fun createViewInstance(reactContext: ThemedReactContext): InkPadView =
        InkPadView(
            reactContext,
            object : InkPadView.Events {
                override fun onReady(
                    view: InkPadView,
                    firmware: Boolean,
                    why: String?,
                ) {
                    val map = Arguments.createMap()
                    map.putBoolean("firmware", firmware)
                    if (why != null) map.putString("why", why)
                    dispatch(reactContext, view, EVENT_READY, map)
                }

                override fun onPenDown(
                    view: InkPadView,
                    strokesBefore: Int,
                ) {
                    val map = Arguments.createMap()
                    map.putInt("strokesBefore", strokesBefore)
                    map.putDouble("at", System.currentTimeMillis().toDouble())
                    dispatch(reactContext, view, EVENT_PEN_DOWN, map)
                }

                override fun onInk(
                    view: InkPadView,
                    ink: InkPadView.InkBatch,
                ) = dispatch(reactContext, view, EVENT_INK, payloadOf(ink))
            },
        )

    @ReactProp(name = "active", defaultBoolean = false)
    fun setActive(
        view: InkPadView,
        active: Boolean,
    ) = view.setActive(active)

    @ReactProp(name = "pauseMs", defaultInt = DEFAULT_PAUSE_MS)
    fun setPauseMs(
        view: InkPadView,
        pauseMs: Int,
    ) = view.setPauseMs(pauseMs)

    @ReactProp(name = "penWidth", defaultFloat = DEFAULT_PEN_WIDTH)
    fun setPenWidth(
        view: InkPadView,
        penWidth: Float,
    ) = view.setPenWidth(penWidth)

    @ReactProp(name = "inkArea")
    fun setInkArea(
        view: InkPadView,
        inkArea: String?,
    ) = view.setInkArea(inkArea)

    @ReactProp(name = "notePen")
    fun setNotePen(
        view: InkPadView,
        pen: ReadableMap?,
    ) {
        val type = pen?.number("type")
        val width = pen?.number("width")
        val color = pen?.number("color")
        view.setNotePen(if (type != null && width != null && color != null) FirmwarePen.ofNotePen(type, width, color) else null)
    }

    override fun onDropViewInstance(view: InkPadView) {
        view.dispose()
        super.onDropViewInstance(view)
    }

    override fun getCommandsMap(): MutableMap<String, Int> = COMMAND_IDS.toMutableMap()

    // Deprecated upstream in favour of the String overload below, but still the one a Paper tag calls.
    @Suppress("OVERRIDE_DEPRECATION", "DEPRECATION")
    override fun receiveCommand(
        root: InkPadView,
        commandId: Int,
        args: ReadableArray?,
    ) {
        val command = COMMAND_IDS.entries.firstOrNull { it.value == commandId } ?: return
        runCommand(root, command.key)
    }

    override fun receiveCommand(
        root: InkPadView,
        commandId: String,
        args: ReadableArray?,
    ) = runCommand(root, commandId)

    override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> {
        val events = HashMap<String, Any>()
        super.getExportedCustomDirectEventTypeConstants()?.let { events.putAll(it) }
        events[EVENT_READY] = mapOf("registrationName" to "onReady")
        events[EVENT_PEN_DOWN] = mapOf("registrationName" to "onPenDown")
        events[EVENT_INK] = mapOf("registrationName" to "onInk")
        return events
    }

    private fun runCommand(
        root: InkPadView,
        command: String,
    ) {
        when (command) {
            "clear" -> root.clear()
            "flush" -> root.flush()
        }
    }

    private fun dispatch(
        context: ThemedReactContext,
        view: InkPadView,
        eventName: String,
        payload: WritableMap,
    ) {
        val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(context, view.id) ?: return
        dispatcher.dispatchEvent(PadEvent(UIManagerHelper.getSurfaceId(view), view.id, eventName, payload))
    }

    private class PadEvent(
        surfaceId: Int,
        viewTag: Int,
        private val name: String,
        private val payload: WritableMap,
    ) : Event<PadEvent>(surfaceId, viewTag) {
        override fun getEventName(): String = name

        // Each event is its own: two quick onInk must not be merged.
        override fun canCoalesce(): Boolean = false

        override fun getEventData(): WritableMap = payload
    }

    companion object {
        const val NAME = "PolskiInkPad"
        private const val EVENT_READY = "topPolskiPadReady"
        private const val EVENT_PEN_DOWN = "topPolskiPadPenDown"
        private const val EVENT_INK = "topPolskiPadInk"
        private const val DEFAULT_PAUSE_MS = 1200
        private const val DEFAULT_PEN_WIDTH = 3f

        private val COMMAND_IDS = mapOf("clear" to 1, "flush" to 2)

        private fun ReadableMap.number(key: String): Int? = if (hasKey(key) && !isNull(key)) getDouble(key).toInt() else null

        private fun round(
            value: Float,
            per: Float,
        ): Double = (value * per).roundToLong() / per.toDouble()

        /**
         * The contract's onInk body: `strokes` = `[{t0, points: [{x, y, p, t}]}]` in the view's dp (origin top-left),
         * p 0..1, t ms since the stroke's first point, t0 ms since the first stroke's (an addition for engines that
         * want one time line); `width`, `height` in dp; `reason`; and for the diagnostics `firmware`, `penUpAt` and
         * `emittedAt` (wall-clock ms: JS takes the bridge time and the time since the pen lifted from them).
         */
        internal fun payloadOf(ink: InkPadView.InkBatch): WritableMap {
            val d = ink.density
            val strokes = Arguments.createArray()
            for (stroke in ink.strokes) {
                val points = Arguments.createArray()
                for (point in stroke.points) {
                    val p = Arguments.createMap()
                    p.putDouble("x", round(point.x / d, POS_PER))
                    p.putDouble("y", round(point.y / d, POS_PER))
                    p.putDouble("p", round(point.p, PRESSURE_PER))
                    p.putDouble("t", (point.time - stroke.downAt).toDouble())
                    points.pushMap(p)
                }
                val s = Arguments.createMap()
                s.putDouble("t0", (stroke.downAt - ink.firstDownAt).toDouble())
                s.putArray("points", points)
                strokes.pushMap(s)
            }
            val map = Arguments.createMap()
            map.putArray("strokes", strokes)
            map.putDouble("width", round(ink.widthPx / d, POS_PER))
            map.putDouble("height", round(ink.heightPx / d, POS_PER))
            map.putString("reason", ink.reason)
            map.putBoolean("firmware", ink.firmware)
            map.putDouble("penUpAt", ink.penUpAt.toDouble())
            map.putDouble("emittedAt", ink.emittedAt.toDouble())
            return map
        }

        private const val POS_PER = 100f
        private const val PRESSURE_PER = 1000f
    }
}
