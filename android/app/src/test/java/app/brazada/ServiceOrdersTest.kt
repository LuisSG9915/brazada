package app.brazada

import org.junit.Assert.assertEquals
import org.junit.Test

class ServiceOrdersTest {
    private var service: String? = null
    private var connections = 0
    private val done = mutableListOf<String>()
    private val orders = ServiceOrders({ service }) { connections++ }

    private fun play(id: String) = orders.run(opens = true) { done += "play $id $it" }
    private fun stop() = orders.run { done += "stop $it" }

    @Test fun mientrasConectaRespetaElOrdenDeLlegada() {
        play("A")
        service = "s" // ya existe, pero la conexión aún no termina
        play("B")
        stop()
        assertEquals(emptyList<String>(), done)
        orders.opened(true)
        assertEquals(listOf("play A s", "play B s", "stop s"), done)
        assertEquals(1, connections)
    }

    @Test fun sinServicioSoloAbreLoQueSuena() {
        stop()
        assertEquals(listOf("stop null"), done)
        assertEquals(0, connections)
    }

    @Test fun abiertoVaDirecto() {
        service = "s"
        play("A")
        orders.opened(true)
        play("B")
        assertEquals(listOf("play A s", "play B s"), done)
        assertEquals(1, connections)
    }

    @Test fun siNoAbreOSeCierraNadieSeQuedaEsperando() {
        play("A")
        service = "s"
        orders.opened(false)
        assertEquals(listOf("play A null"), done)
        play("B")
        orders.closed()
        assertEquals(listOf("play A null", "play B null"), done)
        play("C")
        assertEquals(3, connections)
    }

    @Test fun unServicioQueReabrioElSistemaSeConectaAntesDeSonar() {
        service = "s"
        play("A")
        assertEquals(1, connections)
        assertEquals(emptyList<String>(), done)
    }
}
