# Bloque 1: contrato de audio, música en rutinas, voz motivadora y aviso del domingo

Fecha: 2026-12-28. Estado: Bloque 1 implementado. Los apartados 1, 3, 4 y 8 recogen lo medido en el teléfono de Luis
(Android 16, WebView 159) el mismo día.

## Por qué

Reemplazar HUAWEI Health+ pide dos cosas que hoy faltan: entrenar con música relajante y una voz encima, y dormir con sonidos que sigan con la
pantalla bloqueada. Lo segundo llega en el Bloque 2 con un plugin de Android (Media3). La web se publica antes que el APK y debe funcionar con
y sin ese plugin, así que primero hace falta un contrato común.

## Qué incluye

1. Contrato para pistas largas, con una versión web.
2. Ruta para servir pistas desde R2 y guardarlas en el teléfono.
3. Música de fondo en las rutinas guiadas, que baja cuando habla la voz.
4. Arreglo de «Controlar con audífonos y pantalla bloqueada».
5. Voz motivadora: 22 frases en cuatro momentos.
6. Aviso local del domingo en Android.
7. Pistas propias, con muestra aprobada por Luis antes de subirlas.

No incluye: la pantalla «Sonidos para dormir», el plugin Media3 ni cambios al APK (Bloque 2). Tampoco `/revision` con 0 comidas, planeado contra
hecho y ajuste semanal con un toque: es el **Bloque 1B**, justo después y con su propio diseño.

## Enfoques

- **Contrato solo para pistas largas (elegido):** respiración, tonos y clips de voz siguen en Web Audio.
- Un motor único para todo: `createBreathSound().update()` sigue al pulmón en tiempo real y los avisos dependen de décimas de segundo; el
  puente nativo añadiría retraso.
- Solo nativo: el navegador y los APK anteriores se quedarían sin sonidos.

## 1. `AudioEngineAdapter`

```ts
// src/shared/audio-tracks.ts
export type AudioTrackKind = 'sleep' | 'workout';
export type AudioTrack = { id: string; title: string; kind: AudioTrackKind; url: string; durationS: number };
export const AUDIO_TRACKS: readonly AudioTrack[] = []; // se llena al aprobar las pistas
export const tracksOf = (kind: AudioTrackKind): AudioTrack[] => AUDIO_TRACKS.filter((t) => t.kind === kind);

// src/web/audio-engine/types.ts
export type AudioEngineState = {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  trackId: string | null;
  volume: number; // 0 a 1
  sleepAt: number | null; // epoch en ms en que queda en silencio
  error: 'bloqueado' | 'sin_conexion' | 'no_disponible' | null;
};
export interface AudioEngineAdapter {
  readonly kind: 'web' | 'native';
  play(o: { track: AudioTrack; loop: boolean; volume: number; sleepMs: number | null }): Promise<AudioEngineState>;
  pause(): Promise<AudioEngineState>;
  resume(): Promise<AudioEngineState>;
  stop(o?: { fadeMs?: number }): Promise<AudioEngineState>;
  setVolume(volume: number, fadeMs?: number): Promise<AudioEngineState>;
  setSleepTimer(ms: number | null): Promise<AudioEngineState>;
  getState(): Promise<AudioEngineState>;
  subscribe(fn: (s: AudioEngineState) => void): () => void;
}
```

- Los métodos no lanzan: un fallo llega como `status: 'error'`. `play` reemplaza lo que suene.
- `getAudioEngine(kind)` elige el motor. En el Bloque 1 siempre devuelve el web. En el Bloque 2, `sleep` y `workout` usan el nativo si
  `isPluginAvailable('AudioEngine')` (apartado 8).
- **Temporizador de sueño:** vive dentro del motor. El volumen baja durante los últimos **30 s** y llega a cero en `sleepAt`. Si quedan
  menos de 30 s, baja en lo que quede. Cambiar o quitar el temporizador a media bajada devuelve el volumen.
