/*
 * Ported from sn-canvas (FirmwarePen.kt), https://github.com/j-raghavan/sn-canvas
 * Copyright (c) 2026 JRaghavan. MIT License: see SN-CANVAS-LICENSE.txt in this folder.
 * Changes for Polski: the pad's own needle ([pad]) sized from the pad's pen width in pixels.
 */
package com.polskisupernote.pad

import kotlin.math.roundToInt

/**
 * A pen as Supernote's firmware ink takes it ([FirmwareInk]'s pen transaction): nib [type], [size] and [color], in the
 * firmware's own codes.
 *
 * The pad sets the firmware to its needle, and the note never sends its own pen again by itself (only when one of its
 * tools is tapped), so the pad sets the note's pen back as it gives the pen back ([ofNotePen], from the SDK's
 * getPenInfo, which InkPad.js passes in as the `notePen` prop).
 */
internal data class FirmwarePen(
    val type: Int,
    val size: Int,
    val color: Int,
) {
    companion object {
        // Firmware nib and colour codes, as the note sends them (its calligraphy pen goes out as type 15).
        private const val NEEDLE = 10
        private const val MARKER = 11
        private const val CALLIGRAPHY = 15
        private const val INK = 16
        private const val BLACK = 0
        private const val DARK_GRAY = -101
        private const val GRAY = -102
        private const val LIGHT_GRAY = 254
        private const val CANVAS_SIZE = 1000

        // sn-canvas draws its strokes 9 px wide to match the needle at size 1000.
        private const val SIZE_PER_PX = 1000f / 9f
        private const val MIN_SIZE = 200
        private const val MAX_SIZE = 4000

        // The SDK's codes (sn-plugin-lib's PenInfo): pressure pen, fineliner, marker, calligraphy; its three greys.
        private const val SDK_PRESSURE = 1
        private const val SDK_FINELINER = 10
        private const val SDK_MARKER = 11
        private const val SDK_CALLIGRAPHY = 14
        private const val SDK_DARK_GRAY = 0x9D
        private const val SDK_LIGHT_GRAY = 0xC9
        private const val SDK_WHITE = 0xFE

        // A firmware code maps to itself: the device's host reports those (calligraphy as 15, not the SDK's 14).
        private val TYPES =
            mapOf(
                SDK_PRESSURE to INK,
                SDK_FINELINER to NEEDLE,
                SDK_MARKER to MARKER,
                SDK_CALLIGRAPHY to CALLIGRAPHY,
                CALLIGRAPHY to CALLIGRAPHY,
                INK to INK,
            )
        private val COLORS =
            mapOf(
                BLACK to BLACK,
                SDK_DARK_GRAY to DARK_GRAY,
                SDK_LIGHT_GRAY to GRAY,
                SDK_WHITE to LIGHT_GRAY,
                DARK_GRAY to DARK_GRAY,
                GRAY to GRAY,
            )

        /** The pad's pen: the firmware's needle, black, [widthPx] wide on screen. */
        fun pad(widthPx: Float): FirmwarePen = FirmwarePen(NEEDLE, (widthPx * SIZE_PER_PX).roundToInt().coerceIn(MIN_SIZE, MAX_SIZE), BLACK)

        /**
         * The firmware pen for the note's pen as the SDK's getPenInfo reports it, or null for a nib the firmware has
         * no code for. An unknown colour is black. The width passes through as it is, in the same unit (sn-canvas:
         * the note's calligraphy pen reports width 2400, and set back as 2400 it writes as before).
         */
        fun ofNotePen(
            type: Int,
            width: Int,
            color: Int,
        ): FirmwarePen? {
            val nib = TYPES[type] ?: return null
            return FirmwarePen(nib, if (width > 0) width else CANVAS_SIZE, COLORS[color] ?: BLACK)
        }
    }
}
