package app.brazada

/** Medida de pulso del perfil Bluetooth estándar (característica 0x2A37). */
object HrPacket {
    private val VALID = 25..250

    /** Latidos por minuto, o null si el paquete no trae un pulso fiable (sin contacto con la piel, cero, incompleto). */
    fun bpm(data: ByteArray): Int? {
        if (data.size < 2) return null
        val flags = data[0].toInt()
        // Bit 2: el sensor sabe si toca la piel. Bit 1: la toca.
        if (flags and 0x04 != 0 && flags and 0x02 == 0) return null
        val wide = flags and 0x01 != 0
        if (wide && data.size < 3) return null
        val low = data[1].toInt() and 0xFF
        val value = if (wide) low or ((data[2].toInt() and 0xFF) shl 8) else low
        return value.takeIf { it in VALID }
    }
}
