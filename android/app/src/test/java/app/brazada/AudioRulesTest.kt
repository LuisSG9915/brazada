package app.brazada

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AudioRulesTest {
    private val base = "https://brazada.lectal.app"
    private val path = "/audio/olas-f3c87668.m4a"

    @Test fun une_la_pista_al_dominio_de_la_app() {
        assertEquals("$base$path", audioUrl(base, path))
        assertEquals("$base$path", audioUrl("$base/", path))
        assertEquals("$base/audio/ruido-rosa-d78bc4fa.m4a", audioUrl(base, "/audio/ruido-rosa-d78bc4fa.m4a"))
    }

    @Test fun rechaza_cualquier_otra_ruta() {
        val bad = listOf(
            null, "", "https://otro.com$path", "//otro.com$path", "/audio/../api/x", "/audio/olas.m4a",
            "/audio/OLAS-f3c87668.m4a", "/audio/olas-F3C87668.m4a", "$path?x=1", "$path#x", "$path\n", " $path",
            "/audio/olas-f3c87668.mp3", "/ex-video/olas-f3c87668.m4a", "audio/olas-f3c87668.m4a",
        )
        for (p in bad) assertNull("$p", audioUrl(base, p))
    }

    @Test fun rechaza_un_dominio_que_no_sea_https() {
        for (b in listOf(null, "", "http://brazada.lectal.app", "brazada.lectal.app", "file:///x", "https://", "https:///"))
            assertNull("$b", audioUrl(b, path))
    }

    @Test fun con_controles_de_rutina_los_botones_van_a_la_web_y_sin_ellos_al_reproductor() {
        assertEquals(Target.WEB, buttonTarget(controls = true))
        assertEquals(Target.PLAYER, buttonTarget(controls = false))
    }
}
