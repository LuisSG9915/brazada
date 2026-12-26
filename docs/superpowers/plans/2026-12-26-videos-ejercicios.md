# Videos explicativos de ejercicios — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar al maniquí SVG con videos MP4 fotorrealistas en bucle (92 ejercicios CC0 desde el día 1) en todas las pantallas de ejercicio y en el reproductor guiado con ritmo, servidos desde un bucket Cloudflare R2 dedicado con soporte HTTP `Range` online y offline, respaldo automático al SVG, y un flujo repetible para producir los 216 restantes por tandas.

**Architecture:** Un manifiesto estático `data/exercise-videos.csv` se compila a `src/shared/exercise-videos.ts` (sin migración D1) con nombres con hash `<slug>-<sha8>.mp4`. Un bucket R2 dedicado (`brazada-videos`) sirve los clips por `GET /ex-video/:file` fuera de `/api/*` con soporte completo `Range` (`206`), y el Service Worker (`brazada-ex-video-v1`) cachea respuestas `200` completas y sintetiza `206` offline. La UI usa prioridad Video MP4 → Animación SVG → Fotos JPG, con caída silenciosa al SVG ante errores o falta de red y sin acoplar el conteo de repeticiones a la carga del video.

**Tech Stack:** TypeScript, Preact 11, Hono 5, Cloudflare Workers + R2, Workbox / Service Worker Cache API, Vitest (`worker` + `web` projects), `tsx`, `wrangler`.

**Spec:** [docs/superpowers/specs/2026-12-26-videos-ejercicios-design.md](../specs/2026-12-26-videos-ejercicios-design.md)

## Global Constraints

- Cero archivos `.mp4` en git (`public/ex-video/` en `.gitignore`) ni empaquetados en el APK de Android.
- Bucket R2 dedicado `brazada-videos` con binding opcional `EXERCISE_VIDEOS?: R2Bucket`, separado de `PHOTOS` (`brazada-fotos`); `src/worker/meals/r2-gc.ts` nunca lo toca.
- Sin migración de esquema D1 ni cambios al catálogo de 308 ejercicios.
- Nombres de objeto y URL con hash de contenido: `/ex-video/<slug>-<sha8>.mp4` (`^[a-z0-9-]+-[a-f0-9]{8}\.mp4$`) con `Cache-Control: public, max-age=31536000, immutable`.
- Todos los videos son `muted`, `loop`, `playsInline` y sin pista de audio (`-an`), y respetan `prefers-reduced-motion: reduce`.
- HTTP `Range` (`206 Partial Content`) funciona tanto online (Worker) como offline (Service Worker) para iOS Safari y Android WebView.
- Ante falta de video, error de carga o ausencia de red/caché, caída automática a `ExerciseAnim` / SVG sin mostrar un cuadro roto ni interrumpir la rutina.
- El conteo de repeticiones (`rhythmOf` / `repAt`), el anillo, la voz y la vibración en `RhythmStage` no dependen de que el video termine de cargar.
- En `RepStage`, el video corre en bucle libre a su velocidad natural × `TEMPO_RATE[tempo]` (`0.75` / `1` / `1.3`), se comporta igual que el SVG en `idle`/`count`/`tempo === 'off'`, y se pausa en `paused`, `done` o `prefers-reduced-motion`.
- En `TimedStage`, si `hold_at_s` está definido y `holding` es verdadero, el video salta a `hold_at_s` y se pausa (no se usa `steadyAt` del SVG).
- Miniaturas en listas (`Ejercicio.tsx`, `BuscarEjercicio.tsx`, `SwapExercise.tsx`) siguen usando `images[0]`; los 4 ejercicios con `images = '[]'` quedan fuera de Fase 1.

## Review Focus

