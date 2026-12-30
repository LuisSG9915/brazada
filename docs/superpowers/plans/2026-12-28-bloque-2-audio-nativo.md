# Bloque 2: audio nativo. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dormir con sonidos que siguen con el teléfono bloqueado y controlar la rutina desde los audífonos en Android.

**Architecture:** Un `MediaSessionService` con un solo `ExoPlayer` cumple el contrato `AudioEngineAdapter` que ya usa la web. En rutinas, los botones del sistema no tocan el reproductor: llegan a la web, que pausa o sigue la rutina. La web elige el motor nativo si el plugin existe y conserva el suyo si no.

**Tech Stack:** Kotlin, Media3 1.11.2, Capacitor 9, Preact. Sin migraciones.

**Spec:** [Bloque 2: audio nativo](../specs/2026-12-28-bloque-2-audio-nativo-design.md)

## Global Constraints

- Rama `feat/bloque-2-audio-nativo`. Commits por ruta, sin push. Código, comentarios, pruebas y commits en español.
- Permiso de Luis en cada caso: descargar Media3 e instalar «Tali Prueba», instalar el APK 1.12, subir a GitHub y desplegar.
- **Nunca** se desinstala, se borran datos ni se fuerza la detención de `app.brazada`. Si la firma no coincide, se para.
- Media3 `1.11.2`, declarado en `android/variables.gradle` como `media3Version`.
- Bajada para dormir: 30 s. Tope de un sonido para dormir: 8 horas. En pausa: CPU libre al momento y servicio cerrado a los 10 minutos.
- Rutas nativas: `^/audio/[a-z0-9-]+-[a-f0-9]{8}\.m4a$`, unidas al dominio de la app.
- El código web tolera un APK sin el plugin: con el 1.11 todo queda como hoy.
- `RestTimerService` no cambia.
- Cada tarea de la web termina con `npm run check && npm run lint && npm run fmt:check`; cada tarea nativa, con `./gradlew :app:testDebugUnitTest :app:assembleRelease` en `android/`.

## Review Focus

1. El WebView muere durante la noche: el sonido sigue, se apaga a su hora y al volver la pantalla dice la verdad (tareas 4 y 6).
2. Pausa desde los audífonos con la rutina en descanso y la pantalla bloqueada: se pausan el descanso y la música, y seguir los reanuda (tarea 5).
3. Se elige más tiempo durante la bajada de 30 s: vuelve el volumen y no se corta a la hora vieja (tareas 3 y 4).
4. Órdenes seguidas (tocar tres sonidos, o parar mientras carga): suena solo el último, o nada (tarea 4).
5. Se cambia la hora del teléfono o hay cambio de horario: el apagado cuenta tiempo transcurrido, no hora de reloj (tarea 3).

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `android/app/src/prueba/` | App «Tali Prueba». Se borra al cerrar la tarea 2 |
| `android/app/src/main/java/app/brazada/SleepTimer.kt` | Bajada, tope de 8 h y apagado. Puro |
| `…/AudioRules.kt` | Ruta válida y destino de cada botón. Puro |
| `…/AudioEngineService.kt` | Sesión, reproductor, foco, caché y cierre |
| `…/AudioEnginePlugin.kt` | Puente con la web |
| `src/web/audio-engine/native.ts` | El contrato sobre el plugin, y los controles |
| `src/web/audio-engine/index.ts` | Elegir motor |
| `src/web/workout-audio.ts` | Sesión multimedia de rutinas y alberca |
| `src/web/screens/SonidosDormir.tsx`, `src/web/sleep-sounds.ts` | Pantalla y preferencias |
| `src/web/components/SleepSoundLine.tsx` | Línea de Hoy |

---

### Task 1: «Tali Prueba»

Desechable: responde las cuatro preguntas del diseño. No lleva pruebas ni se conserva su código.

**Files:** Create `android/app/src/prueba/AndroidManifest.xml`, `android/app/src/prueba/java/app/brazada/{PruebaActivity,PruebaAudioService,PruebaPlugin}.kt`, `android/app/src/prueba/assets/public/index.html` y 6 clips de `public/voz`. Modify `android/app/build.gradle`, `android/variables.gradle`.