- `getState()` permite a la pantalla ponerse al día si el WebView se recarga mientras suena el motor nativo.
- El motor web usa un solo `HTMLAudioElement`. En iPhone, Safari no deja cambiar su volumen: ahí la pista no baja con la voz ni al dormir, y el
  temporizador solo la detiene.

**Quién manda sobre el audio:**

| Al empezar | Pista `sleep` | Pista `workout` |
| --- | --- | --- |
| Rutina guiada | Se detiene | Sigue o empieza |
| Alberca o respiración (guiada e intensa) | Se detiene | Se detiene |
| Cerrar sesión | Se detiene | Se detiene |

## 2. Pistas en R2 y caché

- **Ruta:** `GET` y `HEAD /audio/:file`, pública y fuera de `/api`, como `/ex-video`: Media3 no lleva la cookie del WebView. Solo pistas
  genéricas, nunca datos de personas.
- **Nombre:** `^[a-z0-9-]+-[a-f0-9]{8}\.m4a$`; cualquier otro da 404. El hash cambia con el contenido.
- **Respuesta:** `audio/mp4`, `nosniff`, `immutable` por un año y Range 206/416. Comparte la función con `/ex-video`, que debe responder igual.
- **Bucket:** `brazada-videos`, clave `audio/<archivo>`, por el enlace `EXERCISE_VIDEOS`. Nunca `brazada-fotos`: su limpieza borra lo que la
  base no usa y la copia de cada hora lo duplicaría.
- **Configuración:** `/audio/*` en `run_worker_first` y `/^\/audio\//` en la `denylist` de `sw.ts`. Sin lo primero, una pista inexistente
  responde `index.html` con 200.
- **Caché web:** `brazada-audio-v1`, máximo 8 pistas. Guardada, el service worker la sirve y arma el 206. Si no, deja pasar la petición, para
  que empiece pronto. `prefetchTrack(track)` la guarda aparte cuando ya suena; solo acepta `audio/*`.
- Media3 no comparte ese caché: el Bloque 2 define el suyo.

## 3. Música en las rutinas guiadas

- En «Sonido» del reproductor: «Música de fondo» con «Ninguna» y las pistas `workout`, y un control de volumen. Empieza en «Ninguna», al 50 %, y
  se recuerda en el teléfono. Sin pistas `workout`, no se muestra.
- Suena mientras corre la rutina, también en los descansos. Pausar la rutina la pausa y seguir la reanuda, también desde los audífonos. Es
  independiente de «Voz», «Pitidos» y «Silencio». Al llegar al resumen baja durante 4 s y para, sin volver a subir cuando acaba la voz; al salir, para.
- **Baja con la voz:** con cualquier voz (instrucción, cuenta, movimiento, motivación o voz del sistema) baja al 30 % del volumen elegido en
  150 ms. Tras una voz aislada espera 600 ms y vuelve en 500 ms. Si las voces van seguidas (menos de 8 s entre una y otra), espera 5 s: a ritmo
  normal una repetición típica dura 4.1 s y, con la espera corta, la música subiría y bajaría en cada número. En ejercicios más lentos sí puede
  volver entre números.
- Cambiar el volumen mientras habla la voz se aplica al terminar, sin saltos.
- Con una pista cargada no se llama a `startMediaKeepAlive()`: tomaría el foco en Android. La propia pista ancla los botones de audífonos. Al
  quitarla, si «Controlar con audífonos» está activo, vuelve el audio silencioso.
- Si la pista falla, lo dice una nota y la rutina sigue.
- Si otra app o una llamada corta la música, la nota lo dice y trae «Reanudar música». Se quita sola si el sistema la devuelve.

## 4. Audífonos y pantalla bloqueada

**Bug:** `silentWav()` en `workout-audio.ts` crea un audio `data:`, y la CSP solo permite `media-src 'self' blob:`. El navegador lo bloquea y el
error se ignora, así que el ajuste no funciona en producción.

**Arreglo:** el mismo WAV como `Blob`, con `URL.createObjectURL`, creado una vez y reutilizado. La CSP no cambia. Una prueba exige que la fuente
empiece con `blob:` y otra, que `src/web` no use `data:audio`.

