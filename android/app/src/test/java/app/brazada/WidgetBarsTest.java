package app.brazada;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class WidgetBarsTest {
    private static final double NONE = Double.NaN;

    @Test
    public void avanceAcotado() {
        assertEquals(580, WidgetBars.progress(906, 2156));
        assertEquals(0, WidgetBars.progress(2156, 2156));
        assertEquals(1000, WidgetBars.progress(-120, 2156));
        assertEquals(0, WidgetBars.progress(3000, 2156));
    }

    @Test
    public void sinMetaNoHayBarra() {
        assertEquals(WidgetBars.NO_BAR, WidgetBars.progress(906, NONE)); // payload anterior al rediseño
        assertEquals(WidgetBars.NO_BAR, WidgetBars.progress(NONE, 2156));
        assertEquals(WidgetBars.NO_BAR, WidgetBars.progress(0, 0));
    }

    @Test
    public void textoDeLoQueFalta() {
        assertEquals("faltan 906", WidgetBars.missing(906, ""));
        assertEquals("faltan 38 g", WidgetBars.missing(38.3, " g"));
        assertEquals("✓ cumplida", WidgetBars.missing(0.3, " g"));
        assertEquals("✓ cumplida", WidgetBars.missing(-121, ""));
        assertEquals("–", WidgetBars.missing(NONE, " g"));
    }

    @Test
    public void textoDeAgua() {
        assertEquals("1.5 de 3.3 L", WidgetBars.water(1500, 3342));
        assertEquals("0.8 L", WidgetBars.water(751, NONE));
    }
}
