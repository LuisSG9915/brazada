package app.brazada

import android.content.ComponentName
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONObject

/** Puente entre la web y AudioEngineService. Nunca rechaza: un fallo llega como `status: 'error'`. */
@CapacitorPlugin(name = "AudioEngine")
class AudioEnginePlugin : Plugin() {
    /** La conexión arranca el servicio y lo sostiene mientras la app está abierta. */
    private var controller: ListenableFuture<MediaController>? = null
    private val orders = ServiceOrders({ AudioEngineService.instance }) { connect() }

    private val onState = { s: AudioEngineService.Snapshot -> notifyListeners("state", json(s)) }
    private val onCommand = { c: String -> notifyListeners("command", JSObject().put("action", c)) }
    private val onClosed = { disconnect() }

    override fun load() {
        AudioEngineService.onState = onState
        AudioEngineService.onCommand = onCommand
        AudioEngineService.onClosed = onClosed
    }

    @PluginMethod
    fun play(call: PluginCall) = main {
        val url = audioUrl(bridge.serverUrl, call.getString("path"))
        val id = call.getString("id")
        if (url == null || id == null) return@main call.resolve(json(FAILED))
        val track = AudioEngineService.Track(id, call.getString("title") ?: "", url, call.getString("kind") == "sleep")
        orders.run(opens = true) { s ->
            if (s == null) call.resolve(json(FAILED))
            else s.play(track, call.getBoolean("loop", true) ?: true, volume(call), ms(call.data, "sleepMs")) { answer(call) }
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) = main { orders.run { it?.pause(); answer(call) } }

    @PluginMethod
    fun resume(call: PluginCall) = main {
        orders.run { s -> if (s == null) answer(call) else s.resume { answer(call) } }
    }

    @PluginMethod
    fun stop(call: PluginCall) = main {
        orders.run { s -> if (s == null) answer(call) else s.stop(ms(call.data, "fadeMs") ?: 0) { answer(call) } }
    }

    @PluginMethod
    fun setVolume(call: PluginCall) = main {
        orders.run { it?.setVolume(volume(call), ms(call.data, "fadeMs") ?: 0); answer(call) }
    }

    @PluginMethod
    fun setSleepTimer(call: PluginCall) = main {
        orders.run { it?.setSleepTimer(ms(call.data, "ms")); answer(call) }
    }

    @PluginMethod
    fun getState(call: PluginCall) = main { answer(call) }

    /** `{ off: true }` los quita. */
    @PluginMethod
    fun setControls(call: PluginCall) = main {
        if (call.getBoolean("off", false) == true) {
            return@main orders.run { it?.setControls(null); call.resolve() }
        }
        val c = AudioEngineService.Controls(
            call.getString("title") ?: "", call.getString("subtitle") ?: "", call.getBoolean("playing", false) ?: false,
        )
        // Sin nada sonando no hace falta abrir el servicio solo para decir que está en pausa.
        orders.run(opens = c.playing) { it?.setControls(c); call.resolve() }
    }

    /** Aquí y no en `load`, porque Capacitor reemplaza la lista de avisos después de cargar los plugins. */
    override fun handleOnStart() {
        bridge.removeWebViewListener(page)
        bridge.addWebViewListener(page)
    }

    private val page = object : WebViewListener() {
        /** Se carga otra página (la sesión venció, se recargó): la rutina de la anterior ya no existe. */
        override fun onPageStarted(webView: WebView) = main { orders.run { it?.endRoutine() } }

        /** Android mató la página, por memoria casi siempre. Sin esto cerraría la app entera, con el sonido para dormir. */
        override fun onRenderProcessGone(webView: WebView, detail: RenderProcessGoneDetail): Boolean {
            val a = activity ?: return false
            // A la vista se abre de nuevo; de fondo espera a que la persona vuelva, para no gastar memoria otra vez.
            if (a.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) a.recreate() else a.finish()
            return true
        }
    }

    /** La pantalla se cerró: la rutina termina y un sonido para dormir sigue. */
    override fun handleOnDestroy() {
        // Si ya se abrió otra pantalla, el servicio es suyo.
        if (AudioEngineService.onCommand === onCommand) {
            AudioEngineService.onState = null
            AudioEngineService.onCommand = null
            AudioEngineService.onClosed = null
            AudioEngineService.instance?.apply {
                setControls(null)
                if (!playingToSleep()) stop(0) {}
            }
        }
        disconnect()
    }

    private fun connect() {
        val token = SessionToken(context, ComponentName(context, AudioEngineService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        controller = future
        future.addListener({
            if (controller !== future) return@addListener
            val ok = runCatching { future.get() }.isSuccess && AudioEngineService.instance != null
            if (ok) orders.opened(true) else disconnect()
        }, ContextCompat.getMainExecutor(context))
    }

    private fun disconnect() {
        controller?.let { MediaController.releaseFuture(it) }
        controller = null
        orders.closed()
    }

    private fun main(run: () -> Unit) { bridge.executeOnMainThread(run) }

    private fun answer(call: PluginCall) =
        call.resolve(json(AudioEngineService.instance?.snapshot() ?: AudioEngineService.Snapshot()))

    private fun volume(call: PluginCall) = call.data.optDouble("volume", 1.0).toFloat()

    /** Milisegundos, o null si no vienen: `null` en la web significa «sin hora». */
    private fun ms(data: JSObject, key: String): Long? = if (data.isNull(key)) null else data.optLong(key, 0)

    private fun json(s: AudioEngineService.Snapshot): JSObject = JSObject()
        .put("status", s.status)
        .put("trackId", s.trackId ?: JSONObject.NULL)
        .put("volume", s.volume.toDouble())
        .put("sleepAt", s.sleepAt ?: JSONObject.NULL)
        .put("error", s.error ?: JSONObject.NULL)

    private companion object {
        val FAILED = AudioEngineService.Snapshot(status = "error", error = "no_disponible")
    }
}