- [ ] **Step 1: Variante aparte.** `buildTypes.prueba` con `initWith debug`, `applicationIdSuffix ".prueba"`, `versionNameSuffix "-prueba"` y nombre «Tali Prueba». Las dependencias de Media3, solo con `pruebaImplementation`. En su manifiesto se quitan el lanzador de `MainActivity` y el widget con `tools:node="remove"`.
- [ ] **Step 2: Mismo WebView que la app real.** `PruebaActivity` extiende `BridgeActivity` y pone `config = CapConfig.Builder(this).setServerUrl(null).create()` antes de `super.onCreate()`, para abrir la página local y no la app publicada.
- [ ] **Step 3: Servicio mínimo.** `MediaSessionService` con `ExoPlayer`, `REPEAT_MODE_ONE`, foco, `setHandleAudioBecomingNoisy(true)` y `WAKE_MODE_LOCAL`. Opción de silencio con `SilenceMediaSource`. Los botones se mandan a la página y se escriben en `logcat` con la etiqueta `TaliPrueba`.
- [ ] **Step 4: Página.** Botones «Marea», «Silencio», «Parar» y «Voz cada 10 s». La voz usa Web Audio con clips ya decodificados, igual que `voz-clips.ts`. Cada clip registra hora prevista, hora real, `AudioContext.state` y `currentTime`, en pantalla y en `logcat`.
- [ ] **Step 5: Alto.** Pedir permiso para descargar Media3 del repositorio de Google, compilar e instalar «Tali Prueba». Luis conecta el teléfono.
- [ ] **Step 6:** `./gradlew :app:assemblePrueba` y comprobar **antes de instalar** que el APK se llama distinto:

```bash
aapt2 dump packagename android/app/build/outputs/apk/prueba/app-prueba.apk
```

  Expected: `app.brazada.prueba`. Instalar con `adb install` y confirmar que `app.brazada` sigue en su versión.
- [ ] **Step 7: Comprobar la firma de la app real**, solo lectura: el certificado del APK instalado contra el de la llave local, que empieza por `5d6afa11`. Anotar si coincide: decide cómo se instalará la 1.12.

### Task 2: Medir y decidir

- [ ] **Step 1: Botones con música.** QQ Music abierta y en pausa. «Marea» en Tali Prueba, pantalla bloqueada, `KEYCODE_MEDIA_PAUSE`, `PLAY` y `NEXT`. Expected: los tres salen en `TaliPrueba` y QQ Music no cambia de estado.
- [ ] **Step 2: Botones sin música.** Igual, con «Silencio» y la voz cada 10 s.
- [ ] **Step 3: Voz encima, pantalla encendida.** «Marea» y voz durante 1 minuto. Expected: 6 clips con menos de 1 s de retraso, y la pista en `state:started` en `dumpsys audio` todo el tiempo.
- [ ] **Step 4: Voz encima, pantalla bloqueada.** Lo mismo durante 4 minutos, sin cargador si es posible. Expected: los clips de los minutos 2 a 4 cumplen igual, con `AudioContext` en `running` y su reproductor en `state:started`. Luis confirma de oído al menos uno pasado el minuto 2.
- [ ] **Step 5: Una hora bloqueado.** «Marea» en bucle, midiendo cada 5 minutos. Expected: suena en todas. Anotar la batería al inicio y al final.
- [ ] **Step 6: Pausa y batería.** Al pausar, `dumpsys power` deja de listar el wake lock de la prueba. Luis desconecta unos audífonos: la pista se pausa.
- [ ] **Step 7: Decidir.** Anotar los resultados en el diseño. Falla la 1 o la 3, en cualquiera de sus mediciones: **alto**, y se decide con Luis. Falla la 2: el ajuste se ofrece solo con una pista elegida, y se corrigen las tareas 4 y 5.
- [ ] **Step 8: Limpiar.** Desinstalar solo `app.brazada.prueba`. Borrar `android/app/src/prueba/`, la variante y `pruebaImplementation`. Commit `docs(audio): resultados de la prueba en el teléfono`.

### Task 3: Reglas nativas puras

**Files:** Create `SleepTimer.kt`, `AudioRules.kt`. Test `android/app/src/test/java/app/brazada/SleepTimerTest.kt`, `AudioRulesTest.kt`.

**Interfaces — Produces:**

```kotlin
class SleepTimer(private val now: () -> Long) { // now: SystemClock.elapsedRealtime
    var endAt: Long?; private set
    /** null con `sleep`: tope de 8 horas. Fuera de dormir, null es sin hora. */
    fun set(ms: Long?, sleep: Boolean)
    /** 1 antes de la bajada, 0 al terminar. */
    fun level(): Float
    fun finished(): Boolean
    /** Cuánto falta para el siguiente cambio de volumen; null sin hora. */
    fun nextStepMs(): Long?
}
fun audioUrl(base: String?, path: String?): String?      // null si no es válida
enum class Target { WEB, PLAYER }
fun buttonTarget(controls: Boolean): Target
```

