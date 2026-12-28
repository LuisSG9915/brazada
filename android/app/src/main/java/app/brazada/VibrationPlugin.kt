package app.brazada

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Vibración de los avisos de la app. La del WebView se marca como respuesta al tacto y Android la descarta si la persona
 * apagó la vibración al tocar; esta va como contenido multimedia. El interruptor «Vibrar» de la app decide antes, en la web.
 */
@CapacitorPlugin(name = "Vibration")
class VibrationPlugin : Plugin() {

    private val vibrator: Vibrator? by lazy {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    @PluginMethod
    fun vibrate(call: PluginCall) {
        val raw = call.getArray("pattern")
        val timings = waveform(if (raw == null) emptyList() else List(raw.length()) { raw.optLong(it, 0) })
        val v = vibrator
        if (timings == null) v?.cancel()
        else if (v != null) {
            val effect = VibrationEffect.createWaveform(timings, -1)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_MEDIA))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
            }
        }
        call.resolve()
    }

    /** Al salir de la app se corta, igual que hacía el WebView. */
    override fun handleOnStop() { vibrator?.cancel() }

    companion object {
        private const val MAX_STEPS = 99
        private const val MAX_STEP_MS = 10_000L

        /** La web manda [vibra, espera, vibra…]; Android espera [espera, vibra, espera…]. null: no hay nada que vibrar. */
        @JvmStatic
        fun waveform(pattern: List<Long>): LongArray? {
            val steps = pattern.take(MAX_STEPS).map { it.coerceIn(0, MAX_STEP_MS) }
            if (steps.filterIndexed { i, _ -> i % 2 == 0 }.sum() == 0L) return null
            return longArrayOf(0) + steps
        }
    }
}
