package app.brazada

import android.content.Context
import java.time.ZoneId

/** Estado del sync en segundo plano. Va en SharedPreferences (no en inputData: con KEEP el inputData queda congelado). */
class HcBgPrefs(ctx: Context) {
    private val p = ctx.applicationContext.getSharedPreferences("brazada_hc_bg", Context.MODE_PRIVATE)

    var origin: String?
        get() = p.getString("origin", null)
        set(v) { p.edit().putString("origin", v).apply() }
    var tz: String?
        get() = p.getString("tz", null)
        set(v) { p.edit().putString("tz", v).apply() }
    var enabled: Boolean
        get() = p.getBoolean("enabled", false)
        set(v) { p.edit().putBoolean("enabled", v).apply() }
    /** La sesión caducó (401): el sync se detiene hasta que la persona abra la app. */
    var needsReauth: Boolean
        get() = p.getBoolean("needs_reauth", false)
        set(v) { p.edit().putBoolean("needs_reauth", v).apply() }
    var lastRunAt: Long
        get() = p.getLong("last_run_at", 0)
        set(v) { p.edit().putLong("last_run_at", v).apply() }
    var lastDays: Int
        get() = p.getInt("last_days", 0)
        set(v) { p.edit().putInt("last_days", v).apply() }
    /** Último resultado: "ok", "sin_datos", "rechazado", "sin_permiso", "sin_sesion", "http_NNN", "error". */
    var lastResult: String?
        get() = p.getString("last_result", null)
        set(v) { p.edit().putString("last_result", v).apply() }

    fun zone(): ZoneId = try { ZoneId.of(tz ?: "") } catch (_: Exception) { ZoneId.systemDefault() }

    fun clear() { p.edit().clear().apply() }
}
