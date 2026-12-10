# Escáner de código de barras, revisión de alimentos y medidas aproximadas — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar de alta alimentos escaneando el código de barras (Open Food Facts) o leyendo la tabla nutrimental con foto, compartir los que tienen código solo tras revisión, sugerir gramos por porción y anotar por porciones.

**Architecture:** El Worker (Hono + D1) concentra la regla de visibilidad en un fragmento SQL único, resuelve códigos (propio → compartido → Open Food Facts) y expone endpoints de IA (etiqueta, porción) y de revisión. El cliente (Preact PWA) añade un componente de cámara único con `BarcodeDetector` nativo o el ponyfill `barcode-detector` (zxing-wasm) cargado de forma diferida.

**Tech Stack:** Cloudflare Workers, D1, R2, Workers AI (`runAi`), Hono, zod, Preact, Dexie, Vite + vite-plugin-pwa, Vitest (`@cloudflare/vitest-plugin` para worker, jsdom para web).

**Spec:** `docs/superpowers/specs/2026-12-10-escaner-codigo-barras-design.md`

## Global Constraints

- Trabajar en la rama `feat/escaner-codigo-barras`. `main` tiene cambios sin commit del usuario: **cada commit agrega solo los archivos de su tarea** (`git add <rutas>`, nunca `git add -A`/`.`).
- Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Textos de UI en español de México, exactos:
  - con código: `Se compartirá cuando se revise. Mientras, solo tú lo verás.`
  - sin código: `Solo tú lo verás.`
  - pendiente de otro: `Este producto está en revisión. Puedes capturar el tuyo mientras.`
  - sin conexión al escanear algo no visto: `Escanear necesita conexión la primera vez`
  - porción estimada: `≈ {g} g (aproximado)`; en editor `≈ {g} g c/u` si `portion_source='ia'`, si no `{g} g c/u`.
- Formatos de código: `ean_13`, `ean_8`, `upc_a`, `upc_e` únicamente.
- Open Food Facts: `https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=product_name,product_name_es,brands,nutriments,serving_quantity,serving_size`, header `User-Agent: Brazada/1.0`, tiempo límite 4000 ms. Ningún dato del usuario en la petición.
- `sodium_100g` de OFF está en gramos → `sodium_mg = round(sodium_100g * 1000)`.
- Revisores: variable `REVIEWER_EMAILS` (correos separados por coma, comparación sin mayúsculas ni espacios). Se configura como **secret** (`wrangler secret put REVIEWER_EMAILS`) y en `.dev.vars`; **no** en `wrangler.jsonc` (es dato personal). En `.dev.vars.example` va la clave vacía.
- El `.wasm` del escáner se sirve desde la app (nunca CDN) y no entra al precache (`globPatterns` actual ya excluye `.wasm`; no cambiarlo).
- Fotos de etiqueta en R2 `PHOTOS` con clave `labels/{userId}/{ulid}.{ext}`.
- Valores de alimento siempre por 100 g y validados por `personalFoodSchema` existente.

## Review Focus

1. **Alimento oculto ya usado en comidas guardadas sin conexión**: al sincronizar un `meal_item` con un `food_id` que se ocultó, la persona que lo subió no debe perder el registro → quien lo creó sigue viéndolo (Task 1, test `creador ve su oculto`).
2. **Dos personas escanean el mismo código nuevo casi a la vez**: no debe fallar con 500 por el índice único; la segunda obtiene el compartido existente (Task 4, test `carrera en inserción OFF`).
3. **Open Food Facts lento o caído**: el escaneo no debe colgarse; a los 4 s responde `not_found` y deja capturar (Task 3, test `timeout → missing`).
4. **Etiqueta con valores por porción y porción sin gramos legibles**: no debe guardar valores por 100 g inventados; si `basis='portion'` y `portion_g` es null → los macros vuelven null para que la persona los capture (Task 6, test `porción sin gramos`).
5. **Cámara negada en iPhone (PWA instalada)**: debe caer al selector de archivos / código manual sin pantalla negra (Task 7, test `permiso negado`).

---

### Task 1: Migración y visibilidad única de alimentos

