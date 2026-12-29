# Bloque 1: audio. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entrenar con música de fondo y voz encima, arreglar los controles de audífonos, avisar la revisión del domingo y dejar listo el contrato que usará Media3.

**Architecture:** Un adaptador reproduce solo pistas largas; en este bloque lo cumple un `HTMLAudioElement`. Un módulo pequeño sabe cuándo habla cualquier voz y otro baja la música con eso. Qué frase motivadora toca lo decide una función pura; suena por el reproductor de clips que ya existe.

**Tech Stack:** Preact, Web Audio, Workbox, Hono, R2, `@capacitor/local-notifications`, Python 3.12 con numpy y `afconvert` para generar audio.

**Spec:** [Bloque 1: audio](../specs/2026-12-28-bloque-1-audio-design.md)

## Global Constraints

- Código, comentarios, pruebas y commits en español. Commits por ruta en la rama `feat/bloque-1-audio`, sin push. Se une a `main` al terminar la tarea 11 con todo en verde.
- Sin despliegue, sin subir a R2 y sin instalar paquetes de Python hasta que Luis lo autorice en cada caso.
- `src/web/voz-manifest.json` solo cambia al correr `scripts/voz/generar.py`.
- La CSP de `public/_headers` no cambia.
- Ninguna frase habla de peso, calorías, cuerpo ni culpa.
- Bajada para dormir: 30 s. Música con voz: 30 %, 150 ms al bajar, 500 ms al volver; espera de 600 ms, o de 5 s si las voces van seguidas (menos de 8 s entre una y otra).
- Cada tarea termina con `npm run check && npm run lint && npm run fmt:check` sin errores, además de sus pruebas.

## Review Focus

1. La persona cambia el volumen mientras habla la voz: al terminar queda el volumen nuevo, no el anterior (tarea 5).
2. La voz del sistema nunca avisa que terminó (pasa en WebView): la música no se queda baja para siempre (tarea 4).
3. Pausar mientras la pista todavía carga: no empieza a sonar después (tarea 3).
4. Sin conexión y sin la pista guardada: nota visible y la rutina sigue (tareas 3 y 6).
5. Tocar «empezar» mientras suena la frase de arranque: gana la cuenta atrás (tarea 7).

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `src/shared/audio-tracks.ts` | Tipos y catálogo de pistas |
| `src/worker/r2-media.ts` | Servir un objeto de R2 con Range |
| `src/worker/audio/routes.ts` | Ruta `/audio/:file` |
| `src/web/audio-cache.ts` | Caché de pistas |
| `src/web/audio-engine/types.ts`, `active.ts`, `web.ts`, `index.ts` | Contrato, bandera de pista activa, motor web y elección |
| `src/web/voice-activity.ts` | Saber si alguna voz suena o está pedida |
| `src/web/audio-engine/ducking.ts` | Bajar la música con la voz |
| `src/web/use-workout-music.ts`, `src/web/components/WorkoutMusic.tsx` | Música de la rutina y su ajuste |
| `src/shared/motivation.ts`, `src/web/motivation.ts` | Qué frase toca y decirla |
| `scripts/audio/generar.py` | Generar pistas y muestras |

---

### Task 1: Controles de audífonos con `blob:`

**Files:** Modify `src/web/workout-audio.ts` (`silentWav`, `startMediaKeepAlive`). Test `test/web/media-keepalive.test.ts`, `test/web/csp.test.ts`.

- [ ] **Step 1: Pruebas que fallan.** En `media-keepalive.test.ts`, con `URL.createObjectURL` simulado (`() => 'blob:silencio'`) y capturando `this.src` en `play`. La URL se guarda en el módulo: usar `vi.resetModules()` e importar `workout-audio` dentro de la prueba.

```ts
it('el audio silencioso es blob:, porque la CSP bloquea data:', () => {
  startMediaKeepAlive();
  expect(playedSrc).toBe('blob:silencio');
  const blob = createObjectURL.mock.calls[0]![0] as Blob;
  expect(blob.type).toBe('audio/wav');
  expect(blob.size).toBe(44 + 8000 * 6);
  stopMediaKeepAlive();
  startMediaKeepAlive();
  expect(createObjectURL).toHaveBeenCalledTimes(1);
});
```

En `csp.test.ts`: `media-src` es exactamente `'self' blob:` y ningún `.ts` o `.tsx` de `src/web` contiene `data:audio`. `walkTsx` pasa a aceptar la extensión.

