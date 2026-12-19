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
)

/**
 * Port de `buildPayload` (src/web/health-connect.ts) limitado a sueño, FC en reposo, VFC y pasos.
 * Las reglas deben seguir idénticas a las de JS: los fixtures de src/web (scripts/gen-hc-fixtures.ts)
 * se comparan en HcPayloadTest. Devuelve null si ese día no hay datos.
 */
object HcPayload {
    private val SEGMENT_STAGES = setOf("awake", "rem", "light", "deep")

    /** Math.round de JS (la mitad sube), no el redondeo bancario. */
    private fun round(x: Double): Long = floor(x + 0.5).toLong()

    fun build(date: String, zone: ZoneId, d: HcDay): Map<String, Any>? {
        val out = LinkedHashMap<String, Any>()
        out["date"] = date
        out["source"] = "health_connect"
        fun dayOf(t: Instant) = t.atZone(zone).toLocalDate().toString()

        // Sueño: sesión más larga que termina (despierta) ese día; ante empate, la primera.
        val sleep = d.sleep
            .filter { dayOf(it.end) == date }
            .maxByOrNull { Duration.between(it.start, it.end).toMillis() }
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
        if (rhr.isNotEmpty()) out["resting_hr"] = round(rhr.average())

        val hrv = d.hrv.filter { dayOf(it.time) == date }.map { it.value }
        if (hrv.isNotEmpty()) out["hrv_ms"] = floor(hrv.average() * 10 + 0.5) / 10

        val steps = d.steps[date]
        if (steps != null && steps != 0L) out["steps"] = steps

        return if (out.containsKey("sleep") || out.containsKey("resting_hr") || out.containsKey("hrv_ms") || out.containsKey("steps")) out else null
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
