package app.brazada;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;

/** Día del widget en la zona horaria de la persona (sin Android, para poder probarlo). */
final class WidgetDay {

    private WidgetDay() {}

    /** true si `date` (YYYY-MM-DD) es el día en curso; sin fecha, false. */
    static boolean isToday(String date, String tz, long nowMs) {
        return at(tz, nowMs).toLocalDate().toString().equals(date);
    }

    /** Instante en que empieza el día siguiente. */
    static long nextMidnight(String tz, long nowMs) {
        ZonedDateTime now = at(tz, nowMs);
        return now.toLocalDate().plusDays(1).atStartOfDay(now.getZone()).toInstant().toEpochMilli();
    }

    private static ZonedDateTime at(String tz, long nowMs) {
        return Instant.ofEpochMilli(nowMs).atZone(zone(tz));
    }

    /** Un payload anterior a este cambio no trae zona: se usa la del teléfono. */
    private static ZoneId zone(String tz) {
        try {
            return ZoneId.of(tz);
        } catch (Exception e) {
            return ZoneId.systemDefault();
        }
    }
}