- [ ] **Step 2:** `npx bun test --isolate test/web/media-keepalive.test.ts test/web/csp.test.ts`. Expected: FAIL, `data:audio/wav` en vez de `blob:`.
- [ ] **Step 3:** `silentWav(): string` devuelve `URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))`, guardado en `silentWavUri`. No se revoca: vive lo que la página.
- [ ] **Step 4:** Repetir las pruebas. Expected: PASS.
- [ ] **Step 5:** Commit `fix(entreno): los controles de audífonos vuelven a funcionar con la CSP`.

### Task 2: Ruta `/audio` y caché

**Files:** Create `src/shared/audio-tracks.ts`, `src/worker/r2-media.ts`, `src/worker/audio/routes.ts`, `src/web/audio-cache.ts`. Modify `src/worker/exercises/videos.ts`, `src/worker/index.ts`, `src/worker/env.ts` (comentario), `src/web/sw.ts`, `wrangler.jsonc`. Test `test/worker/audio.test.ts`, `test/web/audio-cache.test.ts`.

**Interfaces — Produces:**
- `AudioTrack`, `AudioTrackKind`, `AUDIO_TRACKS`, `tracksOf(kind)`, como en el diseño.
- `serveR2Media(c: Context<AppEnv>, bucket: R2Bucket, key: string, contentType: string): Promise<Response>`
- `AUDIO_FILE_RE`, `audioRoutes`
- `AUDIO_CACHE = 'brazada-audio-v1'`, `AUDIO_CACHE_MAX = 8`, `handleAudioFetch(request: Request, cache: Cache, fetcher?: typeof fetch): Promise<Response>`, `prefetchTrack(track: AudioTrack): Promise<void>` (nunca lanza)

- [ ] **Step 1: Pruebas del Worker**, con el bucket falso de `exercise-videos.test.ts` y la clave `audio/olas-1234abcd.m4a`:
  - `GET /audio/olas-1234abcd.m4a`: 200, `audio/mp4`, `immutable`, `nosniff`.
  - `Range: bytes=2-4`: 206 y `bytes 2-4/10`. `bytes=99-`: 416 y `bytes */10`.
  - `HEAD`: 200 sin cuerpo y con `content-length`.
  - `/audio/olas.m4a`, `/audio/olas-1234abcd.mp4`, `/audio/..%2Fx-1234abcd.m4a` y una pista inexistente: 404 sin HTML.
  - Sin sesión responde igual.
- [ ] **Step 2: Pruebas del caché:** guardada responde 200 y 206 con `navigator.onLine = false`; sin guardar, pasa la petición **con** su `Range` y no escribe en el caché; `prefetchTrack` guarda `audio/mp4` y no guarda `text/html`; con 9 pistas quedan 8.
- [ ] **Step 3:** `npx vitest run test/worker/audio.test.ts` y `npx bun test --isolate test/web/audio-cache.test.ts`. Expected: FAIL, módulos inexistentes.
- [ ] **Step 4:** Mover a `serveR2Media` el cuerpo del manejador de `videos.ts` y usarlo en ambas rutas. `handleAudioFetch` reutiliza `synthesizeRangeResponse`. Añadir `app.route('/audio', audioRoutes)`, `"/audio/*"` en `run_worker_first`, `/^\/audio\//` en `denylist` y un `fetch` en `sw.ts` como el de `/ex-video/`.
- [ ] **Step 5:** Repetir, más `npx vitest run test/worker/exercise-videos.test.ts` y `npx bun test --isolate test/web/video-cache.test.ts` **sin modificarlas**. Expected: PASS.
- [ ] **Step 6:** Commit `feat(audio): ruta y caché para pistas largas`.

### Task 3: Contrato y motor web

**Files:** Create `src/web/audio-engine/{types,active,web,index}.ts`. Modify `src/web/workout-audio.ts`, `src/web/breath/use-run.ts`, `src/web/breath/use-intense-run.ts`, `src/web/screens/ReproductorPiscina.tsx`, `src/web/db/local.ts` (`clearLocalData`). Test `test/web/audio-engine.test.ts`.

**Interfaces — Produces:**
- `AudioEngineState`, `AudioEngineAdapter`, como en el diseño.
- `active.ts`, sin dependencias: `setTrackActive(on: boolean): void`, `isTrackActive(): boolean`
- `createWebAudioEngine(): AudioEngineAdapter`, `SLEEP_FADE_MS = 30_000`
- `getAudioEngine(kind: AudioTrackKind): AudioEngineAdapter` (misma instancia web para ambos), `stopTracks(): Promise<void>`

