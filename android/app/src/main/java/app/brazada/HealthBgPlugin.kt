package app.brazada

import android.content.pm.PackageManager
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Sync de Health Connect en segundo plano (WorkManager). La web decide cuándo activarlo; aquí solo se
 * consulta/pide el permiso de lectura en segundo plano y se programa o cancela el trabajo periódico.
 */
@CapacitorPlugin(name = "HealthBg")
class HealthBgPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val contract = PermissionController.createRequestPermissionResultContract()
    private val bgPermission = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    private fun client(): HealthConnectClient? =
        if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE) HealthConnectClient.getOrCreate(context) else null

    private fun featureAvailable(c: HealthConnectClient) =
        c.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    /** La web puede ser más nueva que el APK: le dice si esta versión ya declara el permiso de SpO₂. */
    private fun oxygenDeclared() = runCatching {
        context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
            .requestedPermissions?.contains("android.permission.health.READ_OXYGEN_SATURATION") == true
    }.getOrDefault(false)

    @PluginMethod
    fun status(call: PluginCall) {
        scope.launch {
            val prefs = HcBgPrefs(context)
            val out = JSObject()
            val c = client()
            out.put("available", c != null)
            out.put("featureAvailable", c?.let { featureAvailable(it) } ?: false)
            out.put("granted", c?.let { runCatching { bgPermission in it.permissionController.getGrantedPermissions() }.getOrDefault(false) } ?: false)
            out.put("enabled", prefs.enabled)
            out.put("needsReauth", prefs.needsReauth)
            out.put("lastRunAt", prefs.lastRunAt)
            out.put("lastDays", prefs.lastDays)
            out.put("lastResult", prefs.lastResult)
            out.put("oxygenDeclared", oxygenDeclared())
            call.resolve(out)
        }
    }

    /** Abre la hoja de Health Connect para conceder la lectura en segundo plano. */
    @PluginMethod
    fun requestBackground(call: PluginCall) {
        scope.launch {
            val c = client()
            val out = JSObject()
            if (c == null || !featureAvailable(c)) {
                out.put("granted", false); out.put("reason", "no_disponible"); call.resolve(out); return@launch
            }
            if (bgPermission in c.permissionController.getGrantedPermissions()) {
                out.put("granted", true); call.resolve(out); return@launch
            }
            startActivityForResult(call, contract.createIntent(context, setOf(bgPermission)), "bgPermissionResult")
        }
    }

    @ActivityCallback
    private fun bgPermissionResult(call: PluginCall?, result: ActivityResult) {
        call ?: return
        val granted = runCatching { contract.parseResult(result.resultCode, result.data) }.getOrDefault(emptySet())
        val out = JSObject()
        out.put("granted", bgPermission in granted)
        call.resolve(out)
    }

    /** Programa el trabajo cada 6 h con red. Idempotente (KEEP): no reinicia el reloj si ya existe. */
    @PluginMethod
    fun enable(call: PluginCall) {
        val tz = call.getString("tz")
        val origin = call.getString("origin")
        if (tz.isNullOrBlank() || origin.isNullOrBlank() || !origin.startsWith("https://")) { call.reject("datos_invalidos"); return }
        val prefs = HcBgPrefs(context)
        prefs.tz = tz; prefs.origin = origin; prefs.enabled = true; prefs.needsReauth = false
        val request = PeriodicWorkRequestBuilder<HcSyncWorker>(6, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(HcSyncWorker.UNIQUE_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        call.resolve()
    }

    /** Cancela el trabajo y borra su estado (apagar, cerrar sesión o eliminar la cuenta). */
    @PluginMethod
    fun disable(call: PluginCall) {
        WorkManager.getInstance(context).cancelUniqueWork(HcSyncWorker.UNIQUE_NAME)
        HcBgPrefs(context).clear()
        call.resolve()
    }

    /** Una ejecución inmediata, para el diagnóstico en Perfil y las pruebas. */
    @PluginMethod
    fun runNow(call: PluginCall) {
        if (!HcBgPrefs(context).enabled) { call.reject("no_activo"); return }
        val request = OneTimeWorkRequestBuilder<HcSyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("hc_bg_sync_now", ExistingWorkPolicy.REPLACE, request)
        call.resolve()
    }
}
