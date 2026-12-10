# Escáner de código de barras, revisión de alimentos, medidas aproximadas y cámara integrada

Fecha: 2026-12-10 · Estado: propuesta para aprobación

## Por qué

Al registrar comidas faltan productos en el catálogo (caso real: "pan tostado"). Hoy la única salida es
"Crear alimento" tecleando los valores de la etiqueta, lo creado queda solo para quien lo hizo, y además
hay que saber cuántos gramos pesa una porción ("1 rebanada" — ¿cuántos gramos son?). Se quiere:

- no teclear valores: que vengan de una fuente externa (Open Food Facts) o de leer la etiqueta;
- escanear el código de barras en vivo con la cámara, sin tomar ni subir fotos;
- que lo dado de alta sirva a otros usuarios, **sin mezclar marcas** y **solo después de revisarlo**;
- que la app dé un aproximado en gramos de una porción, y anotar "2 rebanadas" en lugar de gramos,
  sin quitar el campo de gramos para quien pesa;
- usar la cámara integrada donde hoy se elige una foto de comida.

Usuarios con iPhone y Android.

## Metas

1. **Escanear** desde Nuevo alimento y desde Buscar alimento: la cámara detecta el código en vivo.
2. **Resolver el código**: propio → compartido aprobado → Open Food Facts → formulario vacío con el código.
3. **Leer la tabla nutrimental con foto** (valores y porción); la persona revisa antes de guardar.
4. **Regla de visibilidad** (acordada):
   - con código de barras → se comparte, muestra la marca, **pero los demás lo ven hasta que un revisor lo aprueba**;
   - sin código (manual o foto de etiqueta) → privado, solo para quien lo creó.
5. **Apartado "Revisar alimentos"** para revisores: aprobar, corregir u ocultar.
6. **Medidas aproximadas**: gramos por porción desde la etiqueta, Open Food Facts o, si no hay, estimación de IA marcada como aproximada.
7. **Anotar por porciones** al agregar a la comida ("1 · 2 · 3 piezas"), conservando el campo de gramos.
8. **Cámara integrada** (componente único) para escáner, foto de etiqueta y foto de comida.

## No-metas

- Capturas del reloj en Check-in (sueño) y Nuevo entreno: son capturas de galería; se quedan como están.
- Pantalla para administrar revisores (se configuran en el servidor).
- Varias porciones por alimento (p. ej. "1 rebanada" y "1 paquete"): una porción por alimento, como hoy.
- Cambiar las porciones de los alimentos USDA existentes.
- Códigos QR u otros formatos que no sean de producto; escanear sin conexión productos nunca vistos.

## Anti-metas

- Que un número mal leído o mal tecleado aparezca a otros usuarios sin que nadie lo haya revisado.
- Que valores de una marca se presenten como de otra.
- Que la foto se suba solo para leer un código (la detección es en el teléfono).
- Presentar una estimación de IA como si fuera dato exacto.
- Romper el flujo actual: sin permiso de cámara, todo funciona como hoy (selector de archivos).
- Hacer más pesada la carga inicial de la app.

## Enfoques considerados (escáner)

| Enfoque | A favor | En contra |
|---|---|---|
| **A. `BarcodeDetector` nativo + respaldo ZXing en WebAssembly** (elegido) | Mismo código en ambos teléfonos; buena lectura con poca luz o bolsas arrugadas | En iPhone descarga ~1 MB la primera vez que se abre el escáner (luego queda en caché) |
| B. Librería JavaScript pura (`@zxing/browser`) | ~400 KB, sin WebAssembly | Más lenta, falla más con empaques curvos; poco mantenida |
| C. SDK comercial (Scandit, STRICH) | La mejor lectura | De pago; descartado |

Para la revisión se consideró también "visible al momento con etiqueta *sin revisar*"; se eligió
**oculto a los demás hasta aprobar**.

## Diseño

### Base de datos — migración `0010_barcode_foods.sql`