1. Peticiones HTTP `Range` de iOS Safari (`bytes=0-1`, abiertos `bytes=N-`, sufijos `bytes=-N`, fuera de rango `416`) deben devolver el código, `Content-Range`, `Content-Length` y bytes exactos tanto en el Worker (`src/worker/exercises/videos.ts`) como sintetizadas desde el caché del Service Worker (`src/web/video-cache.ts`).
2. Un video ausente (404) o sin conexión sin caché dispara `error` en `<video>`: `ExerciseImages`, `RepStage` y `TimedStage` deben caer al SVG sin perder el contador de repeticiones ni el cronómetro.
3. Si el Worker o fallback SPA devuelve `200 text/html` para `/ex-video/...`, el Service Worker no debe guardarlo en `brazada-ex-video-v1`, y `NavigationRoute` debe excluir `/^\/ex-video\//`.
4. Al reemplazar un clip en Fase 2 cambia `<sha8>`; `prefetchVideos` debe purgar entradas `/ex-video/` obsoletas que ya no estén en `VIDEO_URLS`.
5. Si el navegador rechaza `video.play()` (política de autoplay) o está activo `prefers-reduced-motion`, no debe haber promesas rechazadas sin capturar y el video debe empezar pausado.

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `scripts/exercise-videos-lib.ts` | Tipos, validación y generación de `src/shared/exercise-videos.ts` desde `data/exercise-videos.csv` |
| `scripts/build-exercise-videos.ts` | CLI que valida el CSV contra `migrations/` y escribe `src/shared/exercise-videos.ts` |
| `data/exercise-videos.csv` | Mapeo fuente de los 92 ejercicios CC0 (88 MP4 únicos) con `source_ref`, `sha256`, `duration_s` y `hold_at_s` |
| `src/shared/exercise-videos.ts` | Manifiesto generado (`EXERCISE_VIDEOS`, `VIDEO_URLS`, `videoOf`) compartido por Worker y web |
| `src/worker/exercises/videos.ts` | Ruta pública `GET`/`HEAD /ex-video/:file` sobre R2 con parseo HTTP `Range` |
| `src/worker/env.ts` | Binding opcional `EXERCISE_VIDEOS?: R2Bucket` |
| `src/worker/index.ts` | Montaje de `/ex-video` antes de `/api/*` y sin `requireUser` |
| `wrangler.jsonc` | Declaración del bucket `brazada-videos` y `"/ex-video/*"` en `assets.run_worker_first` |
| `.gitignore` | Excluir carpeta local de trabajo `public/ex-video/` |
| `src/web/video-cache.ts` | Síntesis `Range` 206, fetch cache-first FIFO (`brazada-ex-video-v1`) y `prefetchVideos` |
| `src/web/sw.ts` | `denylist` `/^\/ex-video\//` y manejador `fetch` delegando a `handleVideoFetch` |
| `src/web/screens/ReproductorRutina.tsx` | Precarga en segundo plano de videos de la sesión activa |
| `src/web/components/ExerciseVideo.tsx` | Reproductor `<video>` con Lento (`0.5×`), Pausar/Ver, `IntersectionObserver`, `prefers-reduced-motion`, `hold_at_s` y `onError` |
| `src/web/components/ExerciseImages.tsx` | Prioridad Video MP4 → Animación SVG → Fotos JPG, con caída por error y `photosToggle` |
| `src/web/components/RhythmStage.tsx` | Video en `RepStage` (bucle libre × `TEMPO_RATE`) y `TimedStage` (`hold_at_s`), con caída a SVG |
| `src/web/styles.css` | Estilos de `.ex-video` y `.stage-video` |
| `scripts/sync-exercise-videos.ts` | Descarga verificada (SHA-256) desde ref fijado de `workout-free-videos` y subida a R2 |
| `docs/produccion-videos-ejercicios.md` | Guía y cola priorizada para producir los 216 ejercicios restantes en Fase 2 |

---

### Task 1: Manifiesto de videos y catálogo inicial de 92 ejercicios CC0

**Files:**
- Create: `scripts/exercise-videos-lib.ts`
- Create: `scripts/build-exercise-videos.ts`
- Create: `data/exercise-videos.csv`
- Create: `src/shared/exercise-videos.ts` (generado)
- Test: `test/shared/exercise-videos.test.ts`

**Interfaces:**
- Consumes: `parseCsv` from `scripts/seed-lib.ts`, SQL migrations in `migrations/*.sql`
- Produces (in `scripts/exercise-videos-lib.ts`):
  - `export type VideoCsvRow = { exercise_id: string; slug: string; source: 'wfv' | 'custom'; source_ref: string; sha256: string; duration_s: number; hold_at_s?: number };`
  - `export const videoObjectKey = (slug: string, sha256: string): string` → `` `${slug}-${sha256.slice(0, 8)}.mp4` ``
  - `export const parseExerciseVideosCsv = (csv: string, knownIds: ReadonlySet<string>): VideoCsvRow[]`
  - `export const buildExerciseVideosModule = (rows: VideoCsvRow[]): string`
- Produces (in generated `src/shared/exercise-videos.ts`):
  - `export type ExerciseVideoSource = 'wfv' | 'custom';`
  - `export type ExerciseVideo = { slug: string; url: string; duration_s: number; source: ExerciseVideoSource; hold_at_s?: number };`
  - `export const EXERCISE_VIDEOS: Record<string, ExerciseVideo>;`
  - `export const VIDEO_URLS: ReadonlySet<string>;`
  - `export const videoOf = (id: string): ExerciseVideo | undefined`

- [ ] **Step 1: Write the failing test `test/shared/exercise-videos.test.ts`**

