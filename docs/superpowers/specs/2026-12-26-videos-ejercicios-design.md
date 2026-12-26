# Videos explicativos de ejercicios

Aprobado el 2026-12-26.

## Intención

Las animaciones SVG actuales del maniquí se perciben demasiado caricaturescas. Queremos mostrar videos MP4 cortos, fotorrealistas y en bucle, con una estética uniforme de gimnasio moderno con luz cálida (el estilo de `namnq/workout-free-videos`).

**Objetivo:** reemplazar al maniquí con video MP4 en todas las pantallas donde el ejercicio tenga clip (ficha, sugerencia, sesión, registro y reproductor guiado), saliendo desde el día 1 con **92 ejercicios** del catálogo CC0 y dejando un flujo repetible para completar los **216 restantes** por tandas en el mismo estilo sin tocar código de UI.

**No objetivo:** no sustituir la voz pregenerada ni el conteo de repeticiones del reproductor; no borrar las animaciones SVG (quedan como respaldo automático); no cambiar el catálogo de 308 ejercicios ni el esquema D1; no depender de APIs de video con suscripción ni marcas de agua.

## Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **Videos CC0 (`namnq/workout-free-videos`) + producción gradual al mismo estilo + Cloudflare R2 (elegido)** | Cubre 92 ejercicios (30 de los 47 base `ex_*`) a costo \$0, sin suscripciones ni licencias restrictivas; escala a los 308 con estética uniforme | Los 216 restantes se producen por tandas y requieren revisión visual antes de publicarse |
| Paquete 3D de pago único (MoveKit, ~\$149+) | Estética uniforme desde el día 1 | Sigue siendo modelo 3D (no persona real) y no cubre estiramientos ni ejercicios específicos de natación |
| APIs con suscripción (MuscleWiki, ExerciseDB) | Catálogos amplios y listos | Cuotas mensuales, marcas de agua o atribución obligatoria y términos que prohíben auto-hospedaje y caché offline |
| Animar directo las fotos actuales (`public/ex/*.jpg`) con IA | Aprovecha los 301 pares de fotos existentes | Conserva fondos viejos y heterogéneos en lugar del estilo uniforme elegido |

## Diseño

### 1. Almacenamiento y entrega (Cloudflare R2 dedicado)

- Nuevo bucket R2 `brazada-videos` con binding opcional `EXERCISE_VIDEOS?: R2Bucket` en `wrangler.jsonc` y `src/worker/env.ts`. Va separado de `PHOTOS` (`brazada-fotos`) para no interferir con el GC de fotos privadas en `src/worker/meals/r2-gc.ts` ni mezclar activos públicos con fotos privadas de usuarios.
- Ruta pública en el mismo origen: `GET /ex-video/:file`.
  - Se añade `/ex-video/*` a `assets.run_worker_first` en `wrangler.jsonc`.
  - Se registra antes de `requireUser` en `src/worker/index.ts`, igual que `/.well-known/assetlinks.json`.
  - `public/_headers` ya permite `media-src 'self' blob:`.
- Validación estricta de `:file`: `^[a-z0-9-]+-[a-f0-9]{8}\.mp4$` (incluye los primeros 8 caracteres del `sha256`, igual que los clips hash de `voz-manifest.json`, para poder reemplazar un video en Fase 2 sin dejar usuarios atrapados con la versión anterior en caché).
- Soporte completo de HTTP `Range`: respuestas `206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range`, `ETag` y `Cache-Control: public, max-age=31536000, immutable` (indispensable para reproducción y bucle en iOS Safari y WebView).
- Si `EXERCISE_VIDEOS` no está configurado o el objeto no existe, responde `404` para que el cliente caiga al respaldo SVG.
- Los archivos `.mp4` **no** se versionan en git (`public/ex-video/` se añade a `.gitignore` si se usa como carpeta de trabajo local) ni se empaquetan en el APK de Android.

### 2. Manifiesto de videos (sin migración D1)

- Archivo fuente: `data/exercise-videos.csv` con columnas `exercise_id,slug,source,source_ref,sha256,duration_s,hold_at_s`:
  - `source`: `wfv` o `custom`.
  - `source_ref`: identificador/ruta del archivo origen (p. ej. el `slug` exacto en `namnq/workout-free-videos`).
  - `sha256`: huella del MP4; sus primeros 8 caracteres forman el nombre en R2 (`<slug>-<sha8>.mp4`).
  - `hold_at_s`: opcional; segundo exacto del MP4 donde pausar en posturas sostenidas (ninguno de los 92 clips de Fase 1 es postura estática).
