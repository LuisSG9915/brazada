package app.brazada

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Mantiene viva la rutina con el teléfono bloqueado: cuenta atrás del descanso en la notificación y aviso puntual al
 * terminar. Arranca en el primer descanso (con la app en pantalla) y para al salir de la rutina. La CPU solo se
 * retiene mientras corre un descanso. Todo ocurre en el hilo principal.
 */
class RestTimerService : Service() {

    data class State(
        val state: String,
        val remainingMs: Long,
        val title: String,
        val text: String,
        val endTitle: String,
        val endText: String,
        val alert: Boolean,
        val mute: Boolean,
        val vibrate: Boolean,
    )

    private val handler = Handler(Looper.getMainLooper())
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val s = pending
        pending = null
        try {
            // Siempre, aunque ya se haya pedido parar: Android cierra la app si el servicio no llega a mostrarse.
            ServiceCompat.startForeground(
                this, ONGOING_ID, ongoing(s),
                if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0,
            )
        } catch (_: Exception) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (s == null) {
            if (instance == null) stopSelf()
        } else {
            instance = this
            // Descuenta lo que tardó en arrancar.
            apply(s.copy(remainingMs = (s.remainingMs - (now() - pendingAt)).coerceAtLeast(0)))
        }
        return START_NOT_STICKY
    }

    private fun apply(s: State) {
        handler.removeCallbacksAndMessages(null)
        releaseCpu()
        clearAlert(this)
        show(ongoing(s))
        if (s.state == "rest" && s.remainingMs > 0) {
            holdCpu(s.remainingMs + 5_000)
            handler.postDelayed({ finishRest(s) }, s.remainingMs)
        } else {
            scheduleIdleStop()
        }
    }

    private fun finishRest(s: State) {
        if (s.alert && !RestTimerPlugin.visible) {
            notifySafe(
                ALERT_ID,
                NotificationCompat.Builder(this, endChannel(s.mute, s.vibrate))
                    .setSmallIcon(R.drawable.ic_stat_rest)
                    .setContentTitle(s.endTitle)
                    .setContentText(s.endText)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setContentIntent(openApp(this))
                    .setAutoCancel(true)
                    .build(),
            )
        }
        show(ongoing(s.copy(state = "work", title = "Rutina en curso", text = s.endText)))
        releaseCpu()
        scheduleIdleStop()
    }

    /** Si la web dejó de mandar estado (página cerrada sin avisar), el servicio no se queda para siempre. */
    private fun scheduleIdleStop() { handler.postDelayed({ stop(this) }, IDLE_STOP_MS) }

    private fun ongoing(s: State?): Notification {
        ensureChannels(this)
        val b = NotificationCompat.Builder(this, CH_ONGOING)
            .setSmallIcon(R.drawable.ic_stat_rest)
            .setContentTitle(s?.title ?: getString(R.string.app_name))
            .setContentText(s?.text ?: "")
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openApp(this))
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setShowWhen(false)
        if (s != null && s.state == "rest" && s.remainingMs > 0) {
            // La cuenta la dibuja el sistema: no hace falta actualizar cada segundo.
            b.setShowWhen(true).setWhen(System.currentTimeMillis() + s.remainingMs)
                .setUsesChronometer(true).setChronometerCountDown(true)
        }
        return b.build()
    }

    private fun show(n: Notification) = notifySafe(ONGOING_ID, n)

    private fun notifySafe(id: Int, n: Notification) {
        try { NotificationManagerCompat.from(this).notify(id, n) } catch (_: SecurityException) { /* sin permiso */ }
    }

    private fun holdCpu(ms: Long) {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "brazada:descanso").apply {
            setReferenceCounted(false)
            acquire(ms)
        }
    }

    private fun releaseCpu() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    override fun onTaskRemoved(rootIntent: Intent?) { stop(this) }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        releaseCpu()
        if (instance === this) instance = null
        super.onDestroy()
    }

    companion object {
        private const val CH_ONGOING = "rutina_en_curso"
        private const val CH_END = "descanso_terminado"
        private const val CH_END_MUTE = "descanso_terminado_silencio"
        // Android no deja cambiar la vibración de un canal ya creado: cada combinación tiene el suyo.
        private const val CH_END_SOUND = "descanso_terminado_solo_sonido"
        private const val CH_END_VIBRATE = "descanso_terminado_solo_vibracion"
        private val END_PATTERN = longArrayOf(0, 250, 120, 250, 120, 400)
        private const val ONGOING_ID = 7101
        private const val ALERT_ID = 7102
        private const val IDLE_STOP_MS = 60 * 60 * 1000L

        private var instance: RestTimerService? = null
        /** Último estado pedido mientras el servicio arranca; null = ya no hace falta. */
        private var pending: State? = null
        private var pendingAt = 0L

        private fun now() = android.os.SystemClock.elapsedRealtime()

        /** Devuelve true si el servicio está (o queda) activo. */
        fun sync(ctx: Context, s: State, visible: Boolean): Boolean {
            instance?.let { it.apply(s); return true }
            val starting = pending != null
            // Android no deja arrancar el servicio desde segundo plano.
            if (!starting && (s.state != "rest" || s.remainingMs <= 0 || !visible)) return false
            pending = s
            pendingAt = now()
            if (starting) return true
            return try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, RestTimerService::class.java))
                true
            } catch (_: Exception) {
                pending = null
                false
            }
        }

        fun stop(ctx: Context) {
            pending = null
            clearAlert(ctx)
            instance?.let {
                instance = null
                it.handler.removeCallbacksAndMessages(null)
                it.releaseCpu()
                ServiceCompat.stopForeground(it, ServiceCompat.STOP_FOREGROUND_REMOVE)
                it.stopSelf()
            }
        }

        fun clearAlert(ctx: Context) { NotificationManagerCompat.from(ctx).cancel(ALERT_ID) }

        private fun endChannel(mute: Boolean, vibrate: Boolean) = when {
            mute && vibrate -> CH_END_VIBRATE
            mute -> CH_END_MUTE
            vibrate -> CH_END
            else -> CH_END_SOUND
        }

        fun canAlert(ctx: Context, mute: Boolean, vibrate: Boolean): Boolean {
            ensureChannels(ctx)
            val nm = NotificationManagerCompat.from(ctx)
            val ch = nm.getNotificationChannel(endChannel(mute, vibrate))
            return nm.areNotificationsEnabled() && ch != null && ch.importance != NotificationManager.IMPORTANCE_NONE
        }

        private fun openApp(ctx: Context): PendingIntent = PendingIntent.getActivity(
            ctx, 0,
            Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        private fun ensureChannels(ctx: Context) {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannels(
                listOf(
                    NotificationChannel(CH_ONGOING, "Rutina en curso", NotificationManager.IMPORTANCE_DEFAULT).apply {
                        setSound(null, null)
                        enableVibration(false)
                        setShowBadge(false)
                    },
                    NotificationChannel(CH_END, "Fin del descanso", NotificationManager.IMPORTANCE_HIGH).apply {
                        enableVibration(true)
                        vibrationPattern = END_PATTERN
                    },
                    NotificationChannel(CH_END_SOUND, "Fin del descanso (sin vibrar)", NotificationManager.IMPORTANCE_HIGH).apply {
                        enableVibration(false)
                    },
                    NotificationChannel(CH_END_VIBRATE, "Fin del descanso (solo vibrar)", NotificationManager.IMPORTANCE_HIGH).apply {
                        setSound(null, null)
                        enableVibration(true)
                        vibrationPattern = END_PATTERN
                    },
                    NotificationChannel(CH_END_MUTE, "Fin del descanso (en silencio)", NotificationManager.IMPORTANCE_HIGH).apply {
                        setSound(null, null)
                        enableVibration(false)
                    },
                ),
            )
        }
    }
}