Columnas nuevas en `foods`:

| Columna | Uso |
|---|---|
| `created_by TEXT` | quién dio de alta un compartido (los compartidos tienen `owner_user_id IS NULL`) |
| `review_status TEXT CHECK (review_status IN ('pendiente','aprobado','oculto'))` | `NULL` para USDA y privados |
| `reviewed_by TEXT`, `reviewed_at TEXT` | quién y cuándo revisó |
| `label_photo_key TEXT` | clave R2 de la foto de etiqueta (solo compartidos) |
| `portion_source TEXT CHECK (portion_source IN ('etiqueta','off','ia','usuario'))` | de dónde salió `default_portion_g`; `'ia'` = aproximado |

- `CREATE UNIQUE INDEX foods_barcode_shared ON foods(barcode) WHERE owner_user_id IS NULL AND barcode IS NOT NULL;`
  (un solo compartido por código, en cualquier estado).
- La marca no está en `foods_fts` (solo `name_es, aliases`): el servidor agrega la marca a `aliases` al guardar.

### Visibilidad (un solo lugar)

Hoy se repite `(owner_user_id IS NULL OR owner_user_id = :uid)` en `foods/routes.ts`, `meals/parse.ts`,
`sync/apply.ts` y `recipes/routes.ts`. Se reemplaza por un fragmento único `visibleFood(alias)`:

```
f.owner_user_id = :uid
OR (f.owner_user_id IS NULL AND (f.review_status IS NULL OR f.review_status = 'aprobado'))
OR (f.owner_user_id IS NULL AND f.created_by = :uid AND f.review_status = 'pendiente')
```

Lo que ya se anotó en comidas no se pierde si después se oculta (los resúmenes usan `LEFT JOIN` sin filtro).

### Revisores

- Variable de entorno `REVIEWER_EMAILS` (lista separada por comas) en `wrangler.jsonc` / `.dev.vars.example`.
- Middleware `requireReviewer`: compara el correo del usuario de la sesión contra la lista; si no → 403.
- `GET /api/me` (o el endpoint de perfil existente) agrega `is_reviewer: boolean` para mostrar el apartado.

### Servidor (`src/worker/foods/`)

- `FOOD_COLS`/`FoodHit` incluyen `brand`, `barcode`, `review_status`, `portion_source`.
- **`GET /api/foods/barcode/:code`**
  1. Valida EAN-8, EAN-13, UPC-A o UPC-E con dígito verificador. Si no → 400.
  2. Propio con ese código → `found`. Compartido aprobado → `found`. Compartido pendiente creado por mí → `found`.
  3. Compartido pendiente de otro → `{ status: 'in_review' }`. Compartido oculto → se trata como inexistente
     para todos salvo quien lo subió.
  4. Si no hay compartido, consulta Open Food Facts:
     `https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=product_name,product_name_es,brands,nutriments,serving_quantity,serving_size`
     con `User-Agent: Brazada/1.0` (sin datos personales), tiempo límite ~4 s.
     - Datos completos (nombre + kcal, proteína, carbohidratos, grasa por 100 g, válidos según
       `personalFoodSchema`) → se inserta compartido `source='off'`, `review_status='pendiente'`,
       `created_by` = quien escaneó, porción de `serving_quantity`/`serving_size` con `portion_source='off'`
       → `found` (la persona lo usa de inmediato; los demás cuando se apruebe).
     - `sodium_100g` viene en gramos → ×1000 para `sodium_mg`. Nombre: `product_name_es` o `product_name`. Marca: primer valor de `brands`.
     - Incompletos → `{ status: 'draft', draft }` sin guardar. No existe o falla → `{ status: 'not_found', barcode }`.
