package app.brazada

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HrPacketTest {
    private fun bpm(vararg b: Int) = HrPacket.bpm(ByteArray(b.size) { b[it].toByte() })

    @Test fun leeUnoODosBytes() {
        assertEquals(72, bpm(0x00, 72))
        assertEquals(180, bpm(0x10, 180, 0x55, 0x03))
        assertEquals(200, bpm(0x01, 200, 0))
        assertNull(bpm(0x01, 0x2C, 0x01)) // 300
    }

    @Test fun sinContactoOIncompletoNoHayPulso() {
        assertNull(bpm(0x04, 72))
        assertEquals(72, bpm(0x06, 72))
        assertNull(bpm(0x00, 0))
        assertNull(bpm(0x00))
        assertNull(bpm(0x01, 72))
        assertNull(bpm())
    }
}
