package app.brazada

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Puente entre el reproductor de rutinas y RestTimerService. La web manda el estado; aquí no se decide nada de la rutina. */
@CapacitorPlugin(name = "RestTimer")
class RestTimerPlugin : Plugin() {

    @PluginMethod
    fun sync(call: PluginCall) {
        val mute = call.getBoolean("mute", false) ?: false
        val s = RestTimerService.State(
            state = call.getString("state") ?: "work",
            remainingMs = (call.data.optLong("remainingMs", 0)).coerceIn(0, MAX_REST_MS),
            title = call.getString("title") ?: "",
            text = call.getString("text") ?: "",
            endTitle = call.getString("endTitle") ?: "",
            endText = call.getString("endText") ?: "",
            alert = call.getBoolean("alert", true) ?: true,
            mute = mute,
            // Una web anterior no lo manda: vibraba solo con sonido.
            vibrate = call.getBoolean("vibrate", !mute) ?: !mute,
        )
        bridge.executeOnMainThread {
            val active = RestTimerService.sync(context.applicationContext, s, visible)
            call.resolve(JSObject().put("active", active).put("canAlert", RestTimerService.canAlert(context, s.mute, s.vibrate)))
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        bridge.executeOnMainThread {
            RestTimerService.stop(context.applicationContext)
            call.resolve()
        }
    }

    override fun handleOnStart() {
        visible = true
        RestTimerService.clearAlert(context.applicationContext)
    }

    override fun handleOnStop() { visible = false }

    override fun handleOnDestroy() {
        visible = false
        RestTimerService.stop(context.applicationContext)
    }

    companion object {
        private const val MAX_REST_MS = 60 * 60 * 1000L
        /** La actividad está en pantalla: el final del descanso lo avisa la web. */
        @JvmStatic var visible = false
            private set
    }
}
