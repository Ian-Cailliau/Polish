package com.polskisupernote.pad

/**
 * Where the firmware may ink: only inside the pad. The firmware takes the opposite, a list of areas where it must
 * not ink, so the pad sends the up to four bands of the screen around its own rectangle. Plain Kotlin (no Android),
 * so it can be checked off the device.
 *
 * An area is `[left, top, width, height, 0]` in the display's natural orientation (portrait on the Nomad); the
 * view's own position comes in the current orientation, so it is turned first ([toNatural]).
 */
internal object PadArea {
    /** Surface.ROTATION_* values. */
    const val ROTATION_0 = 0
    const val ROTATION_90 = 1
    const val ROTATION_180 = 2
    const val ROTATION_270 = 3

    /**
     * The disabled areas around the pad: [pad] is `[left, top, right, bottom]` on a [screenW] × [screenH] screen,
     * both in the current orientation ([rotation]); the result is in natural pixels. An empty pad disables the whole
     * screen.
     */
    fun around(
        pad: IntArray,
        screenW: Int,
        screenH: Int,
        rotation: Int,
    ): List<IntArray> {
        val l = pad[0].coerceIn(0, screenW)
        val t = pad[1].coerceIn(0, screenH)
        val r = pad[2].coerceIn(0, screenW)
        val b = pad[3].coerceIn(0, screenH)
        if (r <= l || b <= t) return listOf(whole(screenW, screenH, rotation))
        val bands =
            listOf(
                intArrayOf(0, 0, screenW, t), // above
                intArrayOf(0, b, screenW, screenH), // below
                intArrayOf(0, t, l, b), // left
                intArrayOf(r, t, screenW, b), // right
            )
        return bands.filter { it[2] > it[0] && it[3] > it[1] }.map { toArea(toNatural(it, screenW, screenH, rotation)) }
    }

    /** The whole screen as one disabled area (what the note sends while a plugin panel shows). */
    fun whole(
        screenW: Int,
        screenH: Int,
        rotation: Int,
    ): IntArray = toArea(toNatural(intArrayOf(0, 0, screenW, screenH), screenW, screenH, rotation))

    /**
     * Turns `[left, top, right, bottom]` on a [screenW] × [screenH] screen shown at [rotation] into the display's
     * natural orientation. A point (x, y) seen at 90° is at (naturalW − y, x) on the panel, at 180° at
     * (naturalW − x, naturalH − y), at 270° at (y, naturalH − x).
     */
    fun toNatural(
        rect: IntArray,
        screenW: Int,
        screenH: Int,
        rotation: Int,
    ): IntArray {
        val quarter = rotation == ROTATION_90 || rotation == ROTATION_270
        val naturalW = if (quarter) screenH else screenW
        val naturalH = if (quarter) screenW else screenH
        val (l, t, r, b) = rect.toList()
        return when (rotation) {
            ROTATION_90 -> intArrayOf(naturalW - b, l, naturalW - t, r)
            ROTATION_180 -> intArrayOf(naturalW - r, naturalH - b, naturalW - l, naturalH - t)
            ROTATION_270 -> intArrayOf(t, naturalH - r, b, naturalH - l)
            else -> intArrayOf(l, t, r, b)
        }
    }

    /** `[left, top, right, bottom]` → the firmware's `[left, top, width, height, 0]`. */
    private fun toArea(rect: IntArray): IntArray = intArrayOf(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1], 0)

    /** A stable text form, to send the areas only when they change. */
    fun key(areas: List<IntArray>): String = areas.joinToString(";") { it.joinToString(",") }
}