- Script `scripts/build-exercise-videos.ts`: valida que cada `exercise_id` exista en las migraciones, que `slug` cumpla `^[a-z0-9-]+$`, que `sha256` sea hex válido y que `duration_s > 0`, y genera `src/shared/exercise-videos.ts` con:
  - `videoOf(id: string): ExerciseVideo | undefined` (`{ url: '/ex-video/<slug>-<sha8>.mp4', slug, duration_s, source, hold_at_s? }`).
- El mapeo inicial de 92 ejercicios (incluyendo los 4 pares que comparten clip para completar 88 MP4 únicos) se genera en `data/exercise-videos.csv` y se revisa explícitamente antes de subir a R2.
- Agregar o reemplazar una tanda solo requiere subir el MP4 con su nuevo hash al bucket, actualizar el CSV y regenerar el manifiesto.

### 3. Reproducción en ficha, sugerencia, sesión y registro

- En `src/web/components/ExerciseImages.tsx` + nuevo componente `ExerciseVideo.tsx`.
- Prioridad de visualización: **Video MP4** (`videoOf(id)`) → **Animación SVG** (`animationOf(id)`) → **Fotos JPG**.
- Atributos del reproductor: `<video muted loop playsInline autoPlay preload="metadata" poster={images[0]}>`.
- Controles iguales a los actuales: **Lento** (`playbackRate = 0.5`) y **Pausar/Reproducir** (`❚❚`/`▶`).
- Pausa automática fuera de pantalla mediante `IntersectionObserver`.
- En `FichaEjercicio`, se mantiene el botón «Ver fotos» cuando el ejercicio tiene fotos.
- Con `prefers-reduced-motion: reduce`, el video empieza pausado en el póster/primer fotograma y solo se reproduce cuando la persona toca ▶.
- Si el video falla al cargar (`onError`, por ejemplo sin conexión y sin caché), cae automáticamente a `ExerciseAnim` (respaldo offline inmediato).

### 4. Reproducción en el reproductor guiado con ritmo (`RhythmStage.tsx`)

- **`RepStage`:** cuando existe video y carga bien, reemplaza al SVG dentro del escenario (`stage-figure`).
  - El conteo de repeticiones (`rhythmOf` / `repAt`), el anillo, la voz y la vibración siguen gobernados por el reloj del ritmo actual, para no perder precisión si el video tarda en cargar o al volver de segundo plano.
  - Velocidad: el video corre en bucle libre a su velocidad natural multiplicada por `TEMPO_RATE[tempo]` (lento `0.75`, normal `1`, rápido `1.3`) como referencia visual, sin forzar sincronía de fase con cada repetición contada (evita aceleraciones antinaturales en clips de 7–12 s).
  - Estado de reproducción: igual que hoy el SVG en `RhythmStage.tsx`, corre en bucle como demostración siempre que no esté pausado ni con `prefers-reduced-motion` (incluyendo `idle`, `count` y `tempo === 'off'`). Se pausa cuando la rutina está en pausa (`paused`), la serie terminó (`done`) o la persona tiene `prefers-reduced-motion`.
- **`TimedStage`:** para posturas sostenidas con `hold_at_s` definido y el cronómetro corriendo (`holding`), el video salta a `hold_at_s` y se pausa para no distraer (en vez de usar `steadyAt`, que pertenece a la línea de tiempo del SVG). En ejercicios dinámicos por tiempo corre en bucle y se pausa si la rutina se pausa. Ninguno de los 92 clips de Fase 1 es postura estática.
- Ante error de carga o falta de caché offline, cae al maniquí SVG sin interrumpir la serie.

### 5. Caché sin conexión (`src/web/sw.ts` + precarga de sesión)

- Los videos **no** entran en el precache inicial del Service Worker.
- Caché dedicado `brazada-ex-video-v1` (cache-first, FIFO con tope alrededor de 80 clips ≈ 35 MB).
- Compatibilidad con `Range` en iOS Safari offline: el SW guarda respuestas completas `200 OK` (pidiendo sin cabecera `Range`) y sintetiza `206 Partial Content` desde el `Blob` cacheado cuando el navegador solicita un rango.
- Al abrir una rutina guiada (`ReproductorRutina`), se precargan en segundo plano (sin bloquear) los videos de los ejercicios de esa sesión y se purgan del caché entradas de versiones anteriores cuyo `<slug>-<sha8>.mp4` ya no esté en el manifiesto, siguiendo el patrón de `prefetchClips` en `src/web/voz-clips.ts`.

