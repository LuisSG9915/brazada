# Producción y sincronización de videos de ejercicios

Este documento cubre:
1. La **Fase 1** (despliegue inicial de los 88 clips CC0 de `namnq/workout-free-videos` que cubren 92 ejercicios del catálogo).
2. La **Fase 2** (producción gratuita por tandas de clips propios `source=custom`, empezando por los 17 ejercicios base `ex_*` sin video).

Los archivos locales en `public/ex-video/` están excluidos de Git (`.gitignore`) y se sirven en producción desde el bucket R2 `brazada-videos` vía `/ex-video/<slug>-<hash8>.mp4` con soporte `Range` 206 y caché offline en el Service Worker.

---

## Fase 1: Bucket R2 y sincronización inicial

### 1. Crear el bucket en Cloudflare R2

Ejecutar una sola vez con una sesión autenticada de Wrangler:

```bash
npx wrangler r2 bucket create brazada-videos
```

El binding `EXERCISE_VIDEOS` ya apunta a `brazada-videos` en [wrangler.jsonc](../wrangler.jsonc).

### 2. Verificación en seco (`--dry-run`)

Descarga los clips faltantes de `namnq/workout-free-videos` (fijado al commit `7b91c30325d1bda37258eba8727815705d5c22ef`), valida el `sha256` de cada MP4 contra `data/exercise-videos.csv` y muestra lo que se subiría sin tocar R2:

```bash
npx tsx scripts/sync-exercise-videos.ts --dry-run
```

### 3. Sincronización completa a R2

Sube los 88 objetos MP4 únicos (deduplicando los 4 pares compartidos de las 92 filas actuales):

```bash
npx tsx scripts/sync-exercise-videos.ts
```

Si cualquier archivo `wfv` o `custom` falla la verificación SHA-256 o falta un archivo `custom`, el script aborta **antes** de subir objetos.

---

## Fase 2: Lista priorizada por tandas

El catálogo actual tiene **308 ejercicios** (92 cubiertos en Fase 1, 216 pendientes). La prioridad de Fase 2 es cerrar primero los **17 ejercicios base (`ex_*`)** porque aparecen con mayor frecuencia en las rutinas predefinidas:

### Tanda 2A — Isométricos y core base (6)
1. `ex_plancha` — Plancha *(definir `hold_at_s`)*
2. `ex_plancha_lateral` — Plancha lateral *(definir `hold_at_s`)*
3. `ex_bird_dog` — Bird dog
4. `ex_crunch` — Abdominales crunch
5. `ex_rueda` — Rueda abdominal
6. `ex_elev_piernas` — Elevación de piernas colgado

### Tanda 2B — Barra fija, natación y hombro preventivo (6)
7. `ex_colgarse` — Colgarse de la barra *(definir `hold_at_s`)*
8. `ex_dominada_escapular` — Dominada escapular
9. `ex_dominada_negativa` — Dominada negativa
10. `ex_ligas_streamline` — Jalón con liga en posición streamline
11. `ex_rot_externa` — Rotación externa con liga
12. `ex_pallof` — Press Pallof

### Tanda 2C — Tren inferior, potencia y accesorios (5)
13. `ex_zancadas` — Zancadas
14. `ex_burpees` — Burpees
15. `ex_kettlebell_swing` — Swing con kettlebell
16. `ex_press_frances` — Press francés
17. `ex_salto_cajon` — Salto al cajón

> Una vez cubiertos los 17 `ex_*`, los ejercicios `fx_*` restantes se producen por tandas según uso real en rutinas activas.

---

## Flujo gratuito en 2 pasos para clips `custom`

Para mantener consistencia visual con los clips CC0 de Fase 1 (gimnasio iluminado con tonos cálidos, plano medio/completo lateral o 3/4, sin texto superpuesto):

### Paso 1: Cuadro(s) de pose con referencia visual CC0
1. Extrae un fotograma de un clip CC0 ya descargado en `public/ex-video/` con escenario similar (por ejemplo, `push-up-*.mp4` para suelo o `wide-grip-pull-up-*.mp4` para barra):
   ```bash
   ffmpeg -ss 00:00:01 -i public/ex-video/push-up-ca962fe4.mp4 -frames:v 1 ref-gym.png
   ```
2. Usa `ref-gym.png` como referencia de estilo/entorno para generar el **cuadro inicial** (y el **cuadro pico/medio** si el movimiento tiene dos fases muy distintas). Para lograr un bucle limpio, reutiliza el cuadro inicial como primer y último fotograma (`first_frame === last_frame`).

### Paso 2: Animación en bucle 720p
1. Genera el clip en bucle usando **Wan 2.2 FLF2V (Hugging Face Spaces)** (First-Last-Frame-to-Video, pasando el mismo cuadro inicial como inicio y fin) o alternativas gratuitas/freemium como **Kling** o **Hailuo**.
2. Pide un movimiento lento y legible de 1 repetición completa (~4–8 s) en cámara fija, sin cortes ni zoom.

---

## Normalización con `ffmpeg`

Normaliza siempre el video descargado antes de calcular su hash (objetivo **≤ 600 KB**, 720p, H.264 compatible con Safari iOS y Android WebView, sin audio y con átomo `moov` al inicio para HTTP `Range` 206):

```bash
ffmpeg -i in.mp4 -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2" -c:v libx264 -pix_fmt yuv420p -crf 24 -preset slow -an -movflags +faststart out.mp4
```

Si `out.mp4` supera los 600 KB, sube `-crf` a `26` o `28` o recorta la duración a un ciclo limpio de 4–6 s.

---

## Registro en el catálogo y subida a R2

### 1. Calcular `sha256` y `duration_s`

```bash
shasum -a 256 out.mp4
ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 out.mp4
```

### 2. Guardar el archivo en `public/ex-video/`

Nómbralo usando el `<slug>` en kebab-case y los primeros **8 caracteres** del SHA-256:

```bash
mkdir -p public/ex-video
cp out.mp4 public/ex-video/<slug>-<hash8>.mp4
```

### 3. Añadir la fila en `data/exercise-videos.csv`

Columnas: `exercise_id,slug,source,source_ref,sha256,duration_s,hold_at_s`

- `source`: `custom`
- `source_ref`: identificador corto del clip (por ejemplo, igual al `slug`)
- `hold_at_s`: dejar vacío en ejercicios dinámicos; para posturas sostenidas (`ex_plancha`, `ex_plancha_lateral`, `ex_colgarse`), indicar el segundo exacto donde se mantiene la postura (`0 <= hold_at_s < duration_s`).

Ejemplo:

```csv
ex_plancha,plank-hold,custom,plank-hold,0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef,6.0,2.2
```

### 4. Regenerar el manifiesto y subir solo ese slug

```bash
npx tsx scripts/build-exercise-videos.ts
npx tsx scripts/sync-exercise-videos.ts --only <slug>
```

Finalmente, ejecuta las pruebas (`npm run typecheck && npm test`) y despliega la app (`npm run deploy`) para publicar el `src/shared/exercise-videos.ts` actualizado.
