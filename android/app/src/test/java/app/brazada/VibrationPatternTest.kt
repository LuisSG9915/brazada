package app.brazada

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VibrationPatternTest {
    @Test
    fun laWebEmpiezaVibrandoYAndroidEmpiezaEsperando() {
        assertArrayEquals(longArrayOf(0, 90, 70, 90), VibrationPlugin.waveform(listOf(90L, 70L, 90L)))
    }

    @Test
    fun ceroOVacioSignificaParar() {
        assertNull(VibrationPlugin.waveform(emptyList()))
        assertNull(VibrationPlugin.waveform(listOf(0L)))
        assertNull(VibrationPlugin.waveform(listOf(0L, 200L)))
    }

    @Test
    fun recortaLoAbsurdo() {
        assertArrayEquals(longArrayOf(0, 10_000, 0), VibrationPlugin.waveform(listOf(99_999L, -5L)))
    }
}
