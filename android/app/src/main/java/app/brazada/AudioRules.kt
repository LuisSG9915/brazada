package app.brazada

import androidx.media3.common.PlaybackException

/** El mismo patrón que AUDIO_FILE_RE en src/worker/audio/routes.ts. */
private val AUDIO_PATH = Regex("/audio/[a-z0-9-]+-[a-f0-9]{8}\\.m4a")
private val HTTPS_ORIGIN = Regex("https://[^/]+/?")

/** La pista en el dominio de la app; null si la ruta no es una pista. La web nunca elige el dominio. */
fun audioUrl(base: String?, path: String?): String? {
    if (base == null || path == null || !HTTPS_ORIGIN.matches(base) || !AUDIO_PATH.matches(path)) return null
    return base.removeSuffix("/") + path
}

/** Quién atiende los botones de los audífonos y de la pantalla bloqueada. */
enum class Target { WEB, PLAYER }

/** En una rutina decide la web, que pausa la rutina completa; al dormir, el reproductor, aunque la web ya no exista. */
fun buttonTarget(controls: Boolean): Target = if (controls) Target.WEB else Target.PLAYER

/** El motivo que entiende la web (AudioEngineState.error). */
fun audioError(code: Int): String = when (code) {
    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "sin_conexion"
    else -> "no_disponible"
}
