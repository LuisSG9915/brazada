package app.brazada

/**
 * Órdenes para un servicio que tarda en abrirse, siempre en el orden en que llegaron. Puro. Mientras conecta, todas
 * esperan: si «parar» se adelantara a «poner», el sonido empezaría después de haberlo parado.
 */
class ServiceOrders<S : Any>(private val current: () -> S?, private val connect: () -> Unit) {
    private enum class State { CLOSED, CONNECTING, OPEN }

    private var state = State.CLOSED
    private val waiting = mutableListOf<(S?) -> Unit>()

    /** `opens`: la orden necesita el servicio conectado, y lo abre si hace falta. Las demás no lo abren. */
    fun run(opens: Boolean = false, order: (S?) -> Unit) {
        if (state == State.CONNECTING || (opens && state == State.CLOSED)) {
            waiting += order
            if (state == State.CLOSED) {
                state = State.CONNECTING
                connect()
            }
        } else order(current())
    }

    fun opened(ok: Boolean) {
        state = if (ok) State.OPEN else State.CLOSED
        flush(if (ok) current() else null)
    }

    /** El servicio se cerró: lo que esperaba recibe null, para que nadie se quede sin respuesta. */
    fun closed() {
        state = State.CLOSED
        flush(null)
    }

    private fun flush(service: S?) {
        val orders = waiting.toList()
        waiting.clear()
        orders.forEach { it(service) }
    }
}
