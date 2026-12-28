package app.brazada

import java.time.Instant
import java.time.ZoneId
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Compara el port nativo contra los fixtures generados por el `buildPayload` real de JS (test/web/hc-fixtures.test.ts). */
class HcPayloadTest {
    private fun fixtures(): JSONArray {
        val text = javaClass.classLoader!!.getResourceAsStream("hc/fixtures.json")!!.bufferedReader().readText()
        return JSONArray(text)
    }

    private fun day(input: JSONObject): HcDay {
        fun samples(a: JSONArray) = (0 until a.length()).map { a.getJSONObject(it) }
            .map { HcSample(Instant.parse(it.getString("startDate")), it.getDouble("value")) }
        val sleep = input.getJSONArray("sleep").let { arr ->
            (0 until arr.length()).map { arr.getJSONObject(it) }.map { s ->
                val st = s.getJSONArray("stages")
                HcSleep(
                    Instant.parse(s.getString("startDate")), Instant.parse(s.getString("endDate")),
                    (0 until st.length()).map { st.getJSONObject(it) }.map {
                        HcStage(it.getString("stage"), Instant.parse(it.getString("startDate")), Instant.parse(it.getString("endDate")))
                    },
                    s.optString("sourceId"),
                )
            }
        }
        val stepsJson = input.getJSONObject("steps")
        val steps = stepsJson.keys().asSequence().associateWith { stepsJson.getLong(it) }
        val nightHr = input.optJSONObject("nightHr")?.let { n -> n.keys().asSequence().associateWith { samples(n.getJSONArray(it)) } } ?: emptyMap()
        val activeKcal = input.optJSONObject("activeKcal")?.let { k -> k.keys().asSequence().associateWith { k.getDouble(it) } } ?: emptyMap()
        val spo2 = input.optJSONArray("spo2")?.let { samples(it) } ?: emptyList()
        return HcDay(sleep, samples(input.getJSONArray("restingHr")), samples(input.getJSONArray("hrv")), steps, nightHr, activeKcal, spo2)
    }

    /** Normaliza JSON a estructuras comparables: mapas ordenados, listas y números como Double. */
    private fun norm(v: Any?): Any? = when (v) {
        is JSONObject -> v.keys().asSequence().sorted().associateWith { norm(v.get(it)) }
        is JSONArray -> (0 until v.length()).map { norm(v.get(it)) }
        is Number -> v.toDouble()
        JSONObject.NULL -> null
        else -> v
    }

    @Test
    fun coincideConBuildPayloadDeJs() {
        val all = fixtures()
        assertTrue(all.length() >= 8)
        for (i in 0 until all.length()) {
            val c = all.getJSONObject(i)
            val actual = HcPayload.build(c.getString("date"), ZoneId.of(c.getString("tz")), day(c.getJSONObject("input")))
            if (c.isNull("expected")) {
                assertNull(c.getString("name"), actual)
            } else {
                val expected = c.getJSONObject("expected")
                val got = JSONObject(HcPayload.toJson(actual))
                assertEquals(c.getString("name"), norm(expected), norm(got))
            }
        }
    }

    @Test
    fun soloSeEstimanNochesLargasSinDatoDelReloj() {
        val zone = ZoneId.of("America/Mexico_City")
        fun sleep(a: String, b: String) = HcSleep(Instant.parse(a), Instant.parse(b), emptyList())
        val measured = sleep("2026-12-15T05:00:00Z", "2026-12-15T12:00:00Z")
        val nap = sleep("2026-12-16T20:00:00Z", "2026-12-16T21:00:00Z")
        val night = sleep("2026-12-17T05:00:00Z", "2026-12-17T12:00:00Z")
        val rhr = listOf(HcSample(Instant.parse("2026-12-15T14:00:00Z"), 60.0))
        assertEquals(mapOf("2026-12-17" to night), HcPayload.nightsToEstimate(zone, listOf(measured, nap, night), rhr))
    }

    @Test
    fun toJsonEscapaYSerializa() {
        assertEquals("{\"a\":\"x\\\"y\",\"b\":[1,2.5],\"c\":3}", HcPayload.toJson(linkedMapOf("a" to "x\"y", "b" to listOf(1, 2.5), "c" to 3.0)))
    }
}