- **`POST /api/foods`** (existente):
  - con `barcode` válido y sin compartido para ese código → compartido `pendiente` (`owner_user_id NULL`, `created_by = uid`).
  - con `barcode` pero ya existe un compartido (pendiente de otro, aprobado u oculto) → se guarda **privado**
    con ese código (el índice único solo aplica a compartidos).
  - sin `barcode` → privado, como hoy.
  - acepta `source: 'user' | 'ai'`, `portion_source`, y `label_photo_key` (solo se conserva si queda compartido).
- **`PUT /api/foods/:id`**: igual que hoy, solo propios. Un compartido pendiente lo puede corregir quien lo
  subió mientras siga pendiente.
- **`POST /api/foods/label`** — `{ image }` (misma validación que `parseMealInput`). Visión vía `runAi`.
  El modelo devuelve:
  `{ name_es, brand, basis: '100g'|'portion', portion_g, portion_label, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg }`
  (`null` lo que no lea). El servidor convierte a por 100 g si `basis='portion'`, valida rangos y guarda la
  imagen en R2 (bucket `PHOTOS`, prefijo `labels/`); responde `{ draft, label_photo_key }`. Si el alimento
  termina privado, la clave se descarta y la imagen se borra al guardar (o una limpieza posterior borra
  `labels/` sin alimento asociado de más de 1 día).
- **`POST /api/foods/portion-estimate`** — `{ name_es, brand?, portion_label }` → `{ grams }`.
  IA de texto con instrucción de dar el peso típico de esa porción; valida 1–2000 g. El cliente lo marca
  `portion_source='ia'`.
- **Revisión** (requieren revisor):
  - `GET /api/foods/review` — pendientes, más antiguos primero, con correo de quien subió, `source`,
    URL de la foto de etiqueta (servida solo a revisores) y datos de Open Food Facts si aplica.
  - `POST /api/foods/:id/review` — `{ action: 'aprobar' | 'ocultar', values? }`. Con `values` corrige
    (mismo esquema que `personalFoodSchema`) y aprueba. Guarda `reviewed_by`, `reviewed_at`.

### Cliente

- **`components/Camara.tsx`** — pantalla completa:
  - `getUserMedia({ video: { facingMode: 'environment' } })`; cerrar detiene la cámara.
  - modo `scan`: detección ~5 veces/s de `ean_13, ean_8, upc_a, upc_e`; acepta tras 2 lecturas iguales seguidas;
    vibra si se puede.
  - modo `photo`: disparador; captura a canvas y comprime con `image.ts` (se generaliza para aceptar canvas/Blob).
  - sin permiso o sin cámara: `<input type="file" accept="image/*">` actual; en `scan`, escribir el código a mano.
- **`web/barcode.ts`** — `getDetector()`: `window.BarcodeDetector` si soporta los formatos; si no,
  `import('barcode-detector/ponyfill')` (motor zxing-wasm) cargado de forma diferida. El `.wasm` se sirve
  **desde la propia app** (no CDN), excluido del precache inicial y cacheado al primer uso.
- **`NuevoAlimento.tsx`**
  - botones **Escanear código** y **Foto de la etiqueta**; campos nuevos **Marca** y **Código de barras**.
  - aviso: con código → "Se compartirá cuando se revise. Mientras, solo tú lo verás."; sin código → "Solo tú lo verás."
  - porción: si viene de etiqueta u Open Food Facts se llena sola. Si la persona escribe "Nombre de la
    porción" y deja vacíos los gramos, botón **Calcular aproximado** → `portion-estimate`; se muestra
    "≈ 30 g (aproximado)" editable. Si la persona cambia los gramos, `portion_source='usuario'`.
- **`FoodSearch.tsx`**
  - botón **Escanear** junto a Buscar. `found` → se elige; `draft`/`not_found` → Nuevo alimento con lo que haya;
    `in_review` → "Este producto está en revisión. Puedes capturar el tuyo mientras." + botón crear.
  - resultados con marca: `Pan tostado clásico · Bimbo   410 kcal/100 g · 1 pieza`; los propios pendientes
    muestran "en revisión".
  - sin conexión: busca el código en Dexie; si no está, "Escanear necesita conexión la primera vez".