- [ ] **Step 1: Pruebas de `SleepTimer`:** 60 s: nivel 1 a los 30 s, 0.5 a los 45 s (±0.02), 0 y `finished()` a los 60 s. 10 s: 0.5 a los 5 s. `null` con `sleep = true`: termina a las 8 h exactas y a las 7 h 59 min 45 s va en 0.5. Más de 8 h se recorta a 8 h. `null` con `sleep = false`: nunca termina. Cambiar a 30 min durante la bajada: nivel 1 y nueva hora. `nextStepMs()`: hasta el inicio de la bajada, y 50 ms durante ella.
- [ ] **Step 2: Pruebas de `AudioRules`:** `/audio/olas-f3c87668.m4a` con base `https://brazada.lectal.app` da la URL completa. Dan `null`: base que no es `https`, `https://otro.com/audio/…`, `/audio/../api/x`, `/audio/olas.m4a`, mayúsculas, `?x=1`, vacío y `null`.
- [ ] **Step 3:** `./gradlew :app:testDebugUnitTest`. Expected: FAIL al compilar. Implementar y repetir. Expected: PASS.
- [ ] **Step 4:** Commit `feat(android): reglas del audio para dormir y de los botones`.

### Task 4: Servicio y plugin

**Files:** Create `AudioEngineService.kt`, `AudioEnginePlugin.kt`, `res/drawable/ic_stat_music.xml`. Modify `MainActivity.java`, `AndroidManifest.xml`, `build.gradle`, `variables.gradle`, `proguard-rules.pro` solo si R8 lo pide.

**Interfaces — Produces**, para la web (`@CapacitorPlugin(name = "AudioEngine")`):
- `play({ id, title, path, kind, loop, volume, sleepMs })`, `pause()`, `resume()`, `stop({ fadeMs })`, `setVolume({ volume, fadeMs })`, `setSleepTimer({ ms })`, `getState()`. Todos responden `AudioEngineState`; nunca rechazan.
- `setControls({ title, subtitle, playing } | { off: true })`.
- Eventos `state` y `command` (`{ action: 'play' | 'pause' | 'next' | 'previous' }`).

- [ ] **Step 1: Servicio.** Un `ExoPlayer` con `AudioAttributes` de música y manejo de foco, `setHandleAudioBecomingNoisy(true)`, `WAKE_MODE_NETWORK` y `CacheDataSource` sobre un `SimpleCache` LRU de 80 MB en `cacheDir/audio`. `sleepAt` se informa en hora de reloj, pero se cuenta con `elapsedRealtime`.
- [ ] **Step 2: Órdenes.** Cada `play` y `stop` sube un número de orden; lo que cargue de una orden vieja se descarta. Las rampas de volumen y la bajada multiplican sus niveles, como en `web.ts`.
- [ ] **Step 3: Botones.** `ForwardingSimpleBasePlayer` sobre el reproductor: con controles puestos, `play`, `pause`, siguiente y anterior emiten `command` y no lo tocan; sin controles actúan directo, y no se anuncian siguiente ni anterior. Con controles y sin pista suena silencio mientras `playing` sea verdadero.
- [ ] **Step 4: Cierre.** Pausa: Media3 suelta la CPU y el servicio sale de primer plano; a los 10 minutos en pausa, `stopSelf()`. `onTaskRemoved`: sigue solo si suena un sonido para dormir. `handleOnDestroy` del plugin quita los controles y para la música de entreno, nunca la de dormir.
- [ ] **Step 5: Manifiesto.** Servicio `exported="true"` con el filtro de `MediaSessionService` y `foregroundServiceType="mediaPlayback"`; permiso `FOREGROUND_SERVICE_MEDIA_PLAYBACK`. La sesión no acepta comandos propios de otras apps: solo los estándar del reproductor.
- [ ] **Step 6:** `./gradlew :app:testDebugUnitTest :app:assembleRelease`. Expected: BUILD SUCCESSFUL, con R8. En el APK están el servicio, el tipo y el permiso (`aapt2 dump xmltree`), y no hay permisos nuevos además de ese.
- [ ] **Step 7:** Commit `feat(android): reproductor nativo con controles del sistema`.