**Solo sirve en el navegador.** En la app de Android, con «Marea» sonando, el sistema no registró ninguna sesión multimedia de Tali, y las teclas
de pausa y reproducir llegaron a otra app de música. Allí el ajuste no se muestra ni se carga el audio silencioso, hasta que existan los
controles nativos.

## 5. Voz motivadora

**Ajuste:** «Voz motivadora» en «Sonido», apagada al inicio y recordada en `brazada.player_motivation`. Solo con «Voz». No se muestra en modo
suave ni hasta que existan todos los clips. No suena con «Silbato fuerte», en alberca, en pausa ni con la app oculta.

| Momento | Frases |
| --- | --- |
| Arranque (5) | «Qué bueno que estás aquí.» · «Vamos a empezar con calma.» · «Hoy también cuenta.» · «Este rato es para ti.» · «Vamos, a tu ritmo.» |
| Esfuerzo (6) | «Vas bien.» · «Sigue así.» · «Con control.» · «Tú puedes.» · «Eso es.» · «Ánimo.» |
| Descanso (7) | «Buen trabajo.» · «Vas muy bien.» · «Una serie a la vez.» · «Respira y suelta los hombros.» · «Vas a tu ritmo.» · «Ya falta menos.» · «Toma aire con calma.» |
| Cierre (4) | «Lo lograste.» · «Qué buena sesión.» · «Gracias por darte este tiempo.» · «Bien hecho. Ahora, a descansar.» |

Ninguna habla de peso, calorías, cuerpo ni culpa, y ninguna usa género.

**Cuándo:**

- **Arranque:** una vez, al abrir una rutina nueva y antes de tocar empezar. No al recuperar una a medias. Su clip se descarga antes de pedirla y
  solo suena si el navegador ya permite audio.
- **Esfuerzo:** una vez por serie como máximo.
  - Por tiempo: metas de 30 s o más, al 40 %.
  - Por repeticiones, con conteo: 8 o más, a 3 s o más cada una, 150 ms después de que termine de oírse el número más cercano al 40 % (nunca antes de
    la tercera) y solo si en la siguiente no se nombra el movimiento. Los números 3 a 12 duran 1.12 s como máximo; con una frase de 1.2 s, cabe. A ritmo normal cabe en 285 de los 308 ejercicios.
  - Sin conteo no suena: la app no sabe en qué va la serie.
- **Descanso:** de 30 s o más, una vez, 8 s o más después de empezar y con más de 10 s por delante.
- **Cierre:** solo si la rutina se completó, después de «Rutina terminada. Buen trabajo.». No al terminar antes.

**Reglas:** entre esfuerzo y descanso, 60 s como mínimo; arranque y cierre no esperan. Nunca la misma frase dos veces seguidas en el mismo momento.

**Prioridad:** instrucciones y cuenta atrás, luego movimiento, luego motivación. `speakEs` corta lo que suene. La motivación va por `playCue`, que
comparte `generation` y `busyUntil`; si hay otra voz pedida o sonando, se calla. Nunca usa la voz del sistema. Una frase que no sonó no
cuenta para el espaciado.

**Clips:** 22, en `scripts/voz/generar.py`. Los de esfuerzo duran 1.2 s como máximo; los demás, 3.5 s. `voz-manifest.json` no se edita a mano.

## 6. Aviso local del domingo

En `src/web/local-reminders.ts`:

- Nueva clave `revision: string | null`, `null` por defecto: quien ya tenía recordatorios la recibe apagada. En Perfil, «Revisión del domingo»
  propone las 20:00.
- No va en `EXTRA_REMINDERS`, que pasa por `dailySchedules` y avisaría a diario.
- Avisos sueltos (`at`) para los próximos 4 domingos: una alarma repetida no permite saltarse una semana. Omite el de hoy si ya pasó la hora o si
  `weekReviewDue(hoy)` es falso.
