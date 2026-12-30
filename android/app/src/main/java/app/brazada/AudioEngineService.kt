package app.brazada

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.SilenceMediaSource
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.File

/**
 * Reproductor de pistas largas con controles del sistema: sonidos para dormir y música de las rutinas. Cumple el contrato
 * `AudioEngineAdapter` de la web (src/web/audio-engine/types.ts). Todo ocurre en el hilo principal.
 */
@OptIn(UnstableApi::class)
class AudioEngineService : MediaSessionService() {

    data class Track(val id: String, val title: String, val url: String, val sleep: Boolean)
    data class Snapshot(
        val status: String = "idle",
        val trackId: String? = null,
        val volume: Float = 1f,
        /** Hora de reloj en que queda en silencio, solo para mostrarla. */
        val sleepAt: Long? = null,
        val error: String? = null,
    )
    /** Rutina o alberca en pantalla: qué mostrar en los controles y si está en marcha. */
    data class Controls(val title: String, val subtitle: String, val playing: Boolean)

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var exo: ExoPlayer
    private lateinit var facade: Facade
    private var session: MediaSession? = null

    private var track: Track? = null
    private var controls: Controls? = null
    private var error: String? = null
    private var chosen = 1f
    private var volume = VolumeRamp(1f) { now() }
    private var sleepAt: Long? = null
    private val sleep = SleepTimer { now() }
    /** Bajada de `stop`, y a quién avisar cuando quede en silencio. */
    private var stopping: VolumeRamp? = null
    private val onStopped = mutableListOf<() -> Unit>()
    /** Quien pidió sonar espera hasta que suene, falle o se cancele. */
    private val onSettled = mutableListOf<() -> Unit>()
    private var silent = false
    /** A media orden: los pasos intermedios del reproductor no se cuentan a la web. */
    private var changing = false
    private var last = Snapshot()
    /** Ya avisó de que se cierra. Una orden nueva lo vuelve a usar si Android aún no lo destruye. */
    private var closed = false

    private val tick = Runnable { update() }
    private val close = Runnable { shutdown() }

    /** Lo que ve el sistema. En una rutina los botones van a la web; al dormir actúan sobre el reproductor. */
    private inner class Facade(player: Player) : ForwardingSimpleBasePlayer(player) {
        private val toWeb get() = buttonTarget(controls != null) == Target.WEB

        override fun getState(): State {
            val state = super.getState()
            val commands = state.availableCommands.buildUpon().apply {
                for (c in SKIP) if (toWeb) add(c) else remove(c)
            }.build()
            return state.buildUpon().setAvailableCommands(commands).build()
        }

        private fun send(command: String): ListenableFuture<*> {
            onCommand?.invoke(command)
            return Futures.immediateVoidFuture()
        }

        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
            if (toWeb) {
                // Otra app cortó el silencio con la rutina en marcha: se recupera, para que el botón siguiente sea «pausa».
                if (playWhenReady && silent && controls?.playing == true) exo.play()
                return send(if (playWhenReady) "play" else "pause")
            }
            // `pause()` a secas sería el de esta fachada, que vuelve a llamar aquí sin fin.
            val service = this@AudioEngineService
            if (playWhenReady) service.resume {} else service.pause()
            return Futures.immediateVoidFuture()
        }

        override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> = when {
            !toWeb -> super.handleSeek(mediaItemIndex, positionMs, seekCommand)
            seekCommand == Player.COMMAND_SEEK_TO_NEXT || seekCommand == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> send("next")
            seekCommand == Player.COMMAND_SEEK_TO_PREVIOUS || seekCommand == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> send("previous")
            else -> Futures.immediateVoidFuture()
        }

        override fun handleStop(): ListenableFuture<*> {
            if (toWeb) return send("pause")
            this@AudioEngineService.stop(0) {}
            return Futures.immediateVoidFuture()
        }

