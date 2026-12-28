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

/** `source`: app que lo anotó (el reloj y el teléfono pueden registrar la misma noche). */
data class HcSleep(val start: Instant, val end: Instant, val stages: List<HcStage>, val source: String = "")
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

    private fun sumMs(xs: List<HcSleep>) = xs.sumOf { spanMs(it) }

    /** Tandas de sesiones separadas por 60 min o menos. */
    private fun sleepRuns(sessions: List<HcSleep>): List<List<HcSleep>> {
        val runs = ArrayList<MutableList<HcSleep>>()
        var end = Instant.MIN
        for (s in sessions.sortedWith(compareBy<HcSleep> { it.start }.thenByDescending { it.end })) {
            if (runs.isNotEmpty() && s.start.toEpochMilli() - end.toEpochMilli() <= SLEEP_MERGE_GAP_MS) {
                runs.last().add(s)
                if (s.end.isAfter(end)) end = s.end
            } else {
                runs.add(mutableListOf(s))
                end = s.end
            }
        }
        return runs
    }

    /** Quita lo que se encima dentro de una misma fuente. */
    private fun withoutOverlaps(run: List<HcSleep>): List<HcSleep> {
        val out = ArrayList<HcSleep>()
        for (s in run) {
            val prev = out.lastOrNull()
            if (prev == null || !s.start.isBefore(prev.end)) out.add(s)
            else if (s.end.isAfter(prev.end)) out.add(s.copy(start = prev.end, stages = s.stages.filter { !it.start.isBefore(prev.end) }))
        }
        return out
    }

    private fun hasStages(xs: List<HcSleep>) = xs.any { it.stages.isNotEmpty() }

    /** Noches posibles; si varias apps anotaron el mismo sueño se usa una sola (misma regla que sleepCandidates en JS). */
    private fun sleepCandidates(sessions: List<HcSleep>): List<List<HcSleep>> = sleepRuns(sessions).flatMap { run ->
        val sources = run.groupBy { it.source }.values.map(::withoutOverlaps)
        val top = sources.maxOf(::sumMs)
        val usable = sources.filter { sumMs(it) * 2 >= top }
        val pool = if (usable.any(::hasStages)) usable.filter(::hasStages) else usable
        sleepRuns(pool.reduce { best, x -> if (sumMs(x) > sumMs(best)) x else best })
    }

    /** Une las sesiones de una tanda; el hueco entre ellas cuenta como "awake". */
    private fun joinRun(run: List<HcSleep>): HcSleep {
        if (run.size == 1) return run[0]
        val withStages = hasStages(run)
        val stages = ArrayList<HcStage>()
        run.forEachIndexed { i, s ->
            if (i > 0 && withStages && s.start.isAfter(run[i - 1].end)) stages.add(HcStage("awake", run[i - 1].end, s.start))
            stages.addAll(s.stages)
        }
        return HcSleep(run.first().start, run.last().end, if (withStages) stages else emptyList(), run.first().source)
    }

    /** Menos de 3 h y a mitad del día: es siesta, no la noche. */
    private fun isNap(run: List<HcSleep>, zone: ZoneId): Boolean {
        if (sumMs(run) >= RHR_MIN_NIGHT_MS) return false
        val mid = Instant.ofEpochMilli((run.first().start.toEpochMilli() + run.last().end.toEpochMilli()) / 2)
        return mid.atZone(zone).hour in 8..21
    }

    /** Noche de cada día local de despertar: la tanda con más sueño que termina ese día; ante empate, la primera. */
    internal fun nightsByDay(zone: ZoneId, sessions: List<HcSleep>): Map<String, HcSleep> {
        val best = LinkedHashMap<String, List<HcSleep>>()
        for (run in sleepCandidates(sessions)) {
            if (isNap(run, zone)) continue
            val day = run.last().end.atZone(zone).toLocalDate().toString()
            val cur = best[day]
            if (cur == null || sumMs(run) > sumMs(cur)) best[day] = run
        }
        return best.mapValues { joinRun(it.value) }
    }

    /** Límites que acepta el servidor: un valor imposible se omite, no tumba el día. */
    private const val MAX_NIGHT_MS = 16 * 3_600_000L
    private const val MAX_STAGES = 400
    private const val HRV_AFTER_WAKE_MS = 2 * 3_600_000L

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
        return nightsByDay(zone, sleep).filter { (day, n) -> day !in measured && spanMs(n) >= RHR_MIN_NIGHT_MS }
    }

    fun build(date: String, zone: ZoneId, d: HcDay): Map<String, Any>? {
        val out = LinkedHashMap<String, Any>()
        out["date"] = date
        out["source"] = "health_connect"
        fun dayOf(t: Instant) = t.atZone(zone).toLocalDate().toString()

        // Sueño: la noche con más tiempo dormido entre las que terminan (despierta) ese día.
        val sleep = nightsByDay(zone, d.sleep)[date]?.takeIf { spanMs(it) in 1..MAX_NIGHT_MS }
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
            if (segs.isNotEmpty() && segs.size <= MAX_STAGES) {
                s["awakenings"] = awakenings
                s["stages"] = segs.map { listOf(it.stage, it.start.toString(), it.end.toString()) }
            }
            out["sleep"] = s
        }

        val rhr = d.restingHr.filter { dayOf(it.time) == date && it.value in 25.0..140.0 }.map { it.value }
        val estimated = if (rhr.isEmpty() && sleep != null) estimateRestingHr(sleep, d.nightHr[date].orEmpty()) else null
        if (rhr.isNotEmpty()) out["resting_hr"] = round(rhr.average())
        else if (estimated != null) out["resting_hr"] = estimated

        // VFC: la medida durmiendo o, si no hay, la que el reloj escribe al despertar; sin noche, la del día.
        val validHrv = d.hrv.filter { it.value in 1.0..300.0 }
        val hrv = (if (sleep == null) validHrv.filter { dayOf(it.time) == date } else {
            fun between(from: Instant, to: Instant) = validHrv.filter { !it.time.isBefore(from) && !it.time.isAfter(to) }
            between(sleep.start, sleep.end).ifEmpty { between(sleep.end, sleep.end.plusMillis(HRV_AFTER_WAKE_MS)) }
        }).map { it.value }
        if (hrv.isNotEmpty()) out["hrv_ms"] = floor(hrv.average() * 10 + 0.5) / 10

        // SpO₂: media de lo medido mientras dormía; fuera de 70-100 es error del sensor.
        val oxygen = if (sleep == null) emptyList() else d.spo2
            .filter { !it.time.isBefore(sleep.start) && it.time.isBefore(sleep.end) && it.value in 70.0..100.0 }.map { it.value }
        if (oxygen.isNotEmpty()) out["spo2_pct"] = floor(oxygen.average() * 10 + 0.5) / 10

        val activeKcal = round(d.activeKcal[date] ?: 0.0)
        if (activeKcal in 1..15_000) out["active_kcal"] = activeKcal

        val steps = d.steps[date]
        if (steps != null && steps in 1..200_000) out["steps"] = steps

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