- Ids `ID_BASE + k * 10 + 6`, con `k` de 0 a 3. Los terminados en 1–5 y 9 ya se usan.
- «Tu semana está lista para revisar.» abre `/revision`. En modo suave, el aviso neutro de siempre abre `/`.
- El Web Push del domingo no cambia; no llega al WebView, así que el APK no recibe dos.

## 7. Pistas

- **Dormir, aprobadas:** ruido rosa, ruido café, olas y lluvia.
- **Entrenar, propuesta:** dos pistas ambientales tranquilas, también generadas por nosotros («Amanecer» y «Marea»). Sin ellas la música de fondo
  no se muestra.
- Se generan con `scripts/audio/generar.py`, sin grabaciones de terceros. Unos 10 minutos, estéreo y con el final empalmado con el inicio.
- **Olas:** cada ola con su propia duración (7 a 13 s), subida, rompiente y espuma. **Lluvia:** gotas sueltas de tamaño y posición distintos
  sobre un fondo suave que varía. Ninguna debe sonar a estática.
- **Primero, la muestra:** 30 s de cada una en `data/audio/muestras/`, fuera de git. Solo se generan completas y se suben a R2 las que Luis apruebe
  al oírlas. Si olas o lluvia no convencen tras dos intentos, se decide entre grabaciones de dominio público o dejarlas fuera.

## 8. Lo que recibe el Bloque 2

**Plugin**

- `AudioEnginePlugin.kt` (`@CapacitorPlugin(name = "AudioEngine")`) y `AudioEngineService.kt` en `app.brazada`, registrados en `MainActivity` antes
  de `super.onCreate()`. Cumple el mismo contrato y emite `state`.
- `media3-exoplayer` y `media3-session`, permiso `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, servicio de tipo `mediaPlayback` y nueva versión del APK.
- Solo acepta rutas `/audio/…` válidas y las une al dominio de la app: nunca una URL completa que mande la web.

**Pistas para dormir:** siguen al cerrarse la actividad. No copiar `RestTimerPlugin.handleOnDestroy`, que para el servicio.

**Rutinas, con controles nativos.** Cambia lo previsto antes: la música de entreno también pasa por el plugin, porque es la única forma de tener
controles en Android.

- El plugin crea la sesión multimedia de la rutina, con el ejercicio como título. Los botones de audífonos y de la pantalla bloqueada llegan a la
  web como evento `command`: `play`, `pause`, `next` o `previous`. La web decide, igual que hoy con `setupWorkoutMediaSession`: pausar es pausar
  la rutina, no solo la música.
- Con «Ninguna» y «Controlar con audífonos» activo, la sesión existe sin música. Comprobar primero en el teléfono si Android le entrega los
  botones; si exige audio sonando, el silencio lo pone el plugin.
- La música baja con la voz por `setVolume(volumen, ms)`: la rampa corre en el lado nativo, así el puente solo lleva dos órdenes por voz.
- La voz sigue en Web Audio. Comprobar que no le quita el foco de audio a la pista nativa.
- Al salir de la rutina, la sesión y la música terminan. Si se cierra la actividad, también: solo dormir sigue.
- `canUseMediaKeys()` pasa a ser verdadero si el plugin está disponible. Un APK anterior conserva el motor web, sin ese ajuste.

## Cómo se comprueba

Pruebas automáticas de cada parte, más esto en un teléfono Android antes de darlo por bueno:

- Música, voz y cuenta atrás juntas, con y sin audífonos.
- Pausar y seguir desde los audífonos y la pantalla bloqueada, con música y sin ella: **no funciona en Android**; pasa al Bloque 2.
- Música con la pantalla bloqueada: durante una serie siguió sonando 70 s, sin silenciarse. Falta comprobarlo en un descanso.
- Una llamada u otra app con sonido a media rutina: otra app de música sí la corta. Ver si vuelve sola tras una llamada.
- Las 22 frases, oídas una por una.

No hay migraciones. Generar clips, subir pistas y desplegar piden permiso aparte.