- [ ] **Step 1: Pruebas**, con temporizadores falsos y `play`/`pause` de `HTMLMediaElement` simulados:
  - `play` pone `src`, `loop` y volumen; pasa por `loading` y `playing`. Otra pista reemplaza la primera con un solo elemento.
  - `play` rechazado con `NotAllowedError`: `error: 'bloqueado'`. Evento `error` sin conexión: `'sin_conexion'`; con conexión: `'no_disponible'`. Ningún método lanza.
  - **Pausar mientras carga:** `pause()` antes de que `play()` resuelva deja `paused` y el elemento detenido.
  - `sleepMs: 60_000` a volumen 0.8: a los 30 s sigue en 0.8; a los 45 s, 0.4 (±0.05); a los 60 s, `idle` y `sleepAt: null`.
  - `sleepMs: 10_000`: a los 5 s, la mitad del volumen. `setSleepTimer(null)` a media bajada: vuelve a 0.8.
  - Durante `stop({ fadeMs: 4000 })`, un `setVolume` no cambia nada; un `play` nuevo cancela la bajada y suena al volumen pedido.
  - Tras cancelar `subscribe`, no llegan más avisos.
  - `isTrackActive()` es `true` en `loading`, `playing` y `paused`; `false` en `idle` y `error`. Con pista activa, `startMediaKeepAlive()` no reproduce nada, y `play` detiene el audio silencioso que hubiera.
- [ ] **Step 2:** `npx bun test --isolate test/web/audio-engine.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar. Los cambios graduales calculan el volumen desde la hora, cada 50 ms, y el sueño se comprueba también en `timeupdate`: así un temporizador atrasado no alarga la bajada. El volumen del estado es el elegido, no el que resulta de la bajada para dormir. Al empezar a sonar, `prefetchTrack(track)`, salvo con ahorro de datos.
- [ ] **Step 4:** `stopTracks()` al empezar una respiración guiada (`start` de `use-run.ts`), una intensa (`start` de `use-intense-run.ts`), al montar `ReproductorPiscina` y en `clearLocalData`. Añadir una prueba por cada uno.
- [ ] **Step 5:** Repetir, más `test/web/breath-audio.test.ts`, `test/web/reproductor-piscina.test.tsx` y `test/web/media-keepalive.test.ts`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(audio): contrato de pistas largas y motor web`.

### Task 4: Saber cuándo habla la voz

**Files:** Create `src/web/voice-activity.ts`. Modify `src/web/voz-clips.ts`, `src/web/workout-audio.ts`. Test `test/web/voice-activity.test.ts`, `test/web/voz-clips.test.ts`.

**Interfaces — Produces:**
- `beginVoice(maxMs?: number): () => void`. Marca una voz desde que se pide; devuelve cómo terminarla. Llamarla dos veces no resta dos. Se termina sola a los `maxMs`, 15 000 por defecto.
- `isVoiceActive(): boolean`, `subscribeVoice(fn: (active: boolean) => void): () => void`. Avisa solo al cambiar.
- `playCue(ctx, url, gain, onlyIfIdle = false): Promise<number>`: segundos que sonará, 0 si se calló.

- [ ] **Step 1: Pruebas:** dos voces encimadas avisan una vez al empezar y una al terminar la última; `speakEs` marca activa antes de cargar el clip; `stopSpeech` la termina; un clip que falla y pasa a la voz del sistema no la deja activa; si `onend` nunca llega, termina a los 15 s; `playCue(..., true)` con una voz pedida devuelve 0 y no crea fuente; `speakCue` se comporta igual que hoy.
- [ ] **Step 2:** `npx bun test --isolate test/web/voice-activity.test.ts test/web/voz-clips.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar. `playClips` y `playCue` terminan la voz al acabar el audio programado, al fallar o en `stopClips`; `speakSynth`, en `onend`, `onerror` y `stopSynth`.
- [ ] **Step 4:** Repetir, más `test/web/voz-movimiento.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(voz): saber cuándo hay una voz sonando`.

### Task 5: Bajar la música con la voz

**Files:** Create `src/web/audio-engine/ducking.ts`. Test `test/web/ducking.test.ts`.

**Interfaces — Consumes:** `AudioEngineAdapter.setVolume`, `subscribeVoice`, `isVoiceActive`. **Produces:** `attachDucking(engine: AudioEngineAdapter, base: number): { setBase(volume: number): void; volumeNow(): number; detach(): void }`. `volumeNow()` es el volumen con el que debe empezar una pista: 30 % si hay voz o espera, el elegido si no.

- [ ] **Step 1: Pruebas**, con un motor falso y volumen 0.5:
  - Una voz aislada: `setVolume(0.15, 150)`. Termina: nada durante 600 ms y luego `setVolume(0.5, 500)`.
  - Voces de 1 s cada 4 s: tras la segunda, no sube hasta 5 s después de la última. La primera sí puede subir una vez.
  - Una voz 8 s o más después de la anterior vuelve a contar como aislada.
  - `setBase(0.8)` mientras habla: no cambia nada hasta el final, que es `setVolume(0.8, 500)`. Sin voz: `setVolume(0.8, 0)` al momento.
  - Conectar con una voz ya sonando baja de inmediato. Tras `detach()`, ninguna llamada más, tampoco para devolver el volumen.
- [ ] **Step 2:** `npx bun test --isolate test/web/ducking.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar con `DUCK = { factor: 0.3, downMs: 150, holdMs: 600, runHoldMs: 5000, runGapMs: 8000, upMs: 500 }`.
- [ ] **Step 4:** Repetir. Expected: PASS.
- [ ] **Step 5:** Commit `feat(audio): la música baja cuando habla la voz`.

