package app.brazada

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlin.math.floor

/** Etapa de sueño ya normalizada: awake, rem, light, deep o asleep (las demás se descartan al leer). */
data class HcStage(val stage: String, val start: Instant, val end: Instant) {
    /** Minutos truncados por etapa, igual que el plugin de Health Connect que usa la web. */
    val minutes: Long get() = Duration.between(start, end).toMinutes()
}

data class HcSleep(val start: Instant, val end: Instant, val stages: List<HcStage>)
data class HcSample(val time: Instant, val value: Double)

/** Datos leídos de Health Connect; `steps` ya viene agregado por día local (fecha → pasos). */
data class HcDay(
    val sleep: List<HcSleep>,
    val restingHr: List<HcSample>,
    val hrv: List<HcSample>,
    val steps: Map<String, Long>,
    /** FC de la noche por día local de despertar, solo donde el reloj no dio FC en reposo. */
    val nightHr: Map<String, List<HcSample>> = emptyMap(),
    /** Kcal activas por día local, ya agregadas. */
    val activeKcal: Map<String, Double> = emptyMap(),
    val spo2: List<HcSample> = emptyList(),
)

/**
 * Port de `buildPayload` (src/web/health-connect.ts) limitado a sueño, FC en reposo, VFC, SpO₂, pasos y kcal activas.
 * Las reglas deben seguir idénticas a las de JS: los fixtures de src/web (scripts/gen-hc-fixtures.ts)
 * se comparan en HcPayloadTest. Devuelve null si ese día no hay datos.
 */
object HcPayload {
    private val SEGMENT_STAGES = setOf("awake", "rem", "light", "deep")

    /** Math.round de JS (la mitad sube), no el redondeo bancario. */
    private fun round(x: Double): Long = floor(x + 0.5).toLong()

    private const val SLEEP_MERGE_GAP_MS = 60 * 60_000L

    /** Une sesiones de una misma noche (hueco <= 60 min) y devuelve la tanda con más sueño; ante empate, la primera. */
    internal fun pickNight(sessions: List<HcSleep>): HcSleep? {
        val sorted = sessions.sortedBy { it.start }
        val groups = ArrayList<MutableList<HcSleep>>()
        for (s in sorted) {
            val g = groups.lastOrNull()
            val prev = g?.lastOrNull()
            if (g != null && prev != null && Duration.between(prev.end, s.start).toMillis() <= SLEEP_MERGE_GAP_MS) g.add(s)
            else groups.add(mutableListOf(s))
        }
        var best: List<HcSleep>? = null
        var bestMs = -1L
        for (g in groups) {
            val ms = g.sumOf { Duration.between(it.start, it.end).toMillis() }
            if (ms > bestMs) { best = g; bestMs = ms }
        }
        val b = best ?: return null
        if (b.size == 1) return b[0]
        val withStages = b.any { it.stages.isNotEmpty() }
        val stages = ArrayList<HcStage>()
        b.forEachIndexed { i, s ->
            if (i > 0 && withStages) stages.add(HcStage("awake", b[i - 1].end, s.start))
            stages.addAll(s.stages)
        }
        return HcSleep(b.first().start, b.last().end, if (withStages) stages else emptyList())
    }

    private const val RHR_MIN_NIGHT_MS = 3 * 3_600_000L // menos es siesta
    private const val RHR_BUCKET_MS = 5 * 60_000L
    private const val RHR_MIN_BUCKETS = 12

    private fun spanMs(s: HcSleep) = Duration.between(s.start, s.end).toMillis()

    /**
     * FC en reposo estimada para relojes que no la comparten: percentil 20 de los promedios de 5 min durante
     * el sueño. null si la noche es corta o tiene pocas lecturas (misma regla que estimateRestingHr en JS).
     */
    internal fun estimateRestingHr(night: HcSleep, samples: List<HcSample>): Long? {
        if (spanMs(night) < RHR_MIN_NIGHT_MS) return null
        val means = samples
            .filter { !it.time.isBefore(night.start) && it.time.isBefore(night.end) && it.value in 30.0..120.0 }
            .groupBy({ Duration.between(night.start, it.time).toMillis() / RHR_BUCKET_MS }, { it.value })
            .values.map { it.average() }.sorted()
        return if (means.size < RHR_MIN_BUCKETS) null else round(means[(means.size - 1) / 5])
    }