- **`ItemEditor.tsx`** — si el alimento tiene `portion_label` y `default_portion_g`:
  - fila de botones **½ · 1 · 2 · 3** porciones con el nombre de la porción
    (`1 pieza`, `2 piezas`…; si la etiqueta empieza con "1 ", se cambia el número y se pluraliza la palabra
    con regla simple: vocal +s, consonante +es) y el texto `≈ 10 g c/u` (el `≈` solo si `portion_source='ia'`;
    si es exacto: `10 g c/u`).
  - el campo de gramos se queda y sigue siendo editable; tocar un botón de porción lo actualiza.
  - sin porción: se quedan los botones ×0.5 ×1 ×1.5 actuales.
- **`screens/RevisarAlimentos.tsx`** — acceso desde Perfil solo si `is_reviewer`. Lista de pendientes; cada
  tarjeta muestra nombre, marca, código, valores por 100 g, porción, origen, quién lo subió y la foto de
  etiqueta. Acciones: **Aprobar**, **Corregir** (abre el formulario de alimento con los valores), **Ocultar**.
- **`db/local.ts`**: Dexie versión 3, `foods: 'id, name_es, barcode'`.
- **`NuevaComida.tsx` (pestaña Foto)**: **Tomar foto** abre `Camara` en modo `photo`; se conserva
  **Elegir de galería**. El resto del flujo no cambia.

### Pruebas

- Validación de códigos y mapeo de Open Food Facts (sodio g→mg, incompletos → draft) con `fetch` simulado.
- `GET /api/foods/barcode/:code`: orden propio > aprobado > pendiente mío > `in_review` > OFF > `not_found`; el
  resultado de OFF queda guardado como pendiente.
- Visibilidad: otro usuario no ve pendientes ni ocultos en búsqueda, por código ni en `parse.ts`/`sync`; sí los
  ve tras aprobar; quien subió siempre ve el suyo.
- `POST /api/foods`: compartido pendiente con código; privado si el código ya tiene compartido; privado sin código.
- Revisión: 403 a no revisores; aprobar, corregir y ocultar cambian visibilidad.
- `label` y `portion-estimate` con IA simulada: conversión por porción → por 100 g, rangos inválidos rechazados.
- UI: escáner con detector simulado; fallback sin permiso de cámara; botones de porción actualizan gramos y el
  campo de gramos sigue editable; `≈` solo en porciones estimadas; Revisar alimentos oculto a no revisores.

## Decisiones acordadas

- Escáner enfoque A. Con código → compartido tras revisión, con marca; sin código → privado.
- Los demás ven un compartido solo cuando está aprobado (incluye lo que viene de Open Food Facts).
- Apartado de revisión con aprobar / corregir / ocultar.
- Medidas: etiqueta → Open Food Facts → estimación de IA marcada como aproximada; se anota por porciones y se
  conserva el campo de gramos.
- Lo de Open Food Facts se guarda sin pedir confirmación a quien escanea.
- `User-Agent` genérico hacia Open Food Facts.

## Decisiones tomadas por el diseñador (corregibles)

- Revisores definidos por `REVIEWER_EMAILS` en el servidor; al inicio, solo el dueño.
- Un compartido pendiente lo puede corregir quien lo subió; aprobado u oculto, solo el revisor.
- Si un código ya tiene compartido de otra persona, lo que capture alguien más queda privado.
- Foto de etiqueta: se guarda solo si el alimento queda compartido (para revisarla).
- Una porción por alimento.

## Para el implementador

- Diseño visual de la pantalla de cámara y de Revisar alimentos siguiendo `styles.css`.
- Prompts exactos de IA para leer la etiqueta y estimar porciones.
- Configuración de vite-plugin-pwa para servir y excluir el `.wasm` del precache.
- Cómo se obtiene el correo del usuario en sesión para `requireReviewer` (ver middleware de auth existente).