### Task 6: Música en la rutina guiada

**Files:** Create `src/web/use-workout-music.ts`, `src/web/components/WorkoutMusic.tsx`. Modify `src/web/screens/ReproductorRutina.tsx` (hook, «Sonido», `enterSummary`, `toggleMediaKeys`). Test `test/web/musica-rutina.test.tsx`.

**Interfaces — Produces:**

```ts
export function useWorkoutMusic(o: {
  running: boolean; // !paused && startedAtMs != null && phase !== 'summary'
  finished: boolean; // phase === 'summary'
  mediaKeys: boolean;
  tracks?: AudioTrack[]; // por defecto tracksOf('workout')
}): {
  tracks: AudioTrack[]; trackId: string | null; choose(id: string | null): void;
  volume: number; setVolume(v: number): void; failed: boolean;
};
```

Preferencias: `brazada.player_music` (id) y `brazada.player_music_volume` (0 a 1, por defecto 0.5).

- [ ] **Step 1: Pruebas**, con dos pistas `workout` de ejemplo:
  - Al montar con una pista `sleep` sonando, la detiene.
  - Con una pista recordada, empieza cuando `running` pasa a `true`, en bucle; pausar la pausa y seguir la reanuda sin empezar de cero.
  - Empezar o cambiar de pista mientras cuenta la voz (lo normal al tocar empezar): `play` recibe `volumeNow()`, 0.15, y sube al terminar.
  - `finished`: primero `detach()` y luego `stop({ fadeMs: 4000 })`. Que acabe «Rutina terminada. Buen trabajo.» a media bajada no sube la música. Desmontar: igual, sin bajada.
  - Un id guardado que ya no existe cuenta como «Ninguna».
  - Elegir «Ninguna» en marcha con `mediaKeys`: espera a que `stop()` termine y entonces el audio silencioso suena de verdad. Si la pista falla, también vuelve.
  - Error del motor: aparece «No se pudo cargar la música. Tu rutina sigue.» y los botones de la rutina responden.
  - En la pantalla: sin pistas no hay «Música de fondo»; con ellas, botones con `aria-pressed` y control de volumen con etiqueta.
- [ ] **Step 2:** `npx bun test --isolate test/web/musica-rutina.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implementar. El reproductor pasa las pistas por defecto; `WorkoutMusic` recibe lo que devuelve el hook. Los botones siguen el patrón `chips` de «Voz de movimiento».
- [ ] **Step 4:** Repetir, más `reproductor-rutina`, `reproductor-fricciones` y `workout-audio` de `test/web`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(entreno): música de fondo en la rutina guiada`.

### Task 7: Voz motivadora

**Files:** Create `src/shared/motivation.ts`, `src/web/motivation.ts`. Modify `src/web/components/RhythmStage.tsx`, `src/web/screens/ReproductorRutina.tsx`, `scripts/voz/generar.py`. Test `test/shared/motivation.test.ts`, `test/web/motivation.test.ts`, `test/web/voz-manifest.test.ts`.

**Interfaces — Consumes:** `playCue(..., true)`, `isVoiceActive`, `clipsFor`, `prefetchClips`. **Produces:**