### Task 5: La web usa el motor nativo

**Files:** Create `src/web/audio-engine/native.ts`. Modify `src/web/audio-engine/index.ts`, `src/web/audio-engine/types.ts`, `src/web/audio-engine/web.ts`, `src/web/workout-audio.ts`, `src/web/use-workout-music.ts`. Test `test/web/audio-engine-native.test.ts`, `test/web/audifonos-android.test.tsx`, `test/web/musica-rutina.test.tsx`.

**Interfaces — Produces:** `hasNativeAudio(): boolean`, `createNativeAudioEngine(): AudioEngineAdapter` (`kind: 'native'`), `setNativeControls(c)`, `onNativeCommand(fn)`, como en el diseño. `MAX_SLEEP_MS = 8 * 3_600_000` y `sleepLimit(kind, ms)` en `src/shared/audio-tracks.ts`; lo usan los dos motores.

- [ ] **Step 1: Pruebas del motor nativo**, con el plugin simulado:
  - Cada método manda lo suyo y devuelve el estado; si el plugin rechaza, `status: 'error'` y `no_disponible`, sin lanzar.
  - `subscribe` recibe los eventos `state`; al cancelar deja de recibir. `isTrackActive()` sigue al estado nativo.
  - Al crearse pide `getState()`: con «Olas» ya sonando, lo refleja sin volver a dar `play`.
  - No llama a `prefetchTrack` ni crea un `<audio>`.
  - `sleepLimit('sleep', null)` es 8 h; más de 8 h se recorta; `sleepLimit('workout', null)` es `null`. El motor web, con un sonido para dormir sin hora, se apaga a las 8 h con su bajada.
- [ ] **Step 2: Pruebas de elección:** con el plugin, `getAudioEngine('sleep')` y `('workout')` son el mismo motor nativo. Sin él o fuera de Android, el web. `stopTracks()` para el que esté en uso.
- [ ] **Step 3: Pruebas de controles:**
  - Con el plugin, `canUseMediaKeys()` es verdadero y el ajuste aparece en rutinas y alberca. Con el APK 1.11, no.
  - `setupWorkoutMediaSession` llama a `setControls` si hay pista o si «Controlar con audífonos» está activo; `update…` manda título y `playing`; `clear…` manda `off`.
  - `command` llega a `onPlay`, `onPause`, `onNext` y `onPrev` de la rutina visible, y a nadie después de cerrarla.
  - En una rutina en descanso, `pause` detiene la cuenta y la música; `play` las reanuda.
  - `startMediaKeepAlive()` no crea audio silencioso cuando hay plugin.