Test both the library validators and the generated manifest:
- `parseExerciseVideosCsv` rejects:
  - `exercise_id` no presente en `knownIds`
  - `slug` inválido (mayúsculas, guion bajo, espacios)
  - `source` distinto de `wfv` | `custom`
  - `sha256` que no sea 64 chars hex en minúsculas
  - `duration_s` ≤ 0 o `NaN`
  - `hold_at_s` negativo o ≥ `duration_s`
  - `exercise_id` duplicado
- `videoObjectKey('barbell-bench-press', 'abcdef1234567890...') === 'barbell-bench-press-abcdef12.mp4'`
- `buildExerciseVideosModule` incluye `hold_at_s` solo cuando está definido y genera `Object.hasOwn` en `videoOf`
- Sobre el manifiesto generado real (`src/shared/exercise-videos.ts`):
  - `Object.keys(EXERCISE_VIDEOS)` tiene 92 entradas
  - `VIDEO_URLS.size` es 88 (los 4 pares compartidos: `fx_Seated_Dumbbell_Press`/`fx_Dumbbell_Shoulder_Press`, `ex_pullover`/`fx_Straight-Arm_Pulldown`, `ex_pajaros`/`fx_Reverse_Flyes`, `ex_peso_muerto_rumano`/`fx_Stiff-Legged_Barbell_Deadlift`)
  - cada `url` cumple `/^\/ex-video\/[a-z0-9-]+-[a-f0-9]{8}\.mp4$/`
  - cada `exercise_id` existe en el catálogo resultante de ejecutar las migraciones en SQLite
  - `videoOf('ex_press_banca')?.url` empieza por `/ex-video/barbell-bench-press-`
  - `videoOf('ex_no_existe') === undefined` y `videoOf('constructor') === undefined`

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run --project web test/shared/exercise-videos.test.ts`
Expected: FAIL (modules `scripts/exercise-videos-lib` and `src/shared/exercise-videos` do not exist).

- [ ] **Step 3: Implement `scripts/exercise-videos-lib.ts` and `scripts/build-exercise-videos.ts`**

- `parseExerciseVideosCsv(csv, knownIds)` usa `parseCsv` de `scripts/seed-lib.ts` y valida cada regla lanzando `Error` descriptivo con el `exercise_id` o fila.
- `buildExerciseVideosModule(rows)` ordena las llaves alfabéticamente para diffs estables, emite `EXERCISE_VIDEOS`, `VIDEO_URLS` y `videoOf` usando `Object.hasOwn(EXERCISE_VIDEOS, id)`.
- `scripts/build-exercise-videos.ts` lee las migraciones en orden para construir `knownIds` (con `sqlite3 -json :memory:` sobre `migrations/*.sql`, solo tabla `exercises`), parsea `data/exercise-videos.csv` y escribe `src/shared/exercise-videos.ts`.

- [ ] **Step 4: Populate `data/exercise-videos.csv` with the 92 verified CC0 rows and generate `src/shared/exercise-videos.ts`**

Usar los metadatos reales (`slug`, `video.sha256`, `video.durationSec`) de `/Users/luis/.gemini/antigravity/brain/1d11d93b-cb54-46ef-9ab7-e771eebcbafa/scratch/wfv/exercises.json` para los 92 ejercicios aprobados (con los 4 pares compartidos, `source=wfv`, `source_ref=<wfv slug>`, `hold_at_s` vacío) y ejecutar:

```bash
npx tsx scripts/build-exercise-videos.ts
```

Verificar visualmente en el diff los 4 pares que comparten clip (`ex_peso_muerto_rumano` → `stiff-leg-deadlift`, `fx_Seated_Dumbbell_Press`/`fx_Dumbbell_Shoulder_Press` → `seated-dumbbell-press`, `ex_pullover`/`fx_Straight-Arm_Pulldown` → `straight-arm-lat-pull-down`, `ex_pajaros`/`fx_Reverse_Flyes` → `bent-over-dumbbell-reverse-fly`).

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run --project web test/shared/exercise-videos.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add scripts/exercise-videos-lib.ts scripts/build-exercise-videos.ts data/exercise-videos.csv src/shared/exercise-videos.ts test/shared/exercise-videos.test.ts
git commit -m "feat(exercises): add hashed video manifest for 92 CC0 clips"
```

---

### Task 2: Bucket R2 dedicado y ruta pública `GET /ex-video/:file` con HTTP `Range`

**Files:**
- Create: `src/worker/exercises/videos.ts`
- Modify: `wrangler.jsonc` (`r2_buckets` y `assets.run_worker_first`)
- Modify: `src/worker/env.ts` (`EXERCISE_VIDEOS?: R2Bucket`)
- Modify: `src/worker/index.ts` (montar `/ex-video` antes de `/api/*`)
- Modify: `.gitignore` (añadir `public/ex-video/`)
- Test: `test/worker/exercise-videos.test.ts`

**Interfaces:**
- Produces (in `src/worker/exercises/videos.ts`):
  - `export type ByteRange = { start: number; end: number };`
  - `export const VIDEO_FILE_RE: RegExp` (`/^[a-z0-9-]+-[a-f0-9]{8}\.mp4$/`)
  - `export function parseByteRange(header: string, size: number): ByteRange | 'invalid'`
  - `export const exerciseVideoRoutes: Hono<AppEnv>`

- [ ] **Step 1: Write the failing test `test/worker/exercise-videos.test.ts`**

Cubrir:
- `parseByteRange`:
  - `bytes=0-1` con `size=10` → `{ start: 0, end: 1 }`
  - `bytes=5-` con `size=10` → `{ start: 5, end: 9 }`
  - `bytes=-4` con `size=10` → `{ start: 6, end: 9 }`
  - `bytes=10-12` o `bytes=8-3` o `bytes=0-1,2-3` o `items=0-1` → `'invalid'`
- Ruta HTTP con un `R2Bucket` falso inyectado en una app Hono que monta `exerciseVideoRoutes` en `/ex-video` (sin cookie de sesión):
  - `GET /ex-video/barbell-bench-press-12345678.mp4` sin `Range` → `200`, `content-type: video/mp4`, `accept-ranges: bytes`, `cache-control: public, max-age=31536000, immutable`, `x-content-type-options: nosniff`, `content-length`, cuerpo completo
  - `GET` con `Range: bytes=0-1` → `206`, `content-range: bytes 0-1/<size>`, `content-length: 2`, exactamente los 2 primeros bytes
  - `GET` con `Range: bytes=4-` → `206`, `content-range: bytes 4-<size-1>/<size>`
  - `GET` con `Range: bytes=-3` → `206`, últimos 3 bytes
  - `GET` con `Range: bytes=9999-` → `416`, `content-range: bytes */<size>`
  - `HEAD /ex-video/barbell-bench-press-12345678.mp4` → `200`, `content-length` y `accept-ranges: bytes`, cuerpo vacío
  - Nombres inválidos (`../secret.mp4`, `sin-hash.mp4`, `UPPER-12345678.mp4`, `bad-1234567.mp4`) → `404`
  - Objeto inexistente → `404`
  - Binding `EXERCISE_VIDEOS` ausente (`undefined`) → `404`
- Prueba de integración vía `SELF.fetch('https://x/ex-video/sin-hash.mp4')` confirmando que no exige autenticación (`404`, nunca `401`).
- Prueba de aislamiento: `runR2OrphanGc` solo llama a `env.PHOTOS`, nunca a `EXERCISE_VIDEOS`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run --project worker test/worker/exercise-videos.test.ts`
Expected: FAIL (module `src/worker/exercises/videos` does not exist).

