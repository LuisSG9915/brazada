package app.brazada

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SleepTimerTest {
    private val hour = 3_600_000L
    /** Tiempo transcurrido desde que encendió el teléfono: no cambia con la hora del reloj. */
    private var now = 5_000_000L
    private val timer = SleepTimer { now }
    private fun level() = timer.level().toDouble()

    @Test fun baja_en_los_ultimos_30_segundos_y_termina_a_su_hora() {
        timer.set(60_000, sleep = true)
        assertEquals(1.0, level(), 0.0)
        now += 30_000
        assertEquals(1.0, level(), 0.001)
        now += 15_000
        assertEquals(0.5, level(), 0.02)
        assertFalse(timer.finished())
        now += 15_000
        assertEquals(0.0, level(), 0.0)
        assertTrue(timer.finished())
    }

    @Test fun con_menos_de_30_segundos_baja_en_lo_que_queda() {
        timer.set(10_000, sleep = true)
        assertEquals(1.0, level(), 0.0)
        now += 5_000
        assertEquals(0.5, level(), 0.02)
        now += 5_000
        assertTrue(timer.finished())
    }

    @Test fun toda_la_noche_se_apaga_a_las_8_horas_aunque_la_web_no_mande_hora() {
        timer.set(null, sleep = true)
        assertEquals(now + 8 * hour, timer.endAt)
        now += 8 * hour - 15_000
        assertEquals(0.5, level(), 0.02)
        assertFalse(timer.finished())
        now += 15_000
        assertTrue(timer.finished())
    }

    @Test fun mas_de_8_horas_se_recorta() {
        timer.set(20 * hour, sleep = true)
        assertEquals(now + 8 * hour, timer.endAt)
    }

    @Test fun la_musica_de_entreno_no_tiene_hora() {
        timer.set(null, sleep = false)
        now += 100 * hour
        assertNull(timer.endAt)
        assertNull(timer.nextStepMs())
        assertEquals(1.0, level(), 0.0)
        assertFalse(timer.finished())
    }

    @Test fun elegir_mas_tiempo_durante_la_bajada_devuelve_el_volumen_y_olvida_la_hora_vieja() {
        timer.set(60_000, sleep = true)
        now += 50_000
        assertTrue(level() < 0.5)
        timer.set(30 * 60_000, sleep = true)
        assertEquals(1.0, level(), 0.0)
        now += 20_000 // pasó la hora vieja
        assertFalse(timer.finished())
        assertEquals(1.0, level(), 0.0)
        now += 30 * 60_000 - 20_000
        assertTrue(timer.finished())
    }

    @Test fun un_tiempo_negativo_termina_ya() {
        timer.set(-5, sleep = true)
        assertTrue(timer.finished())
        assertEquals(0.0, level(), 0.0)
    }

    @Test fun despierta_solo_cuando_hace_falta() {
        timer.set(60_000, sleep = true)
        assertEquals(30_000L, timer.nextStepMs())
        now += 10_000
        assertEquals(20_000L, timer.nextStepMs())
        now += 25_000
        assertEquals(50L, timer.nextStepMs())
        // El último paso cae justo al terminar, no después.
        now += 24_980
        assertEquals(20L, timer.nextStepMs())
        now += 20
        assertEquals(0L, timer.nextStepMs())
    }
}