**Files:**
- Create: `migrations/0010_barcode_foods.sql`
- Create: `src/worker/foods/visibility.ts`
- Modify: `src/worker/foods/routes.ts:26-35,85-88` (búsqueda y `foodById`)
- Modify: `src/worker/meals/parse.ts:161`
- Modify: `src/worker/sync/apply.ts:104,167`
- Modify: `test/worker/helpers.ts` (resetDb)
- Test: `test/worker/foods-visibility.test.ts`

**Interfaces:**
- Produces: `visibleFood(alias?: string): string` — fragmento SQL (con `:uid`) para `WHERE`; con alias `'f'` antepone `f.`. Columnas nuevas en `foods`: `created_by`, `review_status`, `reviewed_by`, `reviewed_at`, `label_photo_key`, `portion_source`.
- Produces: `resetDb()` también borra `foods WHERE created_by IS NOT NULL`.

- [ ] **Step 1: Escribir la migración** con exactamente lo de la sección "Base de datos" del spec (5 `ALTER TABLE ... ADD COLUMN` con sus CHECK, más `CREATE UNIQUE INDEX foods_barcode_shared ON foods(barcode) WHERE owner_user_id IS NULL AND barcode IS NOT NULL;`).

- [ ] **Step 2: Test que falla** `test/worker/foods-visibility.test.ts` (patrón `login`/`send` de `foods-create.test.ts`; insertar filas directo en D1):
  - `pendiente de u1 no aparece a u2 en /api/foods?q=` y sí a u1.
  - `aprobado aparece a ambos`.
  - `oculto no aparece a u2`; `creador ve su oculto` (u1 lo encuentra por búsqueda y `sync` acepta un `meal_item` con ese `food_id`).
  - `parse no resuelve match_id pendiente de otro`: `parseMeal` con provider falso que devuelve `match_id` del pendiente de u1, ejecutado como u2 → el ítem no usa ese `food_id`.
  - `sync rechaza meal_item de u2 con food_id pendiente de u1`.
  - USDA (`review_status NULL`, `owner NULL`) sigue visible para todos.

- [ ] **Step 3: Correr y ver que falla**
  Run: `npx vitest run --project worker test/worker/foods-visibility.test.ts`
  Expected: FAIL (pendientes visibles para u2).

- [ ] **Step 4: Implementar `visibleFood`** con la expresión del spec, ampliando "creador ve lo suyo" a pendiente **u oculto**:
  ```
  ({p}owner_user_id = :uid
   OR ({p}owner_user_id IS NULL AND ({p}review_status IS NULL OR {p}review_status = 'aprobado'))
   OR ({p}owner_user_id IS NULL AND {p}created_by = :uid))
  ```
  Reemplazar las 4 apariciones de `(owner_user_id IS NULL OR owner_user_id = :uid)` en foods/parse/sync (las de `exercises` no se tocan). Actualizar `resetDb`.

- [ ] **Step 5: Correr el test nuevo y toda la suite worker**
  Run: `npx vitest run --project worker`
  Expected: PASS todo.

- [ ] **Step 6: Commit** — `feat(foods): columnas de revisión y regla de visibilidad única`

---

### Task 2: Utilidades compartidas (código de barras, porciones, tipos de API)

**Files:**
- Create: `src/shared/barcode.ts`
- Create: `src/shared/foods-api.ts`
- Test: `test/shared/barcode.test.ts`

**Interfaces:**
- Produces: `isValidBarcode(code: string): boolean` — solo dígitos; longitudes 8 (EAN-8), 12 (UPC-A), 13 (EAN-13) con dígito verificador GS1; 6 u 8 dígitos UPC-E expandido a UPC-A para verificar.
- Produces: `portionCountLabel(label: string, n: number): string` — si `label` empieza con `"1 "`: `n=0.5 → "½ " + palabra singular`, `n=1 → label`, `n>1 → "{n} " + plural(primera palabra) + resto`; plural: termina en vocal → `+s`, si no → `+es`. Si no empieza con `"1 "`: `"{n} × {label}"`.
- Produces (tipos en `foods-api.ts`):
  ```ts
  export type PortionSource = 'etiqueta' | 'off' | 'ia' | 'usuario';
  export type ReviewStatus = 'pendiente' | 'aprobado' | 'oculto';
  export type FoodDraft = Partial<{ name_es: string; brand: string; barcode: string; kcal: number; protein_g: number;
    carbs_g: number; fat_g: number; fiber_g: number; sodium_mg: number; default_portion_g: number;
    portion_label: string; portion_source: PortionSource }>;
  export type BarcodeLookup<F> =
    | { status: 'found'; food: F } | { status: 'draft'; draft: FoodDraft }
    | { status: 'in_review' } | { status: 'not_found'; barcode: string };
  export type LabelRead = { draft: FoodDraft; label_photo_key: string | null };
  ```