    /** Noches (por día local de despertar) cuya FC en reposo hay que estimar: de 3 h o más y sin dato del reloj ese día. */
    fun nightsToEstimate(zone: ZoneId, sleep: List<HcSleep>, restingHr: List<HcSample>): Map<String, HcSleep> {
        fun dayOf(t: Instant) = t.atZone(zone).toLocalDate().toString()
        val measured = restingHr.map { dayOf(it.time) }.toSet()
        return sleep.groupBy { dayOf(it.end) }.filterKeys { it !in measured }
            .mapValues { pickNight(it.value)!! }.filterValues { spanMs(it) >= RHR_MIN_NIGHT_MS }
    }

    fun build(date: String, zone: ZoneId, d: HcDay): Map<String, Any>? {
        val out = LinkedHashMap<String, Any>()
        out["date"] = date
        out["source"] = "health_connect"
        fun dayOf(t: Instant) = t.atZone(zone).toLocalDate().toString()

        // Sueño: la noche con más tiempo dormido entre las que terminan (despierta) ese día. Las sesiones
        // separadas por <= 60 min se unen y el hueco cuenta como "awake" (igual que pickNight en JS).
        val sleep = pickNight(d.sleep.filter { dayOf(it.end) == date })
        if (sleep != null) {
            fun mins(k: String) = sleep.stages.filter { s -> s.stage == k }.sumOf { s -> s.minutes }
            val deep = mins("deep"); val rem = mins("rem"); val light = mins("light"); val awake = mins("awake")
            val segs = sleep.stages.filter { it.stage in SEGMENT_STAGES }
            // Despertar = fase "awake" dentro de la noche (no la del borde inicial ni final).
            val awakenings = segs.count { it.stage == "awake" && it.start.isAfter(sleep.start) && it.end.isBefore(sleep.end) }
            val s = LinkedHashMap<String, Any>()
            s["start"] = sleep.start.toString()
            s["end"] = sleep.end.toString()
            if (deep > 0) s["deep_min"] = deep
            if (rem > 0) s["rem_min"] = rem
            if (light > 0) s["light_min"] = light
            if (awake > 0) s["awake_min"] = awake
            if (segs.isNotEmpty()) {
                s["awakenings"] = awakenings
                s["stages"] = segs.map { listOf(it.stage, it.start.toString(), it.end.toString()) }
            }
            out["sleep"] = s
        }

        val rhr = d.restingHr.filter { dayOf(it.time) == date }.map { it.value }
        val estimated = if (rhr.isEmpty() && sleep != null) estimateRestingHr(sleep, d.nightHr[date].orEmpty()) else null
        if (rhr.isNotEmpty()) out["resting_hr"] = round(rhr.average())
        else if (estimated != null) out["resting_hr"] = estimated

        val hrv = d.hrv.filter { dayOf(it.time) == date }.map { it.value }
        if (hrv.isNotEmpty()) out["hrv_ms"] = floor(hrv.average() * 10 + 0.5) / 10

        // SpO₂: media de lo medido mientras dormía; fuera de 70-100 es error del sensor.
        val oxygen = if (sleep == null) emptyList() else d.spo2
            .filter { !it.time.isBefore(sleep.start) && it.time.isBefore(sleep.end) && it.value in 70.0..100.0 }.map { it.value }
        if (oxygen.isNotEmpty()) out["spo2_pct"] = floor(oxygen.average() * 10 + 0.5) / 10

        val activeKcal = round(d.activeKcal[date] ?: 0.0)
        if (activeKcal > 0) out["active_kcal"] = activeKcal

        val steps = d.steps[date]
        if (steps != null && steps != 0L) out["steps"] = steps

        return if (out.containsKey("sleep") || out.containsKey("resting_hr") || out.containsKey("hrv_ms") || out.containsKey("steps") || out.containsKey("active_kcal")) out else null
    }

    /** JSON mínimo (mapas, listas, cadenas, números) sin depender de org.json, para poder probarlo en JUnit. */
    fun toJson(v: Any?): String = when (v) {
        null -> "null"
        is String -> "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\""
        is Boolean, is Int, is Long -> v.toString()
        is Double -> if (v == floor(v) && kotlin.math.abs(v) < 1e15) v.toLong().toString() else v.toString()
        is Map<*, *> -> v.entries.joinToString(",", "{", "}") { toJson(it.key.toString()) + ":" + toJson(it.value) }
        is List<*> -> v.joinToString(",", "[", "]") { toJson(it) }
        else -> toJson(v.toString())
    }
}