### 6. Miniaturas en listas

- `Ejercicio.tsx`, `BuscarEjercicio.tsx` y `SwapExercise.tsx` siguen usando imágenes estáticas (`images[0]`), nunca `<video>`, para mantener las listas ligeras.
- Enlazar o generar miniaturas faltantes para los 4 ejercicios con `images = '[]'` (`ex_remo_invertido`, `ex_colgarse`, `ex_dominada_escapular`, `ex_dominada_negativa`) queda fuera de la Fase 1 y se trata en un cambio aparte.

### 7. Carga inicial (92 ejercicios CC0) y producción gradual de los 216 restantes

- **Fase 1 (día 1):** `scripts/sync-exercise-videos.ts` descarga los 88 MP4 únicos (~35.9 MB) desde `namnq/workout-free-videos` fijado a un commit/tag explícito (definido al armar el plan), verifica su `sha256` contra `exercises.json` del propio repositorio y los sube a `brazada-videos` con nombre `<slug>-<sha8>.mp4` vía `wrangler r2 object put --remote`.
- **Fase 2 (216 restantes, por tandas):** guía y script de normalización con lista priorizada empezando por los **17 ejercicios base (`ex_*`)** faltantes:
  - `ex_plancha`, `ex_plancha_lateral`, `ex_bird_dog`, `ex_burpees`, `ex_zancadas`, `ex_crunch`, `ex_kettlebell_swing`, `ex_rot_externa`, `ex_rueda`, `ex_pallof`, `ex_press_frances`, `ex_elev_piernas`, `ex_salto_cajon`, `ex_ligas_streamline`, `ex_colgarse`, `ex_dominada_escapular`, `ex_dominada_negativa`.
  - Flujo en 2 pasos con herramientas gratuitas:
    1. Generar cuadro(s) de pose usando un fotograma de los videos CC0 como referencia de estilo (mismo gimnasio cálido y atleta).
    2. Animar a bucle MP4 720p con **Wan 2.2 FLF2V (Hugging Face Spaces)** / Kling / Hailuo, y normalizar con `ffmpeg` (`1280x720`, H.264 `yuv420p`, `-an`, `-movflags +faststart`, objetivo ≤600 KB) antes de subir al bucket.

## Límites y lo que no debe pasar

- Nunca mostrar un cuadro roto o vacío si falta el video o no hay red: respaldo automático al maniquí SVG.
- Ningún `.mp4` entra a git ni al APK de Android.
- El GC de fotos privadas (`r2-gc.ts`) no toca `brazada-videos`.
- Ningún video tiene audio (`muted` y sin pista de audio) y todos respetan `prefers-reduced-motion`.
- Las peticiones `Range` funcionan online y offline (iOS Safari y Android WebView).
- El conteo de repeticiones en `RhythmStage` no depende de que el video termine de cargar.

## Pruebas previstas

- **Manifiesto:** los 92 `exercise_id` existen en migraciones, cada `slug` es válido y `duration_s > 0`.
- **Worker `GET /ex-video/:file`:** validación de nombre, `200`, `206 Partial Content` con `Range`, `Cache-Control: immutable` y `404` cuando falta el objeto o el binding.
- **UI (`ExerciseVideo`, `ExerciseImages`, `RhythmStage`):** prioridad video → SVG → fotos, pausa/lento, `prefers-reduced-motion`, pausa fuera de pantalla, `playbackRate` en `RepStage` y respaldo automático a SVG ante `error`.
- **Service Worker:** caché FIFO `brazada-ex-video-v1` y respuesta `206` sintetizada desde caché.

## Queda a criterio de quien implementa

- Encuadre y recorte CSS exacto del `<video>` dentro del anillo de `RhythmStage` (circular o tarjeta redondeada dentro del anillo).
- Tope exacto del caché FIFO (rango de 60 a 100 videos).
- Nombres exactos de flags del script de sincronización a R2.
- Commit/tag exacto de `namnq/workout-free-videos` a fijar en el script de Fase 1.