- [ ] **Step 1: Tests que fallan**
  - `isValidBarcode('7501000111206')` true; `'7501000111207'` false; `'96385074'` true (EAN-8); `'036000291452'` true (UPC-A); `'abc'`, `''`, `'123'` false.
  - `portionCountLabel('1 pieza', 2) === '2 piezas'`; `('1 rebanada', 3) === '3 rebanadas'`; `('1 pan', 2) === '2 panes'`; `('1 pieza', 0.5) === '½ pieza'`; `('1 pieza', 1) === '1 pieza'`; `('1 taza (240 ml)', 2) === '2 tazas (240 ml)'`; `('porción', 2) === '2 × porción'`.
- [ ] **Step 2: Correr** `npx vitest run --project web test/shared/barcode.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implementar** ambos archivos.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(shared): validación de códigos de barras y etiquetas de porción`

---

### Task 3: Cliente de Open Food Facts

**Files:**
- Create: `src/worker/foods/off.ts`
- Test: `test/worker/off.test.ts`

**Interfaces:**
- Consumes: `personalFoodSchema` (exportado de `foods/routes.ts`), `FoodDraft` (Task 2).
- Produces:
  ```ts
  export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
  export type OffResult =
    | { kind: 'complete'; food: z.infer<typeof personalFoodSchema> & { portion_source: 'off' | null } }
    | { kind: 'partial'; draft: FoodDraft }
    | { kind: 'missing' };
  export async function fetchOffProduct(code: string, fetcher: Fetcher = fetch): Promise<OffResult>;
  ```

- [ ] **Step 1: Tests que fallan** (fetcher falso que devuelve `Response` JSON):
  - completo: `{status:1, product:{product_name_es:'Pan tostado clásico', brands:'Bimbo, Grupo Bimbo', serving_quantity:10, serving_size:'1 pieza (10 g)', nutriments:{'energy-kcal_100g':410,proteins_100g:12,carbohydrates_100g:72,fat_100g:7.5,fiber_100g:4,sodium_100g:0.52}}}` → `complete` con `name_es:'Pan tostado clásico'`, `brand:'Bimbo'`, `barcode: code`, `sodium_mg:520`, `default_portion_g:10`, `portion_label:'1 pieza (10 g)'`, `portion_source:'off'`; `aliases` contiene `bimbo`.
  - sin `product_name_es` usa `product_name`.
  - falta `fat_100g` → `partial` con lo demás en el draft.
  - `kcal 1200` (no pasa schema) → `partial`.
  - `{status:0}` o HTTP 404 → `missing`; fetcher que lanza → `missing`.
  - `timeout → missing`: fetcher que nunca resuelve; usar `vi.useFakeTimers()` y avanzar 4000 ms.
  - la URL pedida es exactamente la de Global Constraints y el header `User-Agent` es `Brazada/1.0`.