- [ ] **Step 4: Prueba del aviso:** el texto pasa a «Se pausó la música.», con «Reanudar música».
- [ ] **Step 5:** `npx bun test --isolate` con esos tres archivos. Expected: FAIL. Implementar y repetir, más `audio-engine`, `media-keepalive`, `reproductor-rutina` y `reproductor-piscina` de `test/web`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(audio): la web usa el reproductor nativo cuando existe`.

### Task 6: «Sonidos para dormir»

**Files:** Create `src/web/screens/SonidosDormir.tsx`, `src/web/sleep-sounds.ts`, `src/web/components/SleepSoundLine.tsx`. Modify `src/web/app.tsx`, `src/web/back.ts`, `src/web/screens/{Descubre,BuenasNoches,Sueno,Hoy}.tsx`, `src/web/styles.css`. Test `test/web/sonidos-dormir.test.tsx`, `test/web/descubre.test.tsx`, `test/web/back-navigation.test.tsx`.

**Interfaces — Produces:** `SLEEP_OPTIONS: { label: string; ms: number }[]` (15 min, 30 min, 1 h, 2 h, «Toda la noche» = 8 h), `loadSleepPrefs()`, `saveSleepPrefs()` (`brazada.sleep_sounds`: último sonido, tiempo y volumen), `useAudioEngineState(): AudioEngineState`.

- [ ] **Step 1: Pruebas de la pantalla:**
  - Cuatro sonidos con `aria-pressed`; 30 min y 50 % al inicio; lo elegido se recuerda.
  - Tocar «Olas» llama a `play` con `loop: true` y 30 min. Tocar «Lluvia» conserva la hora de apagado. Tocar la que suena la pausa; otra vez, sigue.
  - «Toda la noche» manda 8 h y muestra «Se apaga a las 07:15» con la hora fija en 23:15, y «Tope de 8 horas».
  - Cambiar el tiempo con algo sonando llama a `setSleepTimer`; sin nada sonando, solo se guarda.
  - Al abrir con «Olas» ya sonando en el motor, la muestra activa con su hora y no llama a `play`.
  - Motor web: aviso de que puede cortarse; en Android añade que se arregla al actualizar la app. Motor nativo: sin aviso.
  - `sin_conexion`: «Necesitas conexión la primera vez que uses este sonido.» `bloqueado`: «Toca el sonido otra vez para que empiece.»
  - Una pausa del sistema se refleja como en pausa, con «Seguir».
  - Ningún texto coincide con `/insomnio|cura|mejora tu sueño|garantiza/i`.
- [ ] **Step 2: Pruebas de accesos y Hoy:** enlaces en Descubre, «Buenas noches» y Sueño; «Volver» regresa a la de origen y, sin ella, a `/buenas-noches`. En Hoy, «Sonando: Olas · se apaga a las 23:45» solo con un sonido para dormir en marcha; con música de rutina no.
- [ ] **Step 3:** `npx bun test --isolate` con esos archivos. Expected: FAIL. Implementar y repetir. Expected: PASS.
- [ ] **Step 4:** Commit `feat(sueno): sonidos para dormir`.

### Task 7: Cierre de la web

- [ ] **Step 1:** Todas las comprobaciones de la web, `npm test` y `npm run build`. Expected: sin fallos.
- [ ] **Step 2:** En el navegador, a tamaño de teléfono: elegir, cambiar, pausar, 30 s de bajada con un tiempo corto y línea de Hoy. Sin errores de CSP.
- [ ] **Step 3:** Revisión de toda la rama por alguien que no la escribió, web y Kotlin. Corregir lo importante con una prueba que falle antes.
- [ ] **Step 4:** Unir a `main` en local. Pedir permiso para subir y desplegar. **La web va antes que el APK.**

### Task 8: APK 1.12

- [ ] **Step 1:** `versionCode 13`, `versionName "1.12"`. `BRAZADA_URL=https://brazada.lectal.app npx cap sync android` y `./gradlew :app:testDebugUnitTest :app:assembleRelease`. Expected: BUILD SUCCESSFUL.
- [ ] **Step 2:** Comprobar paquete, versión y firma (`5d6afa11…`) del APK. Copiarlo a `~/brazada-archivo/brazada-1.12.apk`.
- [ ] **Step 3: Alto.** Con la firma de la app instalada igual (tarea 1), pedir permiso para `adb install -r`, que conserva los datos. Si es distinta, no instalar y decidir con Luis.
- [ ] **Step 4:** Confirmar que la sesión, la rutina guardada, los recordatorios y el widget siguen igual.
- [ ] **Step 5: Servicio de la tarea 4**, que solo se probó compilando. Siguiente y anterior llegan a la web; pausar 15 minutos cierra el servicio y volver a dar «sonar» lo abre; seguir desde los audífonos con la pantalla bloqueada tras 5 minutos en pausa; una llamada de más de 10 minutos no cierra el sonido; cambiar de pista no muestra «Se pausó la música».
  De la revisión: otra app corta la música y «sonar» la reanuda; con «Ninguna», cambiar de ejercicio no pausa la música de otra app; `chrome://crash` con un sonido para dormir no lo corta (en un APK de pruebas); recargar la página a media rutina apaga la música.
  Decisión pendiente antes de compilar: al pausar, el servicio deja el primer plano enseguida (así lo pide el diseño). Android puede cerrarlo antes de los 10 minutos o impedir que los audífonos lo reanuden. La alternativa es conservarlo en primer plano esos 10 minutos, con la CPU libre igual.
- [ ] **Step 6: Lista del teléfono** del diseño, completa. Lo que falle se corrige antes de repartir el APK al círculo cerrado.
- [ ] **Step 7:** Commit `chore(android): versionCode 13, versionName 1.12` y anotar los resultados en el diseño.

## Orden

1 → 2 (decide si se sigue) → 3 → 4 → 5 → 6 → 7 → 8. La 3 no depende del teléfono, pero espera a la 2 para no construir sobre una duda.

## Menores aplazados de la revisión

- Cambiar la hora del teléfono y luego cambiar de sonido altera el tiempo que falta, porque la web lo calcula con el reloj.
- Una pista sin repetición no cierra el servicio al terminar. Hoy todas se repiten.
- En alberca, pausar desde los audífonos durante el descanso no hace nada. Ya era así.
