package app.brazada

import android.content.Context
import android.util.Log
import android.webkit.CookieManager
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.work.CoroutineWorker
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import kotlin.coroutines.cancellation.CancellationException

/**
 * Sync de Health Connect sin abrir la app: lee los últimos 3 días (sueño, FC en reposo, VFC, SpO₂, pasos y kcal activas)
 * y los manda a /api/integrations/health-sync con la cookie de sesión del WebView. Es un subconjunto
 * del sync completo de la web; entrenos y peso siguen viniendo de ahí.
 */
class HcSyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun doWork(): Result {
        val prefs = HcBgPrefs(applicationContext)
        val origin = prefs.origin
        if (!prefs.enabled || origin == null) return Result.success()
        prefs.lastRunAt = System.currentTimeMillis()

        if (HealthConnectClient.getSdkStatus(applicationContext) != HealthConnectClient.SDK_AVAILABLE) {
            prefs.lastResult = "sin_health_connect"; return Result.success()
        }
        val client = HealthConnectClient.getOrCreate(applicationContext)
        val granted = client.permissionController.getGrantedPermissions()
        if (HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND !in granted) {
            prefs.lastResult = "sin_permiso"; return Result.success()
        }
        val cookie = CookieManager.getInstance().getCookie(origin)
        if (cookie.isNullOrBlank()) { prefs.needsReauth = true; prefs.lastResult = "sin_sesion"; return Result.success() }

        val zone = prefs.zone()
        val today = LocalDate.now(zone)
        val dates = (2 downTo 0).map { today.minusDays(it.toLong()).toString() }
        // Un día extra al inicio: el sueño empieza la noche anterior.
        val start = today.minusDays(3).atStartOfDay(zone).toInstant()
        val end = Instant.now()

        fun can(record: kotlin.reflect.KClass<out Record>) = HealthPermission.getReadPermission(record) in granted
        val data = try {
            val sleep = if (can(SleepSessionRecord::class)) readAll<SleepSessionRecord>(client, start, end).map(::toSleep) else emptyList()
            val restingHr = if (can(RestingHeartRateRecord::class)) readAll<RestingHeartRateRecord>(client, start, end).map { HcSample(it.time, it.beatsPerMinute.toDouble()) } else emptyList()
            HcDay(
                sleep = sleep,
                restingHr = restingHr,
                hrv = if (can(HeartRateVariabilityRmssdRecord::class)) readAll<HeartRateVariabilityRmssdRecord>(client, start, end).map { HcSample(it.time, it.heartRateVariabilityMillis) } else emptyList(),
                steps = if (can(StepsRecord::class)) readSteps(client, today) else emptyMap(),
                nightHr = if (can(HeartRateRecord::class)) readNightHr(client, zone, sleep, restingHr) else emptyMap(),
                activeKcal = if (can(ActiveCaloriesBurnedRecord::class)) extra("kcal activas", emptyMap()) { readActiveKcal(client, today) } else emptyMap(),
                spo2 = if (can(OxygenSaturationRecord::class)) extra("SpO₂", emptyList()) {
                    readAll<OxygenSaturationRecord>(client, start, end).map { HcSample(it.time, it.percentage.value) }
                } else emptyList(),
            )
        } catch (e: Exception) {
            Log.w(TAG, "lectura de Health Connect falló", e)
            prefs.lastResult = "error"
            return if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.success()
        }

