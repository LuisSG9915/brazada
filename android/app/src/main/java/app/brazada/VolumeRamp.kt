package app.brazada

/** Volumen que cambia poco a poco. Se calcula con la hora: un temporizador atrasado no alarga el cambio. */
class VolumeRamp(start: Float, private val now: () -> Long) {
    private var from = clean(start)
    private var target = from
    private var at = 0L
    private var ms = 0L

    fun to(volume: Float, overMs: Long) {
        from = level()
        target = clean(volume)
        at = now()
        ms = overMs.coerceAtLeast(0)
    }

    fun level(): Float =
        if (ms <= 0) target else from + (target - from) * ((now() - at).toFloat() / ms).coerceIn(0f, 1f)

    fun moving(): Boolean = ms > 0 && now() < at + ms

    private fun clean(v: Float) = if (v.isNaN()) 0f else v.coerceIn(0f, 1f)
}