```ts
// src/shared/motivation.ts
export type Moment = 'arranque' | 'esfuerzo' | 'descanso' | 'cierre';
export const MOTIVATION: Record<Moment, readonly string[]>; // las 22 del diseño, en ese orden
export const MOTIVATION_MAX_S: Record<Moment, number>; // esfuerzo 1.2; los demás 3.5
export const MOTIVATION_GAP_MS = 60_000;
/** Repetición tras la que cabe una frase; null si no cabe en la serie. */
export function effortRep(o: { target: number; repSeconds: number; namesNext: (rep: number) => boolean }): number | null;
/** Segundo de una meta por tiempo; null con menos de 30 s. */
export function effortSecond(goalS: number): number | null;
export function restAllows(o: { totalS: number; leftS: number }): boolean;
export function pickPhrase(moment: Moment, last: string | null, random: number): string;

// src/web/motivation.ts
export function motivationReady(): boolean; // existen los 22 clips
export function loadMotivation(): boolean;
export function saveMotivation(on: boolean): void;
/** Descarga el clip elegido antes de pedirlo. Sin `AudioContext` en marcha no pide nada. */
export type Motivator = { say(moment: Moment): Promise<boolean>; newSet(): void; newRest(): void };
export function createMotivator(allowed: () => boolean, now?: () => number, random?: () => number): Motivator;
```

- [ ] **Step 1: Pruebas puras:** 5, 6, 7 y 4 frases, 22 distintas; ninguna contiene `/peso|kilo|calor|quem|grasa|cuerpo|flac|gord|culpa/i`; `effortRep({ target: 10, repSeconds: 3, namesNext: () => false })` es 4; con `target: 7`, `repSeconds: 2.9` o `namesNext: () => true`, `null`; con `target: 8`, 3; `effortSecond(30)` es 12 y `effortSecond(29)`, `null`; `restAllows` es `false` con total 29, a los 7 s y con 10 s restantes, y `true` con total 60 y 50 restantes; `pickPhrase` nunca devuelve `last` para `random` 0, 0.5 y 0.999.
- [ ] **Step 2: Pruebas del motivador:** no habla si `allowed()` es `false`, si hay una voz activa, dos veces en la misma serie o descanso, ni antes de 60 s; `arranque` y `cierre` no esperan; una frase que `playCue` calló no cuenta; nunca llama a `speechSynthesis.speak`; con el caché vacío y una descarga de 2 s, el arranque suena si nadie habló entre tanto; con el audio suspendido devuelve `false` y `isVoiceActive()` sigue en `false`.
- [ ] **Step 3:** `npx bun test --isolate test/shared/motivation.test.ts test/web/motivation.test.ts`. Expected: FAIL. Implementar y repetir. Expected: PASS.
- [ ] **Step 4: Conectar y probar en `reproductor-rutina.test.tsx`:** `RepStage` recibe `onEffort?: () => void` y lo llama 150 ms después de que termine la voz del número en `effortRep` (`subscribeVoice`), si sigue corriendo y han pasado menos de 1.5 s desde el número; el reproductor llama a `say` en las series por tiempo, los descansos, al abrir una rutina nueva y al completarla. `allowed()` exige ajuste activo, «Voz», sin modo suave, sin «Silbato fuerte», sin pausa y con la app visible.
  - Una rutina recuperada no dice arranque. `finishEarly` no dice cierre; completarla sí, cuando termina «Rutina terminada. Buen trabajo.».
  - **Con el `playCue` real** y un clip de número de 1 s: en una serie de 10 a 4 s por repetición, la frase suena entre el 4 y el 5 y no pisa ninguno.
  - Tocar empezar durante el arranque: `stopClips` lo corta y suena «3».
  - En modo suave o sin clips no aparece el ajuste. Al activarlo, los clips se precargan.
- [ ] **Step 5:** En `generar.py`, `MOTIVATION` con las 22 frases y sus máximos, recortadas con `trim` y revisadas en el aviso `REVISAR`. En `voz-manifest.test.ts`: cada frase de `MOTIVATION` está en `generar.py`; las que ya tienen clip respetan su máximo.
- [ ] **Step 6:** Commit `feat(entreno): voz motivadora`. El ajuste sigue oculto hasta la tarea 9.

### Task 8: Aviso del domingo

**Files:** Modify `src/web/local-reminders.ts`, `src/web/screens/Perfil.tsx`. Test `test/web/local-reminders.test.ts`.

**Interfaces — Produces:** `LocalReminderConfig` gana `revision: string | null`.

