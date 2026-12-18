package app.brazada;

import java.util.Locale;

/** Avance y texto de las barras del widget (sin Android, para poder probarlo). `NaN` es "sin dato". */
final class WidgetBars {

    static final int MAX = 1000;
    /** Sin meta no hay avance que dibujar: la barra se oculta. */
    static final int NO_BAR = -1;

    private WidgetBars() {}

    /** Avance de 0 a MAX a partir de lo que falta y la meta. */
    static int progress(double remaining, double target) {
        if (Double.isNaN(remaining) || Double.isNaN(target) || target <= 0) return NO_BAR;
        double done = Math.max(0, Math.min(1, (target - remaining) / target));
        return (int) Math.round(done * MAX);
    }

    static String missing(double remaining, String unit) {
        if (Double.isNaN(remaining)) return "–";
        long n = Math.round(remaining);
        return n <= 0 ? "✓ cumplida" : "faltan " + n + unit;
    }

    static String water(double ml, double targetMl) {
        return Double.isNaN(targetMl) ? liters(ml) + " L" : liters(ml) + " de " + liters(targetMl) + " L";
    }

    private static String liters(double ml) {
        return String.format(Locale.US, "%.1f", ml / 1000);
    }
}
