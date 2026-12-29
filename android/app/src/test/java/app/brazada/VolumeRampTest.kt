package app.brazada

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VolumeRampTest {
    private var now = 1_000L
    private val ramp = VolumeRamp(0.5f) { now }
    private fun level() = ramp.level().toDouble()

    @Test fun cambia_poco_a_poco_y_se_queda_en_el_nuevo() {
        ramp.to(0.15f, 200)
        assertEquals(0.5, level(), 0.001)
        assertTrue(ramp.moving())
        now += 100
        assertEquals(0.325, level(), 0.001)
        now += 5_000
        assertEquals(0.15, level(), 0.001)
        assertFalse(ramp.moving())
    }

    @Test fun un_cambio_nuevo_parte_de_donde_iba_sin_saltos() {
        ramp.to(0.1f, 400)
        now += 200
        ramp.to(0.5f, 200)
        assertEquals(0.3, level(), 0.001)
        now += 200
        assertEquals(0.5, level(), 0.001)
    }

    @Test fun sin_tiempo_cambia_al_momento_y_no_sale_de_0_a_1() {
        ramp.to(3f, 0)
        assertEquals(1.0, level(), 0.0)
        ramp.to(-1f, 0)
        assertEquals(0.0, level(), 0.0)
        ramp.to(Float.NaN, 0)
        assertEquals(0.0, level(), 0.0)
    }
}