- [ ] **Step 1: Pruebas**, con la hora fija en miércoles 6 de enero de 2027:
  - `revision: '20:00'`: 4 avisos `at`, 10, 17, 24 y 31 de enero a las 20:00 locales, ids 9006, 9016, 9026 y 9036, `/revision`.
  - Domingo 10 a las 19:00 con la revisión ya abierta (`markWeekReviewSeen`): el primero es el 17. A las 21:00 sin abrirla: también el 17.
  - Configuración guardada sin `revision`: `null` y ningún aviso nuevo.
  - Modo suave: texto neutro y `/`.
  - Con todos los recordatorios encendidos, ningún id se repite y ninguno es 9099.
- [ ] **Step 2:** `npx bun test --isolate test/web/local-reminders.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar `sundaySchedules(hhmm: string): Schedule[]` y la fila «Revisión del domingo» en Perfil, igual que «Cerrar el día», con las 20:00 propuestas.
- [ ] **Step 4:** Repetir, más las pruebas de Perfil. Expected: PASS.
- [ ] **Step 5:** Commit `feat(avisos): recordatorio de la revisión del domingo en Android`.

### Task 9: Clips de voz (necesita permiso)

- [ ] **Step 1:** Pedir permiso a Luis para instalar `kittenml[mlx]==0.9.9` y `soundfile` en `.venv-voz` y correr el generador, que reescribe `voz-manifest.json`.
- [ ] **Step 2:** Seguir `scripts/voz/README.md`. Expected: 22 archivos nuevos, ninguno borrado y sin líneas `REVISAR` de frases nuevas.
- [ ] **Step 3:** `voz-manifest.test.ts` exige ya las 22. `npx bun test --isolate test/web/voz-manifest.test.ts`. Expected: PASS.
- [ ] **Step 4:** Luis escucha las 22. Las que no convenzan se repiten o se cambian en los dos archivos.
- [ ] **Step 5:** Commit `feat(voz): clips de la voz motivadora`.

### Task 10: Pistas (dos permisos)

**Files:** Create `scripts/audio/generar.py`, `scripts/audio/README.md`. Modify `.gitignore` (`data/audio/`), `src/shared/audio-tracks.ts`. Test `test/shared/audio-tracks.test.ts`.

- [ ] **Step 1:** Pedir permiso para instalar `numpy` y `soundfile` en `.venv-audio`.
- [ ] **Step 2:** `generar.py --muestra` crea 30 s de `ruido-rosa`, `ruido-cafe`, `olas`, `lluvia`, `amanecer` y `marea` en `data/audio/muestras/`, con semilla fija. Ruidos por FFT, que empalman solos; olas y lluvia, como en el diseño; las ambientales, acordes lentos con ataque de 4 s o más. Pico máximo de −3 dBFS.
- [ ] **Step 3: Alto.** Entregar las 6 muestras a Luis y esperar su respuesta por cada una. Máximo dos intentos con olas y lluvia.
- [ ] **Step 4:** `generar.py` crea las aprobadas completas: 10 minutos, AAC a 96 kbps, `<id>-<8 del sha256>.m4a`. El script imprime las entradas de `AUDIO_TRACKS`.
- [ ] **Step 5:** Pedir permiso para subirlas, con la lista y el tamaño. Subir cada una con:

```bash
npx wrangler r2 object put "brazada-videos/audio/<archivo>" --file "data/audio/<archivo>" --content-type audio/mp4 --remote
```

- [ ] **Step 6:** Llenar `AUDIO_TRACKS`. Prueba: ids y URL únicos, URL `/audio/` + nombre válido, y duración mayor que 0. Commit `feat(audio): pistas para dormir y entrenar`.

### Task 11: Cierre

- [ ] **Step 1:** `npm run check`, `npm run lint`, `npm run fmt:check`, `npm test` y `npm run build`. Expected: todo sin fallos.
- [ ] **Step 2:** En el navegador, con el build y la CSP real: el audio silencioso suena sin errores de CSP en la consola, y la música baja con la voz.
- [ ] **Step 3:** Revisión de todo el bloque por alguien que no lo escribió.
- [ ] **Step 4:** Pedir permiso para desplegar. Las pistas deben estar en R2 antes.
- [ ] **Step 5:** Luis hace la lista del teléfono del diseño. Si la música se corta con la pantalla bloqueada, se decide antes de anunciarla.

## Orden

La 1 y la 8 no dependen de nada. 2 → 3 → 5 → 6; 4 antes de 5 y 7; 7 → 9; 9 antes de publicar la voz. La 10 puede empezar en cualquier momento, pero su último paso necesita la 2.