- [ ] **Step 2: Correr** `npx vitest run --project worker test/worker/off.test.ts` → FAIL.
- [ ] **Step 3: Implementar** con `AbortController` + `setTimeout(4000)`; `brand` = primer elemento de `brands.split(',')` recortado; `aliases` = `brand.toLowerCase()`.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(foods): cliente de Open Food Facts`

---

### Task 4: Búsqueda por código y alta compartida

**Files:**
- Create: `src/worker/foods/barcode.ts`
- Modify: `src/worker/foods/routes.ts` (FOOD_COLS, `FoodHit`, `personalFoodSchema`, POST `/`, PUT `/:id`, ruta nueva)
- Test: `test/worker/foods-barcode.test.ts`; ajustar `test/worker/foods-create.test.ts` si cambia la forma de `FoodHit`

**Interfaces:**
- Consumes: `visibleFood` (T1), `isValidBarcode`, `BarcodeLookup` (T2), `fetchOffProduct`, `Fetcher` (T3).
- Produces:
  - `FoodHit` agrega `brand: string | null; barcode: string | null; review_status: ReviewStatus | null; portion_source: PortionSource | null`.
  - `personalFoodSchema` agrega `source: z.enum(['user','ai']).default('user')`, `portion_source` opcional (enum de T2), `label_photo_key: z.string().max(120).nullish()`.
  - `resolveBarcode(ctx: { env: Env; userId: string; fetcher?: Fetcher }, code: string): Promise<BarcodeLookup<FoodHit>>`
  - `GET /api/foods/barcode/:code` → 400 `{error:'codigo_invalido'}` o `BarcodeLookup<FoodHit>`.
  - `insertFood(env, userId, data, opts: { shared: boolean; source: 'user'|'ai'|'off' }): Promise<{ id: string; existed: boolean }>` (usado también por T5).

- [ ] **Step 1: Tests que fallan** (`resolveBarcode` directo con fetcher falso, y ruta vía `SELF` para 400 y POST):
  - orden: propio de u2 con el código gana sobre compartido aprobado; aprobado → `found`; pendiente creado por u2 → `found` para u2; pendiente de u1 → `{status:'in_review'}` para u2; oculto de u1 → para u2 responde `not_found` con `barcode` sin consultar OFF (ya existe compartido; lo que capture u2 quedará privado).
  - sin nada local + OFF completo → `found`, fila con `owner_user_id NULL`, `source 'off'`, `review_status 'pendiente'`, `created_by` = quien escaneó; segunda llamada no invoca el fetcher.
  - OFF partial → `draft` sin insertar; OFF missing → `not_found` con `barcode`.
  - `carrera en inserción OFF`: preinsertar compartido pendiente de u1 entre la búsqueda y el insert (simular con fetcher que inserta la fila antes de responder) → no lanza; devuelve `in_review` para u2.
  - POST con `barcode` válido y sin compartido → 201, `owner_user_id NULL`, `review_status 'pendiente'`, `created_by 'u1'`.
  - POST con `barcode` ya compartido → 201 privado (`owner_user_id 'u2'`, `review_status NULL`).
  - POST sin `barcode` → privado como hoy; `label_photo_key` enviado se ignora y el objeto R2 se borra (`env.PHOTOS.get` → null).
  - POST con `barcode` inválido → 400 `datos_invalidos`.
  - POST con `brand:'Bimbo'` → buscar `?q=bimbo` lo encuentra (marca agregada a `aliases` sin duplicar si ya estaba).
  - PUT: u1 edita su compartido pendiente → 200; aprobado → 404; u2 no puede editar el de u1 → 404.
  - `GET /api/foods/barcode/123` → 400 `codigo_invalido`.
- [ ] **Step 2: Correr** `npx vitest run --project worker test/worker/foods-barcode.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Insert compartido con `INSERT ... ON CONFLICT DO NOTHING` sobre el índice parcial y luego `SELECT` por código; `FoodHit.owner` sigue `'global'|'mio'` (compartido pendiente propio = `'mio'`). PUT permite `owner_user_id = :uid OR (owner_user_id IS NULL AND created_by = :uid AND review_status = 'pendiente')`. Ruta `/barcode/:code` registrada **antes** de `/:id`.
- [ ] **Step 4: Correr** `npx vitest run --project worker` → PASS todo.
- [ ] **Step 5: Commit** — `feat(foods): búsqueda por código de barras y alta compartida pendiente de revisión`

---

### Task 5: Revisores y endpoints de revisión

**Files:**
- Create: `src/worker/foods/review.ts`
- Modify: `src/worker/env.ts` (`REVIEWER_EMAILS?: string`), `src/worker/index.ts` (`/api/me` con `is_reviewer`; montar rutas), `.dev.vars.example` (`REVIEWER_EMAILS=`), `vitest.config.ts` (binding `REVIEWER_EMAILS: 'rev@x.com'` en el proyecto worker)
- Test: `test/worker/foods-review.test.ts`

