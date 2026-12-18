package app.brazada;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.time.Instant;
import java.time.ZoneId;
import org.junit.Test;

public class WidgetDayTest {
    private static final String MX = "America/Mexico_City"; // UTC-6

    private static long ms(String iso) {
        return Instant.parse(iso).toEpochMilli();
    }

    @Test
    public void vigenteHastaMedianocheDeLaPersona() {
        assertTrue(WidgetDay.isToday("2026-12-18", MX, ms("2026-12-19T05:59:59Z")));
        assertFalse(WidgetDay.isToday("2026-12-18", MX, ms("2026-12-19T06:00:00Z")));
        assertFalse(WidgetDay.isToday("2026-12-18", MX, ms("2026-12-18T05:00:00Z")));
    }

    @Test
    public void sinFechaNoEstaVigente() {
        assertFalse(WidgetDay.isToday(null, MX, ms("2026-12-18T12:00:00Z")));
        assertFalse(WidgetDay.isToday("", MX, ms("2026-12-18T12:00:00Z")));
    }

    @Test
    public void sinZonaValidaUsaLaDelTelefono() {
        long now = ms("2026-12-18T12:00:00Z");
        String device = Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault()).toLocalDate().toString();
        assertTrue(WidgetDay.isToday(device, null, now));
        assertTrue(WidgetDay.isToday(device, "No/Existe", now));
    }

    @Test
    public void siguienteMedianoche() {
        assertEquals(ms("2026-12-19T06:00:00Z"), WidgetDay.nextMidnight(MX, ms("2026-12-19T05:59:59Z")));
        assertEquals(ms("2026-12-20T06:00:00Z"), WidgetDay.nextMidnight(MX, ms("2026-12-19T06:00:00Z")));
        // Día de 23 h por cambio de horario.
        assertEquals(ms("2026-03-09T04:00:00Z"), WidgetDay.nextMidnight("America/New_York", ms("2026-03-08T05:00:00Z")));
    }
}