- [ ] **Step 3: Implement `src/worker/exercises/videos.ts` and wire config**

- `parseByteRange(header, size)`: acepta solo `^bytes=(\d*)-(\d*)$` cuando `size > 0` y al menos un extremo está presente; recorta `end` a `size - 1`; devuelve `'invalid'` si `start >= size`, `start > end` o sufijo `0`.
- `exerciseVideoRoutes`:
  - `GET /:file` y `HEAD /:file` (registrados sobre `/ex-video`).
  - Cabeceras comunes: `content-type: video/mp4`, `accept-ranges: bytes`, `cache-control: public, max-age=31536000, immutable`, `x-content-type-options: nosniff`, `etag` si `obj.httpEtag` existe.
  - Con `Range`: `bucket.head(file)` → `parseByteRange` → `416` si `'invalid'`, si no `bucket.get(file, { range: { offset: start, length: end - start + 1 } })` → `206`.
- En `wrangler.jsonc`:
  - Añadir `{ "binding": "EXERCISE_VIDEOS", "bucket_name": "brazada-videos" }` a `r2_buckets`.
  - Añadir `"/ex-video/*"` a `assets.run_worker_first`.
- En `src/worker/env.ts`: añadir `EXERCISE_VIDEOS?: R2Bucket;` con comentario breve.
- En `src/worker/index.ts`: montar `app.route('/ex-video', exerciseVideoRoutes);` antes de `app.use('/api/*', ...)`.
- En `.gitignore`: añadir `public/ex-video/`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run --project worker test/worker/exercise-videos.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/worker/exercises/videos.ts src/worker/env.ts src/worker/index.ts wrangler.jsonc .gitignore test/worker/exercise-videos.test.ts
git commit -m "feat(worker): serve public R2 exercise videos with HTTP Range support"
```

---

### Task 3: Caché offline en Service Worker (`Range` 206) y precarga de sesión

**Files:**
- Create: `src/web/video-cache.ts`
- Modify: `src/web/sw.ts` (línea 11 denylist y nuevo listener `fetch` para `/ex-video/`)
- Modify: `src/web/screens/ReproductorRutina.tsx` (junto al `useEffect` de `prefetchClips` en línea 220)
- Test: `test/web/video-cache.test.ts`

**Interfaces:**
- Consumes: `videoOf`, `VIDEO_URLS` from `src/shared/exercise-videos.ts`
- Produces (in `src/web/video-cache.ts`):
  - `export const VIDEO_CACHE = 'brazada-ex-video-v1';`
  - `export const VIDEO_CACHE_MAX = 80;`
  - `export async function synthesizeRangeResponse(full: Response, rangeHeader: string | null): Promise<Response>`
  - `export async function handleVideoFetch(request: Request, cache: Cache, fetcher?: typeof fetch, maxEntries?: number): Promise<Response>`
  - `export async function prefetchVideos(exerciseIds: string[]): Promise<void>`

- [ ] **Step 1: Write the failing test `test/web/video-cache.test.ts`**

Cubrir con un `Cache` en memoria:
- `synthesizeRangeResponse`:
  - sin `Range` → `200` con cuerpo completo y `accept-ranges: bytes`
  - `bytes=0-1` → `206`, `content-range: bytes 0-1/<len>`, `content-length: 2`, exactamente los 2 bytes iniciales
  - `bytes=4-` → `206`, hasta el final
  - `bytes=-3` → `206`, últimos 3 bytes
  - `bytes=9999-` → `416`, `content-range: bytes */<len>`
- `handleVideoFetch`:
  - cache miss con cabecera `Range: bytes=0-1` llama a `fetcher` **sin** cabecera `Range`, guarda el `200` completo y devuelve `206` con los 2 bytes
  - respuesta `200 text/html` (fallback SPA) **no** se guarda en caché
  - cache hit con `Range: bytes=0-1` devuelve `206` sin llamar a `fetcher` (funciona offline)
  - error de red sin caché devuelve `504`
  - FIFO: al insertar más de `maxEntries`, elimina las llaves más antiguas
- `prefetchVideos`:
  - deduplica IDs que comparten `<slug>-<sha8>.mp4` y omite IDs sin video
  - no guarda respuestas no-`video/*`
  - purga entradas `/ex-video/...` cuyo pathname ya no está en `VIDEO_URLS`
  - nunca lanza si `fetch` falla o `caches` no existe

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run --project web test/web/video-cache.test.ts`
Expected: FAIL (module `src/web/video-cache` does not exist).

- [ ] **Step 3: Implement `src/web/video-cache.ts`, update `src/web/sw.ts` and `src/web/screens/ReproductorRutina.tsx`**

- Reutilizar la lógica de parseo de `Range` (`bytes=a-b`, `a-`, `-n`, `416`) sobre `blob.size` y `blob.slice(start, end + 1)`.
- En `src/web/video-cache.ts`:
  - `handleVideoFetch` usa `new URL(request.url).origin + pathname` (sin query ni `Range`) como llave en `cache`.
  - `prefetchVideos` descarga en lotes de 4 (igual que el patrón de `prefetchClips` en `src/web/voz-clips.ts`), recorta a `VIDEO_CACHE_MAX` y borra las llaves `/ex-video/` ausentes en `VIDEO_URLS`.
- En `src/web/sw.ts`:
  - Añadir `/^\/ex-video\//` a `denylist` de `NavigationRoute`.
  - Registrar listener `fetch` para `GET` mismo origen con `url.pathname.startsWith('/ex-video/')`, respondiendo con `caches.open(VIDEO_CACHE).then((cache) => handleVideoFetch(event.request, cache))`.
- En `src/web/screens/ReproductorRutina.tsx`:
  - Añadir `useEffect(() => { if (exercises.length > 0) void prefetchVideos(exercises.map((s) => s.exercise_id)); }, [exercises]);` (no depende de `sound`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run --project web test/web/video-cache.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/web/video-cache.ts src/web/sw.ts src/web/screens/ReproductorRutina.tsx test/web/video-cache.test.ts
git commit -m "feat(offline): cache exercise videos in SW with Range 206 synthesis and prefetch"
```

---

### Task 4: Componente `ExerciseVideo` e integración en `ExerciseImages`

**Files:**
- Create: `src/web/components/ExerciseVideo.tsx`
- Modify: `src/web/components/ExerciseImages.tsx`
- Modify: `src/web/styles.css` (añadir reglas `.ex-video` junto a `.ex-anim` en línea 1548)
- Modify: `test/web/exercise-anim-view.test.tsx` (línea 99: cambiar `fx_Dead_Bug` por `ex_bird_dog`, porque `fx_Dead_Bug` ya tiene video en `EXERCISE_VIDEOS`)
- Modify: `test/web/combinar.test.tsx` (línea 207: esperar `Video de Bicho muerto` en lugar de `Animación de Bicho muerto`)
- Create: `test/web/exercise-video.test.tsx`

**Interfaces:**
- Consumes: `videoOf`, `type ExerciseVideo` from `src/shared/exercise-videos.ts`
- Produces (in `src/web/components/ExerciseVideo.tsx`):
  - `export function ExerciseVideo({ video, name, poster, paused, holding, onError }: { video: ExerciseVideo; name: string; poster?: string; paused?: boolean; holding?: boolean; onError: () => void })`

- [ ] **Step 1: Write the failing test `test/web/exercise-video.test.tsx`**

Mockear `HTMLMediaElement.prototype.play` / `pause` en jsdom y cubrir:
- Prioridad en `ExerciseImages`:
  - `id="ex_press_banca"` renderiza `<video aria-label="Video de Press de banca">` con `muted`, `loop`, `playsInline`, `poster={PHOTOS[0]}` y sin SVG
  - `id="ex_plancha"` (sin video, con animación) sigue renderizando `ExerciseAnim`
  - `id="sin_animacion"` (ni video ni animación) sigue renderizando `Photos`
- Controles en `ExerciseVideo`:
  - botón `Lento: <name>` alterna `aria-pressed` y cambia `video.playbackRate` entre `0.5` y `1`
  - botón `Pausar movimiento de <name>` / `Ver movimiento de <name>` llama a `pause()` / `play()`
  - `paused={true}` llama a `pause()` y esconde los botones
- `prefers-reduced-motion: reduce` empieza pausado (no llama `play()` hasta tocar `Ver movimiento de <name>`)
- `IntersectionObserver` pausa cuando `isIntersecting` es `false` y reanuda cuando vuelve a `true`
- `holding={true}` con `video.hold_at_s` definido fija `currentTime = video.hold_at_s`, llama `pause()` y oculta los botones
- Evento `error` en `<video>` cambia automáticamente a `ExerciseAnim` (`Animación de Press de banca`) y al cambiar `id` se restablece `videoFailed`
- `photosToggle` en `ExerciseImages`: ofrece `Ver fotos` ↔ `Ver video` cuando `images.length > 0`
- Si `play()` devuelve una promesa rechazada, no genera `unhandledRejection`

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run --project web test/web/exercise-video.test.tsx`
Expected: FAIL (module `src/web/components/ExerciseVideo` does not exist).

- [ ] **Step 3: Implement `ExerciseVideo.tsx`, update `ExerciseImages.tsx`, `styles.css`, and affected tests**

- `ExerciseVideo.tsx`: renderiza `<div class="ex-anim ex-video" ref={box}>` con `<video ref={el} src={video.url} poster={poster} muted loop playsInline preload="metadata" aria-label={\`Video de \${name}\`} onError={onError} />` y `.ex-anim-bar` reutilizando los estilos existentes (etiqueta accesible `Lento: ${name}`, `Pausar movimiento de ${name}` / `Ver movimiento de ${name}`). Usar `el.play()?.catch(() => undefined)`.
- `ExerciseImages.tsx`:
  - `const [videoFailed, setVideoFailed] = useState(false);` con `useEffect(() => { setVideoFailed(false); }, [id]);`.
  - Si `video && !videoFailed` y `!photos`, renderizar `<ExerciseVideo ... onError={() => setVideoFailed(true)} />`.
  - Etiqueta del toggle: `photos ? (showVideo ? 'Ver video' : 'Ver animación') : 'Ver fotos'`.
- `styles.css`: `.ex-video video { display: block; width: 100%; aspect-ratio: 850 / 569; object-fit: cover; background: var(--foam); }`.
- Actualizar `test/web/exercise-anim-view.test.tsx:99` (`ex_bird_dog` en vez de `fx_Dead_Bug` para seguir probando `ExerciseAnim` dinámico) y `test/web/combinar.test.tsx:207` (`Video de Bicho muerto`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run --project web test/web/exercise-video.test.tsx test/web/exercise-anim-view.test.tsx test/web/exercise-images.test.tsx test/web/combinar.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/web/components/ExerciseVideo.tsx src/web/components/ExerciseImages.tsx src/web/styles.css test/web/exercise-video.test.tsx test/web/exercise-anim-view.test.tsx test/web/combinar.test.tsx
git commit -m "feat(ui): add ExerciseVideo component with SVG fallback and controls"
```

---

### Task 5: Video en el reproductor guiado con ritmo (`RhythmStage.tsx`)

**Files:**
- Modify: `src/web/components/RhythmStage.tsx`
- Modify: `src/web/styles.css` (añadir `.stage-video` junto a `.stage-photo` en línea 2133)
- Create: `test/web/rhythm-video.test.tsx`

**Interfaces:**
- Consumes: `videoOf`, `type ExerciseVideo` from `src/shared/exercise-videos.ts`, `TEMPO_RATE` from `src/web/rhythm-cues.ts`
- Produces: sin cambios en las props públicas de `RepStage` ni `TimedStage`.

- [ ] **Step 1: Write the failing test `test/web/rhythm-video.test.tsx`**

Mockear `HTMLMediaElement.prototype.play` / `pause` y cubrir:
- `RepStage`:
  - `id="ex_press_banca"` renderiza `<video class="stage-figure stage-video" aria-label="Video de Press de banca">` con `muted`, `loop`, `playsInline`, `poster={images[0]}`
  - aplica `video.playbackRate = TEMPO_RATE[tempo]` (`0.75` slow, `1` normal, `1.3` fast)
  - corre en bucle como demo durante `start="idle"` y `tempo="off"` cuando no hay `prefers-reduced-motion`
  - se pausa cuando `paused={true}`, cuando `prefers-reduced-motion: reduce` (en `idle`) o al terminar (`done`)
  - avanza el contador de repeticiones con `rhythmOf` / `repAt` aunque el video no haya disparado `loadeddata`
  - ante evento `error` en `<video>`, cae al SVG (`Animación de Press de banca`) sin perder `rep` ni el estado `stage`
  - si `play()` rechaza, no hay `unhandledRejection`
- `TimedStage`:
  - `id="ex_press_banca"` renderiza `<video>` y pausa cuando `paused={true}`
  - con `holding={true}` y un mock de `videoOf` que devuelva `hold_at_s: 2.5`, fija `currentTime = 2.5` y pausa
  - ante `error` en `<video>`, cae al SVG manteniendo el `children` (cronómetro)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run --project web test/web/rhythm-video.test.tsx`
Expected: FAIL (`RepStage` does not render `<video>` yet).

- [ ] **Step 3: Implement video support inside `RepStage` and `TimedStage` in `src/web/components/RhythmStage.tsx` and `.stage-video` in `src/web/styles.css`**

- Añadir un helper interno `StageVideo` (dentro de `RhythmStage.tsx`) que gestione `ref`, `playbackRate`, `play()?.catch(() => undefined)`, `pause()`, `holdAt`, y `onError`.
- En `RepStage`:
  - `const video = useMemo(() => videoOf(id) ?? null, [id]);`
  - `const [videoFailed, setVideoFailed] = useState(false);` (se reinicia si cambia `id`).
  - `const showVideo = Boolean(video && !videoFailed);`
  - `const videoPlaying = !paused && active !== 'done' && (active === 'run' || active === 'count' || !still);`
  - Cuando `showVideo`, renderizar `<StageVideo video={video!} name={name} poster={images[0]} rate={TEMPO_RATE[tempo]} playing={videoPlaying} onError={() => setVideoFailed(true)} />` dentro de `StageRing`.
  - Mantener intacto el reloj `useFrames` para `repAt`, `setArc`, `repCue`, `sideCue` y `caption`.
- En `TimedStage`:
  - `const video = useMemo(() => videoOf(id) ?? null, [id]);`
  - `const [videoFailed, setVideoFailed] = useState(false);`
  - `const holdAt = holding ? video?.hold_at_s : undefined;`
  - Si `video && !videoFailed`, renderizar `<StageVideo video={video} name={name} poster={images[0]} rate={1} playing={!paused && holdAt == null && !reducedMotion()} holdAt={holdAt} onError={() => setVideoFailed(true)} />`.
- En `styles.css`: `.stage-video { width: 78%; aspect-ratio: 16 / 9; height: auto; border-radius: var(--r-md); object-fit: cover; background: var(--foam); }`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run --project web test/web/rhythm-video.test.tsx test/web/reproductor-rutina.test.tsx test/web/reproductor-fricciones.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/web/components/RhythmStage.tsx src/web/styles.css test/web/rhythm-video.test.tsx
git commit -m "feat(player): play free-looping exercise videos in RepStage and TimedStage"
```

---

### Task 6: Script de sincronización a R2 (Fase 1) y guía de producción por tandas (Fase 2)

**Files:**
- Create: `scripts/sync-exercise-videos.ts`
- Create: `docs/produccion-videos-ejercicios.md`
- Test: `test/shared/sync-exercise-videos.test.ts`

**Interfaces:**
- Consumes: `parseExerciseVideosCsv`, `videoObjectKey` from `scripts/exercise-videos-lib.ts`
- Produces (in `scripts/sync-exercise-videos.ts`):
  - `export const WFV_REF: string` (commit SHA o tag fijado de `namnq/workout-free-videos`)
  - `export const R2_BUCKET = 'brazada-videos';`
  - `export function wfvDownloadUrl(ref: string, sourceRef: string): string`
  - `export function verifySha256(buf: Uint8Array, expected: string): boolean`
  - `export function uniqueUploadTargets(rows: VideoCsvRow[]): { key: string; source: 'wfv' | 'custom'; source_ref: string; sha256: string }[]`
  - CLI: `npx tsx scripts/sync-exercise-videos.ts [--dry-run] [--only <slug>] [--dir public/ex-video]`

- [ ] **Step 1: Write the failing test `test/shared/sync-exercise-videos.test.ts`**

Cubrir:
- `wfvDownloadUrl('v2.2.0', 'barbell-bench-press') === 'https://raw.githubusercontent.com/namnq/workout-free-videos/v2.2.0/media/video/barbell-bench-press.mp4'`
- `verifySha256(Buffer.from('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad') === true` y `false` ante mismatch
- `uniqueUploadTargets` deduplica los 4 pares compartidos del CSV real (92 filas → 88 objetos únicos)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run --project web test/shared/sync-exercise-videos.test.ts`
Expected: FAIL (module `scripts/sync-exercise-videos` does not exist).

- [ ] **Step 3: Implement `scripts/sync-exercise-videos.ts` and write `docs/produccion-videos-ejercicios.md`**

- En `scripts/sync-exercise-videos.ts`:
  - Fijar `WFV_REF` a un tag o commit concreto de `namnq/workout-free-videos` (p. ej. `v2.2.0` o el SHA exacto verificado al correr la sincronización).
  - Proteger la ejecución del CLI con `if (import.meta.url === pathToFileURL(process.argv[1]!).href)` para que el import en Vitest no lance red ni procesos.
  - Descargar `wfv` faltantes en `--dir` (default `public/ex-video`), verificar `verifySha256` en todos los archivos locales (tanto `wfv` como `custom`), abortar si algún hash no coincide, y subir con `execFileSync('npx', ['wrangler', 'r2', 'object', 'put', \`\${R2_BUCKET}/\${key}\`, '--file', file, '--content-type', 'video/mp4', '--remote'])` (salteando subida con `--dry-run`).
- En `docs/produccion-videos-ejercicios.md`:
  - Paso a paso de creación del bucket `npx wrangler r2 bucket create brazada-videos` y sincronización inicial `npx tsx scripts/sync-exercise-videos.ts`.
  - Lista priorizada de Fase 2 empezando por los 17 ejercicios base (`ex_*`) faltantes: `ex_plancha`, `ex_plancha_lateral`, `ex_bird_dog`, `ex_burpees`, `ex_zancadas`, `ex_crunch`, `ex_kettlebell_swing`, `ex_rot_externa`, `ex_rueda`, `ex_pallof`, `ex_press_frances`, `ex_elev_piernas`, `ex_salto_cajon`, `ex_ligas_streamline`, `ex_colgarse`, `ex_dominada_escapular`, `ex_dominada_negativa`.
  - Flujo gratuito en 2 pasos: (1) cuadro(s) de pose usando un fotograma de un video CC0 como referencia visual de gimnasio cálido + atleta; (2) animación en bucle 720p con **Wan 2.2 FLF2V (Hugging Face Spaces)** / Kling / Hailuo.
  - Comando exacto de normalización con `ffmpeg`: `ffmpeg -i in.mp4 -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2" -c:v libx264 -pix_fmt yuv420p -crf 24 -preset slow -an -movflags +faststart out.mp4` (objetivo ≤ 600 KB).
  - Cómo calcular `sha256` y `duration_s`, añadir filas a `data/exercise-videos.csv` (incluyendo `hold_at_s` para posturas sostenidas), correr `npx tsx scripts/build-exercise-videos.ts` y subir con `npx tsx scripts/sync-exercise-videos.ts --only <slug>`.

- [ ] **Step 4: Run test and full verification**

Run: `npx vitest run --project web test/shared/sync-exercise-videos.test.ts && npm run typecheck && npm test`
Expected: PASS (0 type errors, full suite green).

- [ ] **Step 5: Commit**

```bash
git add scripts/sync-exercise-videos.ts docs/produccion-videos-ejercicios.md test/shared/sync-exercise-videos.test.ts
git commit -m "feat(exercises): add R2 video sync script and Phase 2 production guide"
```

---

## Manual Deployment Checklist (fuera de las pruebas automatizadas)

1. Crear el bucket en Cloudflare: `npx wrangler r2 bucket create brazada-videos`
2. Verificar en seco: `npx tsx scripts/sync-exercise-videos.ts --dry-run`
3. Descargar, verificar SHA-256 y subir los 88 MP4 únicos: `npx tsx scripts/sync-exercise-videos.ts`
4. Desplegar Worker + PWA: `npm run deploy`
5. Comprobar en dispositivo real (iOS Safari / Android WebView): reproducción en ficha, bucle en `RepStage`, `Range` 206 en Network, modo avión tras abrir una rutina, y `prefers-reduced-motion`.