**Interfaces:**
- Produces:
  - `isReviewer(env: Env, userId: string): Promise<boolean>`
  - `reviewRoutes` montado en `/api/foods/review`:
    - `GET /` → `ReviewItem[]` pendientes por `updated_at` ascendente: `FoodHit & { source: string; created_by_email: string; label_photo_url: string | null }` (`label_photo_url = '/api/foods/review/photo/' + encodeURIComponent(key)`).
    - `POST /:id` body `{ action: 'aprobar' | 'ocultar'; values?: personalFoodSchema }` → `FoodHit`.
    - `GET /photo/:key{.+}` → imagen de R2 (solo revisores; solo claves `labels/...`).
  - `/api/me` agrega `is_reviewer: boolean`.

- [ ] **Step 1: Tests que fallan** (usuario `rev` con correo `rev@x.com`, otro `u1@x.com`):
  - no revisor → 403 `{error:'solo_revisores'}` en los tres endpoints.
  - `REVIEWER_EMAILS` con mayúsculas/espacios (`' Rev@X.com ,otro@x.com'`) reconoce a `rev` (probar `isReviewer` con env modificado).
  - GET lista solo pendientes, con `created_by_email:'u1@x.com'`.
  - aprobar → `review_status 'aprobado'`, `reviewed_by 'rev'`, `reviewed_at` no nulo; u2 ya lo encuentra en búsqueda.
  - aprobar con `values` (kcal corregida) → guarda valores y aprueba; `values` inválidos → 400.
  - ocultar → u2 no lo ve; u1 (creador) sí.
  - `POST` sobre id no pendiente o inexistente → 404.
  - foto: revisor obtiene bytes; clave fuera de `labels/` → 404.
  - `/api/me` → `is_reviewer` true para rev, false para u1.