        var sent = 0
        var attempted = 0
        for (date in dates) {
            val payload = HcPayload.build(date, zone, data) ?: continue
            attempted++
            val code = try { post(origin, cookie, HcPayload.toJson(payload)) } catch (e: Exception) {
                Log.w(TAG, "POST falló", e)
                prefs.lastResult = "error"
                return if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.success()
            }
            when {
                code in 200..299 -> sent++
                code == 401 -> {
                    // Sesión caducada: se detiene hasta que se abra la app (que vuelve a activar el trabajo).
                    prefs.needsReauth = true; prefs.lastResult = "http_401"
                    WorkManager.getInstance(applicationContext).cancelUniqueWork(UNIQUE_NAME)
                    return Result.success()
                }
                // 429 (límite) y 5xx: se reintenta con la espera de WorkManager, no se da por enviado.
                code == 429 || code >= 500 -> {
                    prefs.lastResult = "http_$code"
                    return if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.success()
                }
                else -> Log.w(TAG, "health-sync $date → HTTP $code (se omite el día)") // 4xx: ese día no se reintenta
            }
        }
        // "ok" solo si algo llegó: sin datos nuevos o con todos los días rechazados no se aparenta éxito.
        prefs.needsReauth = false; prefs.lastDays = sent
        prefs.lastResult = when {
            attempted == 0 -> "sin_datos"
            sent == 0 -> "rechazado"
            else -> "ok"
        }
        return Result.success()
    }

    private fun toSleep(r: SleepSessionRecord) = HcSleep(
        r.startTime, r.endTime,
        r.stages.mapNotNull { st ->
            val name = when (st.stage) {
                SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> "awake"
                SleepSessionRecord.STAGE_TYPE_SLEEPING -> "asleep"
                SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
                SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
                SleepSessionRecord.STAGE_TYPE_REM -> "rem"
                else -> null // OUT_OF_BED y UNKNOWN se descartan, como en el plugin de la web
            }
            name?.let { HcStage(it, st.startTime, st.endTime) }
        },
        r.metadata.dataOrigin.packageName,
    )

    /** FC de cada noche sin FC en reposo del reloj, para estimarla. Es un extra: si una noche falla, se omite. */
    private suspend fun readNightHr(client: HealthConnectClient, zone: ZoneId, sleep: List<HcSleep>, restingHr: List<HcSample>): Map<String, List<HcSample>> {
        val out = HashMap<String, List<HcSample>>()
        for ((day, night) in HcPayload.nightsToEstimate(zone, sleep, restingHr)) {
            try {
                out[day] = readAll<HeartRateRecord>(client, night.start, night.end)
                    .flatMap { r -> r.samples.map { HcSample(it.time, it.beatsPerMinute.toDouble()) } }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "FC de la noche $day no disponible", e)
            }
        }
        return out
    }

    /** Lectura opcional: si falla se omite y el resto se sincroniza. */
    private suspend fun <T> extra(name: String, empty: T, read: suspend () -> T): T = try {
        read()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(TAG, "$name no disponible", e)
        empty
    }

    private suspend fun readActiveKcal(client: HealthConnectClient, today: LocalDate): Map<String, Double> {
        val from = today.minusDays(2).atStartOfDay()
        val to = today.plusDays(1).atStartOfDay()
        val groups = client.aggregateGroupByPeriod(
            AggregateGroupByPeriodRequest(setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL), TimeRangeFilter.between(from, to), Period.ofDays(1)),
        )
        return groups.associate { it.startTime.toLocalDate().toString() to (it.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: 0.0) }
    }

    private suspend fun readSteps(client: HealthConnectClient, today: LocalDate): Map<String, Long> {
        val from = LocalDateTime.of(today.minusDays(2), java.time.LocalTime.MIDNIGHT)
        val to = LocalDateTime.of(today.plusDays(1), java.time.LocalTime.MIDNIGHT)
        val groups = client.aggregateGroupByPeriod(
            AggregateGroupByPeriodRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(from, to), Period.ofDays(1)),
        )
        return groups.associate { it.startTime.toLocalDate().toString() to (it.result[StepsRecord.COUNT_TOTAL] ?: 0L) }
    }

    private suspend inline fun <reified T : Record> readAll(client: HealthConnectClient, start: Instant, end: Instant): List<T> {
        val out = ArrayList<T>()
        var token: String? = null
        do {
            val r = client.readRecords(ReadRecordsRequest(T::class, TimeRangeFilter.between(start, end), pageSize = 1000, pageToken = token))
            out += r.records
            token = r.pageToken
        } while (!token.isNullOrEmpty())
        return out
    }

    private fun post(origin: String, cookie: String, body: String): Int {
        val conn = URL("$origin/api/integrations/health-sync").openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 15_000
            conn.readTimeout = 20_000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Cookie", cookie)
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            return conn.responseCode
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        const val UNIQUE_NAME = "hc_bg_sync"
        private const val TAG = "HcSyncWorker"
        private const val MAX_ATTEMPTS = 3
    }
}