        fun refresh() = invalidateState()
    }

    override fun onCreate() {
        super.onCreate()
        exo = ExoPlayer.Builder(this)
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(
                    CacheDataSource.Factory()
                        .setCache(cache(this))
                        .setUpstreamDataSourceFactory(DefaultHttpDataSource.Factory())
                        .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR),
                ),
            )
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                /* handleAudioFocus = */ true,
            )
            .setHandleAudioBecomingNoisy(true)
            // La CPU y el wifi quedan despiertos solo mientras suena; al pausar se sueltan.
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        exo.repeatMode = Player.REPEAT_MODE_ONE
        exo.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) = publish()
            override fun onPlayerError(e: PlaybackException) = fail(audioError(e.errorCode))
        })
        facade = Facade(exo)
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).setChannelId(CHANNEL).setChannelName(R.string.audio_channel).build()
                .apply { setSmallIcon(R.drawable.ic_stat_music) },
        )
        // En pausa conserva el primer plano hasta que `close` lo cierra: sin él, Android podría matarlo antes o impedir
        // que los audífonos lo reanuden. La CPU ya la soltó ExoPlayer.
        setForegroundServiceTimeoutMs(PAUSED_CLOSE_MS)
        session = MediaSession.Builder(this, facade)
            .setSessionActivity(
                PendingIntent.getActivity(
                    this, 0,
                    Intent(this, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                ),
            )
            .build()
        instance = this
    }

    override fun onGetSession(info: MediaSession.ControllerInfo): MediaSession? = session

    // ---- Órdenes de la web ----

    fun play(t: Track, loop: Boolean, volume: Float, sleepMs: Long?, done: () -> Unit) {
        closed = false
        endStopping()
        settle()
        track = t
        error = null
        silent = false
        chosen = volume
        this.volume = VolumeRamp(volume) { now() }
        setSleep(sleepMs, t.sleep)
        changing = true
        exo.repeatMode = if (loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        exo.setMediaItem(MediaItem.Builder().setUri(t.url).setMediaMetadata(metadata()).build())
        exo.prepare()
        exo.play()
        changing = false
        onSettled += done
        update()
    }

    fun pause() {
        if (track == null) return
        if (stopping != null) return release()
        exo.pause()
        publish()
    }

    fun resume(done: () -> Unit) {
        if (track == null) return done()
        if (stopping != null) endStopping()
        exo.play()
        onSettled += done
        update()
    }

    fun stop(fadeMs: Long, done: () -> Unit) {
        if (track == null) {
            error = null
            publish()
            return done()
        }
        onStopped += done
        if (fadeMs <= 0 || !exo.isPlaying) return release()
        if (stopping == null) stopping = VolumeRamp(1f) { now() }.apply { to(0f, fadeMs) }
        update()
    }

    fun setVolume(v: Float, fadeMs: Long) {
        if (stopping != null) return
        chosen = v
        volume.to(v, fadeMs)
        update()
    }

    fun setSleepTimer(ms: Long?) {
        val t = track ?: return
        setSleep(ms, t.sleep)
        update()
    }

    fun setControls(c: Controls?) {
        if (controls == c) return
        closed = false
        val toggled = controls?.playing != c?.playing
        controls = c
        syncSilence(toggled)
        showMetadata()
        facade.refresh()
        publish()
    }

    /** La página que llevaba la rutina ya no está. Un sonido para dormir no depende de ella. */
    fun endRoutine() {
        setControls(null)
        if (track?.sleep == false) stop(0) {}
    }

    fun snapshot(): Snapshot = last

    fun playingToSleep(): Boolean = track?.sleep == true && exo.playWhenReady

    // ---- Interior ----

    private fun setSleep(ms: Long?, isSleep: Boolean) {
        sleep.set(ms, isSleep)
        sleepAt = sleep.endAt?.let { System.currentTimeMillis() + (it - now()) }
    }

    /** Pone el volumen que toca ahora y programa el siguiente cambio. */
    private fun update() {
        handler.removeCallbacks(tick)
        if (track != null) {
            val fading = stopping
            if (sleep.finished() || (fading != null && !fading.moving())) return release()
            exo.volume = volume.level() * sleep.level() * (fading?.level() ?: 1f)
            val next = if (fading != null || volume.moving()) STEP_MS else sleep.nextStepMs()
            if (next != null) handler.postDelayed(tick, next)
        }
        publish()
    }

    /** Suelta la pista. Si la rutina sigue con los controles puestos, queda el silencio que los sostiene. */
    private fun release() {
        track = null
        sleep.set(null, sleep = false)
        sleepAt = null
        handler.removeCallbacks(tick)
        exo.stop()
        exo.clearMediaItems()
        silent = false
        syncSilence()
        stopping = null
        publish()
        // Después de publicar: quien pidió parar recibe ya el estado en reposo.
        endStopping()
    }

    private fun fail(reason: String) {
        // El silencio no tiene nada que contar a la web.
        if (track != null) error = reason
        release()
    }

    private fun endStopping() {
        stopping = null
        val waiting = onStopped.toList()
        onStopped.clear()
        waiting.forEach { it() }
    }

    private fun settle() {
        val waiting = onSettled.toList()
        onSettled.clear()
        waiting.forEach { it() }
    }

    /** Sin pista, Android solo entrega los botones a quien está sonando: en una rutina suena silencio. */
    private fun syncSilence(toggled: Boolean = true) {
        if (track != null) return
        val c = controls
        if (c == null) {
            if (silent) { exo.stop(); exo.clearMediaItems() }
            silent = false
            return
        }
        val fresh = !silent
        if (fresh) {
            silent = true
            exo.repeatMode = Player.REPEAT_MODE_ONE
            exo.setMediaSource(SilenceMediaSource.Factory().setDurationUs(SILENCE_US).createMediaSource())
            exo.volume = 1f
            exo.prepare()
            showMetadata()
        }
        // Si solo cambió el título no se toca: otra app pudo tomar el audio y no hay que quitárselo.
        if (fresh || toggled) exo.playWhenReady = c.playing
    }

    private fun metadata(): MediaMetadata {
        val c = controls
        return MediaMetadata.Builder()
            .setTitle(c?.title ?: track?.title ?: getString(R.string.app_name))
            .setArtist(c?.subtitle ?: getString(R.string.app_name))
            .build()
    }

    /** Cambia lo que muestran los controles sin cortar el sonido. */
    private fun showMetadata() {
        val item = exo.currentMediaItem ?: return
        val wanted = metadata()
        if (item.mediaMetadata != wanted)
            exo.replaceMediaItem(exo.currentMediaItemIndex, item.buildUpon().setMediaMetadata(wanted).build())
    }

    private fun status(): String = when {
        error != null -> "error"
        track == null -> "idle"
        exo.isPlaying -> "playing"
        // Una llamada o una alarma: vuelve sola, pero ahora no suena.
        !exo.playWhenReady || exo.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE -> "paused"
        else -> "loading"
    }

    private fun publish() {
        if (changing) return
        val s = Snapshot(status(), track?.id, chosen, sleepAt, error)
        if (s != last) {
            last = s
            onState?.invoke(s)
        }
        if (s.status != "loading") settle()
        // Nada suena: el servicio se cierra solo si nadie lo vuelve a usar.
        handler.removeCallbacks(close)
        // Una llamada también la calla, pero sigue queriendo sonar: no cuenta como pausa.
        val wantsSound = exo.playWhenReady && (track != null || silent)
        if (!wantsSound) {
            val waiting = track != null || controls != null
            handler.postDelayed(close, if (waiting) PAUSED_CLOSE_MS else IDLE_CLOSE_MS)
        }
    }

    private fun shutdown() {
        controls = null
        if (track != null) release() else syncSilence()
        handler.removeCallbacksAndMessages(null)
        closed = true
        // Suelta la conexión: la orden siguiente se conecta de nuevo, a este servicio o a otro.
        onClosed?.invoke()
        stopSelf()
    }

    /** Al quitar la app de recientes, un sonido para dormir sigue; una rutina termina. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!playingToSleep()) shutdown()
    }

    override fun onDestroy() {
        val mine = instance === this
        if (mine) instance = null
        handler.removeCallbacksAndMessages(null)
        settle()
        endStopping()
        // Si lo cerró el sistema, quien estaba conectado tiene que volver a abrirlo.
        if (mine && !closed) onClosed?.invoke()
        session?.release()
        session = null
        exo.release()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "audio"
        private const val STEP_MS = 50L
        private const val SILENCE_US = 60_000_000L
        private const val PAUSED_CLOSE_MS = 10 * 60_000L
        private const val IDLE_CLOSE_MS = 10_000L
        private const val CACHE_BYTES = 80L * 1024 * 1024
        private val SKIP = intArrayOf(
            Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
        )

        var instance: AudioEngineService? = null
            private set
        var onState: ((Snapshot) -> Unit)? = null
        var onCommand: ((String) -> Unit)? = null
        /** El servicio se cerró: quien siga conectado debe soltarlo. */
        var onClosed: (() -> Unit)? = null

        private fun now() = SystemClock.elapsedRealtime()

        private var cache: SimpleCache? = null
        /** Una sola por proceso: Media3 no admite dos sobre la misma carpeta. */
        private fun cache(ctx: Context): SimpleCache = cache ?: SimpleCache(
            File(ctx.cacheDir, "audio"),
            LeastRecentlyUsedCacheEvictor(CACHE_BYTES),
            StandaloneDatabaseProvider(ctx.applicationContext),
        ).also { cache = it }
    }
}