- [ ] **Step 2: Correr** `npx vitest run --project worker test/worker/foods-review.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Montar `app.route('/api/foods/review', reviewRoutes)` **antes** de `app.route('/api/foods', foodRoutes)`. Las consultas de revisión cruzan usuarios: usar `c.env.DB` directo (no `scoped`), igual que `/api/me`.
- [ ] **Step 4: Correr** `npx vitest run --project worker` → PASS.
- [ ] **Step 5: Commit** — `feat(foods): apartado de revisión para alimentos compartidos`

---

### Task 6: IA — leer etiqueta y estimar porción

**Files:**
- Create: `src/worker/foods/ai.ts`
- Modify: `src/worker/foods/routes.ts` (rutas `POST /label`, `POST /portion-estimate`)
- Modify: `src/worker/meals/parse.ts` (exportar `decodeDataUrl`)
- Test: `test/worker/foods-ai.test.ts`

**Interfaces:**
- Consumes: `runAi`, `AiProvider` (`src/worker/ai/*`), `decodeDataUrl`, `LabelRead`, `FoodDraft` (T2).
- Produces:
  - `readLabel(ctx: AiCtx, image: string): Promise<{ ok: true; read: LabelRead } | { ok: false; error: 'no_entendido' | 'cuota_ia' }>` — `kind: 'food_label'`.
  - `estimatePortion(ctx: AiCtx, input: { name_es: string; brand?: string | null; portion_label: string }): Promise<{ ok: true; grams: number } | { ok: false; error: 'no_entendido' | 'cuota_ia' }>` — `kind: 'portion_estimate'`.
  - `POST /api/foods/label` `{ image }` → `LabelRead`; `POST /api/foods/portion-estimate` → `{ grams }`. Errores: 400 `datos_invalidos`, 422 `no_entendido`, 429 `cuota_ia`.

- [ ] **Step 1: Tests que fallan** (provider falso como en `parse-meal.test.ts`):
  - etiqueta `basis:'100g'` → draft igual, `portion_source:'etiqueta'`, `label_photo_key` empieza con `labels/u1/` y el objeto existe en R2.
  - `basis:'portion'`, `portion_g:30`, `kcal:120` → draft `kcal:400` (redondeo a 1 decimal, igual que `toPer100`).
  - `porción sin gramos`: `basis:'portion'`, `portion_g:null` → macros `undefined` en el draft, nombre y marca conservados.
  - valores fuera de rango (kcal 1500 por 100 g) → ese campo se omite del draft.
  - modelo devuelve basura dos veces → 422 `no_entendido`.
  - porción: modelo `{grams: 10}` → `{grams:10}`; `{grams: 5000}` → 422.
  - el `system` del request de porción incluye nombre, marca y porción del input.
- [ ] **Step 2: Correr** `npx vitest run --project worker test/worker/foods-ai.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Esquema zod del modelo: el JSON del spec (`name_es, brand, basis, portion_g, portion_label, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg`, todos nullable salvo `basis`); porción `{ grams: number }`. Prompts en español: leer solo lo impreso, nunca inventar, `null` si no se lee; porción: "peso típico en gramos de {portion_label} de {name_es} {brand}". Validación de `image` igual a `parseMealInput.image`.
- [ ] **Step 4: Correr** `npx vitest run --project worker` → PASS.
- [ ] **Step 5: Commit** — `feat(foods): leer tabla nutrimental y estimar gramos por porción con IA`

---

### Task 7: Componente de cámara y detector

**Files:**
- Create: `src/web/barcode.ts`, `src/web/components/Camara.tsx`
- Modify: `src/web/image.ts` (aceptar `Blob` además de `File`), `package.json` (dependencia `barcode-detector`), `src/web/styles.css` (estilos `.camara`)
- Test: `test/web/camara.test.tsx`

**Interfaces:**
- Produces:
  - `getDetector(): Promise<{ detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }>` — nativo si `window.BarcodeDetector` existe y `getSupportedFormats()` incluye `ean_13`; si no `import('barcode-detector/ponyfill')`. Formatos: los 4 de Global Constraints. Exportar `setDetectorForTests(d | null)`.
  - `<Camara mode="scan" onCode={(code: string) => void} onClose={() => void} />`
  - `<Camara mode="photo" onPhoto={(dataUrl: string) => void} onClose={() => void} maxDim?: number />` (default 1600 para etiquetas; la comida pasa 1024).
  - `compressMealPhoto(file: Blob, maxDim?, quality?)` — misma firma, acepta `Blob`.

- [ ] **Step 1: Instalar** `npm install barcode-detector` y verificar que `vite build` emite el `.wasm` como asset propio (no URL de CDN). Si el paquete por defecto apunta a jsDelivr, usar su función de configuración (`prepareZXingModule`/`setZXingModuleOverrides` según la versión instalada) con `locateFile` → URL importada vía `?url` del `.wasm` del paquete.
  Run: `npm run build` y `ls dist/client/assets | grep wasm`
  Expected: aparece un `.wasm`; `grep -r jsdelivr dist/client/assets` sin coincidencias.
- [ ] **Step 2: Tests que fallan** (mock de `navigator.mediaDevices.getUserMedia`, `HTMLMediaElement.prototype.play`, detector vía `setDetectorForTests`):
  - scan: detector devuelve `7501000111206` dos veces seguidas → `onCode('7501000111206')` una sola vez; una lectura aislada no dispara.
  - scan ignora códigos que no pasan `isValidBarcode`.
  - `permiso negado`: `getUserMedia` rechaza `NotAllowedError` → en `scan` aparece campo `Código de barras` + botón `Usar código`; en `photo` aparece `input[type=file]` y elegir archivo llama `onPhoto`.
  - cerrar detiene todas las pistas (`track.stop` llamado).
- [ ] **Step 3: Correr** `npx vitest run --project web test/web/camara.test.tsx` → FAIL.
- [ ] **Step 4: Implementar.** `getUserMedia({ video: { facingMode: 'environment' } , audio: false })`; bucle de detección cada 200 ms con `setInterval`; `navigator.vibrate?.(80)` al aceptar; foto: dibujar el cuadro del `<video>` en canvas → `toBlob` → `compressMealPhoto`. Atributos `playsInline` y `muted` en `<video>` (iOS).
- [ ] **Step 5: Correr** `npx vitest run --project web` → PASS.
- [ ] **Step 6: Commit** — `feat(web): componente de cámara con escáner de código de barras`

---

### Task 8: Nuevo alimento con escáner, foto de etiqueta, marca y porción aproximada

**Files:**
- Modify: `src/web/components/NuevoAlimento.tsx`
- Test: `test/web/nuevo-alimento.test.tsx` (ampliar)

**Interfaces:**
- Consumes: `Camara` (T7), `BarcodeLookup`, `FoodDraft`, `LabelRead` (T2), endpoints de T4/T6.
- Produces: `NuevoAlimento` props ampliadas: `{ initialName?; initialDraft?: FoodDraft; onCreated; onCancel }`. Campos con etiquetas `Marca` y `Código de barras`. Botones `Escanear código`, `Foto de la etiqueta`, `Calcular aproximado`.

- [ ] **Step 1: Tests que fallan** (mock de `apiJson` como en el archivo actual; `Camara` mockeado con `vi.mock` para disparar `onCode`/`onPhoto`):
  - `initialDraft` llena nombre, marca, código y macros.
  - escanear → `found` llama `onCreated(food)` sin guardar; `draft` llena el formulario; `not_found` deja el código puesto; `in_review` muestra el texto exacto de Global Constraints.
  - foto de etiqueta → POST `/api/foods/label`, llena campos, muestra `Revisa los valores antes de guardar`, y el POST de guardado incluye `source:'ai'` y `label_photo_key`.
  - con código se ve `Se compartirá cuando se revise. Mientras, solo tú lo verás.`; sin código `Solo tú lo verás.`
  - `Calcular aproximado` deshabilitado sin nombre de porción; con `1 rebanada` → POST `/api/foods/portion-estimate`, gramos = respuesta, texto `≈ 30 g (aproximado)`, guardado con `portion_source:'ia'`; editar gramos después → `portion_source:'usuario'`.
  - el POST incluye `brand` y `barcode` cuando se llenan.
  - los tests existentes siguen pasando.
- [ ] **Step 2: Correr** `npx vitest run --project web test/web/nuevo-alimento.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** Errores: `cuota_ia` → `Llegaste al límite de IA de hoy.`; `no_entendido` → `No pudimos leer la etiqueta. Captura los valores a mano.`
- [ ] **Step 4: Correr** `npx vitest run --project web` → PASS.
- [ ] **Step 5: Commit** — `feat(web): nuevo alimento con escáner, foto de etiqueta, marca y porción aproximada`

---

### Task 9: Buscar alimento con escáner y marca; caché local por código

**Files:**
- Modify: `src/web/components/FoodSearch.tsx`, `src/web/db/local.ts`
- Test: `test/web/food-search.test.tsx` (nuevo)

**Interfaces:**
- Consumes: `Camara` (T7), `NuevoAlimento` con `initialDraft` (T8), `BarcodeLookup` (T2).
- Produces: `FoodLite` agrega `brand?: string | null; barcode?: string | null; review_status?: ReviewStatus | null; portion_source?: PortionSource | null`. Dexie `version(3)`: `foods: 'id, name_es, barcode'`.

- [ ] **Step 1: Tests que fallan:**
  - botón `Escanear` junto a `Buscar`; código → GET `/api/foods/barcode/{code}`; `found` llama `onPick` y cachea en Dexie.
  - `draft`/`not_found` abre Nuevo alimento con `initialDraft` (incluye `barcode`); `in_review` muestra el texto exacto y botón `Crear alimento`.
  - sin red (`apiJson` lanza) y código en Dexie → `onPick` con el local; no está → `Escanear necesita conexión la primera vez`.
  - resultado con marca muestra `Pan tostado clásico · Bimbo`; con `review_status:'pendiente'` muestra `en revisión`.
- [ ] **Step 2: Correr** `npx vitest run --project web test/web/food-search.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** `npx vitest run --project web` → PASS.
- [ ] **Step 5: Commit** — `feat(web): escanear desde la búsqueda y mostrar marca`

---

### Task 10: Anotar por porciones en el editor de ingredientes

**Files:**
- Modify: `src/web/components/ItemEditor.tsx`
- Test: `test/web/item-editor.test.tsx` (nuevo)

**Interfaces:**
- Consumes: `portionCountLabel` (T2), `FoodLite.portion_source` (T9).
- Produces: `EditItem` agrega `portion_g?: number | null; portion_label?: string | null; portion_source?: PortionSource | null`; `fromFood` los copia del alimento.

- [ ] **Step 1: Tests que fallan:**
  - ítem con `portion_label:'1 pieza'`, `portion_g:10`, `portion_source:'off'` → botones `½ pieza`, `1 pieza`, `2 piezas`, `3 piezas` y texto `10 g c/u`; tocar `2 piezas` pone gramos `20`.
  - `portion_source:'ia'` → texto `≈ 10 g c/u`.
  - el campo de gramos sigue editable y escribir `25` actualiza el ítem.
  - sin porción → siguen `×0.5 ×1 ×1.5`.
- [ ] **Step 2: Correr** `npx vitest run --project web test/web/item-editor.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** Gramos = `clampGrams(Math.round(portion_g * n)).grams`.
- [ ] **Step 4: Correr** `npx vitest run --project web` → PASS (incluye `nueva-comida.test.tsx`).
- [ ] **Step 5: Commit** — `feat(web): anotar alimentos por porciones con gramos aproximados`

---

### Task 11: Pantalla Revisar alimentos

**Files:**
- Create: `src/web/screens/RevisarAlimentos.tsx`
- Modify: `src/web/app.tsx` (ruta `/revisar`), `src/web/screens/Perfil.tsx` (enlace si `is_reviewer`), `src/web/styles.css`
- Test: `test/web/revisar-alimentos.test.tsx`; ampliar `test/web/perfil.test.tsx`

**Interfaces:**
- Consumes: endpoints de T5 (`ReviewItem`), `NuevoAlimento` con `initialDraft` (T8) para Corregir — en modo corrección envía a `POST /api/foods/review/:id` con `{action:'aprobar', values}` en lugar de `POST /api/foods`. Agregar prop opcional a `NuevoAlimento`: `onSubmitValues?: (values) => Promise<FoodLite>`.
- Produces: ruta `/revisar`.

- [ ] **Step 1: Tests que fallan:**
  - Perfil muestra enlace `Revisar alimentos` solo si `/api/me` trae `is_reviewer: true`.
  - lista tarjetas con nombre, marca, código, kcal/proteína/carbohidratos/grasa por 100 g, porción, origen (`Open Food Facts` / `Foto de etiqueta` / `Captura manual`), correo de quien lo subió y `<img>` de la etiqueta si hay.
  - `Aprobar` → POST `{action:'aprobar'}` y la tarjeta desaparece; `Ocultar` → `{action:'ocultar'}`; `Corregir` abre el formulario y guardar manda `{action:'aprobar', values}`.
  - lista vacía → `No hay alimentos por revisar.`; 403 → `Solo los revisores pueden ver esta sección.`
- [ ] **Step 2: Correr** `npx vitest run --project web test/web/revisar-alimentos.test.tsx test/web/perfil.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** `npx vitest run --project web` → PASS.
- [ ] **Step 5: Commit** — `feat(web): pantalla para revisar alimentos compartidos`

---

### Task 12: Tomar foto de comida con la cámara integrada y verificación final

**Files:**
- Modify: `src/web/screens/NuevaComida.tsx:230-242,404-420`
- Test: `test/web/nueva-comida.test.tsx` (ampliar)

**Interfaces:**
- Consumes: `Camara mode="photo"` con `maxDim={1024}` (T7).

- [ ] **Step 1: Tests que fallan:**
  - pestaña Foto muestra botones `Tomar foto` y `Elegir de galería` (este último conserva el `input#meal-photo`).
  - `Tomar foto` abre `Camara` (mockeada); `onPhoto(dataUrl)` pone la vista previa igual que hoy; el análisis manda esa imagen.
  - los tests existentes de la pestaña siguen pasando.
- [ ] **Step 2: Correr** `npx vitest run --project web test/web/nueva-comida.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verificación completa**
  Run: `npx vitest run` y `npx tsc --noEmit -p .` y `npm run build`
  Expected: todo PASS, sin errores de tipos, build con `.wasm` propio.
- [ ] **Step 5: Prueba manual en teléfono** (`npm run dev` expuesto por HTTPS o desplegado a preview): escanear un producto real en Android e iPhone; negar permiso de cámara; anotar 2 piezas.
- [ ] **Step 6: Commit** — `feat(web): tomar foto de comida con la cámara integrada`

---

## Notas de despliegue

1. `npx wrangler d1 migrations apply <db> --remote` (aplica 0007–0010 si faltan).
2. `npx wrangler secret put REVIEWER_EMAILS` con el correo del dueño.
3. `npm run deploy`.
