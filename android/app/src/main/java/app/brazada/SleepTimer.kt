package app.brazada

/**
 * Cuándo se apaga un sonido y con qué volumen llega. Puro: `now` son ms desde que encendió el teléfono
 * (`SystemClock.elapsedRealtime`), para que cambiar la hora del reloj no adelante ni atrase el apagado.
 */
class SleepTimer(private val now: () -> Long) {
    /** En el reloj de `now`; null sin hora de apagado. */
    var endAt: Long? = null
        private set
    private var fadeMs = 0L

    /** Un sonido para dormir siempre se apaga: sin tiempo, o con uno mayor, a las 8 horas. */
    fun set(ms: Long?, sleep: Boolean) {
        val total = (if (sleep) (ms ?: MAX_SLEEP_MS).coerceAtMost(MAX_SLEEP_MS) else ms)?.coerceAtLeast(0)
        endAt = total?.let { now() + it }
        fadeMs = total?.coerceAtMost(FADE_MS) ?: 0
    }

    /** Parte del volumen elegido: 1 hasta la bajada, 0 al terminar. */
    fun level(): Float {
        val left = left() ?: return 1f
        return if (left >= fadeMs) (if (left > 0) 1f else 0f) else left.toFloat() / fadeMs
    }

    fun finished(): Boolean = left() == 0L

    /** Cuánto falta para volver a mirar: hasta que empiece la bajada y, durante ella, cada paso. null sin hora. */
    fun nextStepMs(): Long? = left()?.let { if (it > fadeMs) it - fadeMs else it.coerceAtMost(STEP_MS) }

    private fun left(): Long? = endAt?.let { (it - now()).coerceAtLeast(0) }

    companion object {
        const val FADE_MS = 30_000L
        const val MAX_SLEEP_MS = 8 * 3_600_000L
        private const val STEP_MS = 50L
    }
}
