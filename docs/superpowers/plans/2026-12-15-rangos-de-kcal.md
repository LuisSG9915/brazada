# Rangos de kcal — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** mostrar las calorías estimadas como un rango honesto y permitir corregir la porción con un toque.

**Architecture:** cada alimento guardado recuerda de dónde salieron sus gramos (`grams_source`). Una función compartida convierte ese origen en un margen de error y lo suma por comida y por día. El rango solo se muestra: las metas, los promedios, el TDEE y lo que recibe la IA siguen usando el valor central.

**Tech Stack:** Preact + Dexie (web), Hono Worker + D1, zod, vitest.

**Spec:** lo que pidió la persona son los dos primeros puntos; el resto son decisiones de este plan, aprobadas el 2026-12-15.
- "Mejor mostrar rangos y dejar corregir en un toque que gramos exactos falsos."
- 20 % de error en fotos es optimista para comida casera mexicana.
- Corregir debe verse: al fijar la porción, el rango se cierra.
- Fuera de alcance: rangos de proteína u otros nutrientes, Progreso, Revisión semanal, Cerrar día.

## Global Constraints

- Los márgenes son **supuestos de producto, no datos medidos**. En producción hay 45 alimentos estimados por la IA y ninguno corregido (2026-12-15), así que no se pueden calcular. Todos viven en una sola constante (`GRAM_ERROR`).
- Valor central = `kcal` guardado. No cambia ningún valor de `meal_items.kcal`, `daily_targets` ni TDEE.
- Migración nueva `0026`; no se editan las anteriores. Se aplica **antes** de desplegar el Worker.
- Filas y respuestas sin los datos nuevos (comidas viejas, caché del teléfono, cola de fotos) se ven como hoy o usan el origen deducido; nunca fallan.
- Copia en español, sin jerga: no usar "margen de error", "confianza" ni "±" en pantalla.
- Sin separador de miles, como el resto de la app. Rango con el carácter `–` (U+2013) sin espacios: `1550–2050 kcal`.

## Review Focus

1. Comida guardada antes de esta versión (`grams_source` null): rango si la estimó la IA, número si la escribió la persona. Test en Tarea 1.
2. Meta dentro del rango: no dice "cumplida" ni "faltan"; dice que está cerca. Test en Tarea 4.
3. "Igual que ayer" con una comida estimada: la copia sigue siendo estimada. Test en Tarea 2.
4. Tocar "Menos" dos veces: vuelve al valor original, no descuenta dos veces. Test en Tarea 3.
5. Sin conexión: Hoy muestra el mismo rango que con conexión. Test en Tarea 4.

---

### Task 1: Cálculo del rango

**Files:**
- Create: `src/shared/kcal-range.ts`
- Test: `test/shared/kcal-range.test.ts`

**Interfaces:**
- Produces:
```ts
export const GRAM_SOURCES = ['foto', 'texto', 'cuenta', 'ajuste', 'persona'] as const;
export type GramSource = (typeof GRAM_SOURCES)[number];
export type RangeItem = { kcal: number; grams: number; ai_grams?: number | null; ai_confidence?: number | null; cal_factor?: number | null; grams_source?: GramSource | null };
export type KcalRange = { mid: number; low: number; high: number };
export function effectiveSource(i: RangeItem, inputMode?: string | null): GramSource;
export function itemError(i: RangeItem, inputMode?: string | null): number;        // kcal absolutas hacia cada lado
export function mealError(items: RangeItem[], inputMode?: string | null): number;  // suma directa
export function dayRange(meals: { kcal: number; kcal_err?: number | null }[]): KcalRange | null;
export function toRange(mid: number, err: number): KcalRange;
export function isWide(r: KcalRange): boolean;                   // high − mid > mid × 0.10 + 0.06: el 10 % exacto no es ancho aunque kcal venga redondeada al entero (medio kcal × 10 % = 0.05)
export function rangeText(r: KcalRange): string;                 // lo mismo que kcalLabel pero sin ' kcal': "580–870" o "420"
export function kcalLabel(r: KcalRange): string;                 // "580–870 kcal" o "420 kcal"
export function remainingLabel(target: number, r: KcalRange): string | null; // null = usar el texto actual
```

`GRAM_ERROR` (fracción hacia cada lado):

| Origen | Confianza ≥ 0.8 | 0.5 a < 0.8 | < 0.5 o sin dato |
|---|---|---|---|
| foto | 0.35 | 0.45 | 0.50 |
| texto | 0.25 | 0.35 | 0.50 |
| cuenta, ajuste | 0.20 | 0.20 | 0.20 |
| persona | 0.10 | 0.10 | 0.10 |

Con `cal_factor` (la app ya aprendió de esa persona), foto y texto usan como máximo 0.25.

Reglas:
- `effectiveSource(i, inputMode?)` sin `grams_source`: si `ai_grams > 0`, `foto` cuando `inputMode === 'photo'` y `texto` en otro caso; si no hay `ai_grams`, `persona`. `itemError` y `mealError` aceptan el mismo segundo parámetro opcional y lo pasan.
- Si el origen es foto, texto o cuenta y hay `ai_grams`, pero `grams` se aparta de `ai_grams × (cal_factor ?? 1)` más de `max(1 g, 2 %)`, es `persona`: alguien lo editó.
- Dentro de una comida los errores se suman, porque una foto mal leída falla en todo. Entre comidas se combinan con raíz de suma de cuadrados, porque unas fallan hacia arriba y otras hacia abajo.
- `dayRange` devuelve null si no hay comidas o si a alguna le falta `kcal_err`.
- `low` nunca baja de 0. Redondeo: múltiplos de 10 si `high < 1000`; si no, de 50. Si el rango no es ancho o ambos extremos redondean igual, se muestra `Math.round(mid)`.
- `remainingLabel`: null si el rango no es ancho o si `low > target`; `"Estás cerca de tu meta"` si `low <= target <= high`; si no, `"Faltan entre A y B kcal"`, con A = target − high y B = target − low, redondeados a 50 y A mínimo 0. Si A y B redondean igual, null.

- [ ] **Step 1: tests que fallan**
```ts
const taco = { kcal: 729, grams: 300, ai_grams: 300, ai_confidence: 0.9, grams_source: 'cuenta' } as const;
kcalLabel(toRange(729, itemError(taco)))                                  // '580–870 kcal'
effectiveSource({ kcal: 100, grams: 100, ai_grams: 100 })                 // 'texto'
effectiveSource({ kcal: 100, grams: 100, ai_grams: 100 }, 'photo')        // 'foto'
effectiveSource({ kcal: 100, grams: 100, ai_grams: null })                // 'persona'
effectiveSource({ ...taco, grams: 250 })                                  // 'persona'
effectiveSource({ kcal: 1, grams: 120, ai_grams: 100, cal_factor: 1.2, grams_source: 'texto' }) // 'texto'
itemError({ kcal: 400, grams: 100, ai_grams: 100, ai_confidence: 0.6, grams_source: 'foto' })   // 180
itemError({ kcal: 400, grams: 120, ai_grams: 100, ai_confidence: 0.6, cal_factor: 1.2, grams_source: 'foto' }) // 100
mealError([taco, taco])                                                   // toBeCloseTo(291.6)
const dia = dayRange([{ kcal: 500, kcal_err: 125 }, { kcal: 700, kcal_err: 175 }, { kcal: 600, kcal_err: 150 }])!;
kcalLabel(dia)                                                            // '1550–2050 kcal'
dayRange([{ kcal: 500, kcal_err: 125 }, { kcal: 700 }])                   // null
dayRange([])                                                              // null
kcalLabel(toRange(420, 42))                                               // '420 kcal'
kcalLabel(toRange(155.3, itemError({ kcal: 155.3, grams: 100, grams_source: 'persona' })))  // '155 kcal'
const fijos = [155.3, 731.7, 48.9].map((kcal) => ({ kcal, grams: 100, grams_source: 'persona' as const }));
kcalLabel(toRange(935.9, mealError(fijos)))                               // '936 kcal'
kcalLabel(toRange(155, 15.53))                                            // '155 kcal' (kcal redondeada, error sin redondear)
kcalLabel(toRange(9, 0.94))                                               // '9 kcal'; isWide === false
kcalLabel(toRange(0, 0))                                                  // '0 kcal'
kcalLabel(toRange(9, 2))                                                  // '9 kcal'
remainingLabel(2200, dia)                                                 // 'Faltan entre 150 y 650 kcal'
remainingLabel(1900, dia)                                                 // 'Estás cerca de tu meta'
remainingLabel(1400, dia)                                                 // null
remainingLabel(2200, toRange(1800, 90))                                   // null
remainingLabel(500, toRange(100, 15))                                     // null (400 y 400)
rangeText(dia)                                                            // '1550–2050'
```
- [ ] **Step 2:** `npx vitest run test/shared/kcal-range.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mismo comando → PASS.
- [ ] **Step 5:** commit `feat: cálculo del rango de kcal según el origen de los gramos`.

### Task 2: Guardar el origen de los gramos

**Files:**
- Create: `migrations/0026_grams_source.sql`
- Modify: `src/shared/entities.ts` (`mealItemSchema`), `src/worker/sync/apply.ts:~125` (`KEEP_IF_NULL.meal_item`), `src/worker/meals/parse.ts` (`ParsedItem`, `finalize`), `src/worker/meals/routes.ts` (`/repeat`, `/templates`, detalle), `src/worker/meals/calibration.ts` (`SampleRow`, `groupSamples`, consulta)
- Test: `test/worker/sync.test.ts`, `test/worker/parse-meal.test.ts`, `test/worker/repeat.test.ts`, `test/worker/meals-edit.test.ts`, `test/worker/calibration.test.ts`

**Interfaces:**
- Consumes: `GRAM_SOURCES`, `GramSource` (Tarea 1).
- Produces: `meal_items.grams_source TEXT NULL CHECK (grams_source IN ('foto','texto','cuenta','ajuste','persona'))`; `mealItemSchema.grams_source` opcional; `ParsedItem.grams_source: 'foto' | 'texto' | 'cuenta'`; detalle de comida con `grams_source` y `cal_factor` por alimento; plantillas con `grams_source`, `ai_confidence` y `cal_factor` por alimento.

- [ ] **Step 1: tests que fallan**
  - Sync: guarda `grams_source:'cuenta'` y la descarga a otro teléfono lo devuelve junto con `ai_grams`, `ai_confidence` y `cal_factor`; un envío posterior con null no lo borra; un valor desconocido se rechaza como dato inválido.
  - Parse: "3 tacos" con `count:3, unit:'taco'` → `'cuenta'`; sin conteo → `'texto'`; con imagen → `'foto'`, también en `hidden_additions`.
  - Repeat: origen con `grams_source:'foto', ai_confidence:0.6, cal_factor:1.2` → la copia conserva los tres y deja `ai_grams` null; origen viejo con `ai_grams:100` y `grams_source` null → la copia tiene `'texto'`.
  - Detalle: devuelve `grams_source` y `cal_factor`. Plantillas: devuelven `grams_source` de la comida más reciente del grupo.
  - Calibración: 5 muestras de razón 1.5 y 6 contadas sin editar → factor 1.5 con 5 muestras. Una contada y luego corregida sí cuenta. 6 muestras con `'ajuste'` no cambian el factor.
- [ ] **Step 2:** `npx vitest run test/worker/sync.test.ts test/worker/parse-meal.test.ts test/worker/repeat.test.ts test/worker/meals-edit.test.ts test/worker/calibration.test.ts` → FAIL.
- [ ] **Step 3:** implementar. La migración es un `ALTER TABLE ... ADD COLUMN`, sin rellenar filas viejas. `/repeat` y `/templates` calculan el origen con `effectiveSource`. En calibración se omite una muestra con `grams_source = 'cuenta'` si `isUneditedCalibrated(grams, ai_grams, 1)`, y siempre las de `'ajuste'`: un toque para toda la comida no dice nada fiable de cada alimento.
- [ ] **Step 4:** tests → PASS; `npm test` termina con código 0.
- [ ] **Step 5:** commit `feat: guardar de dónde salen los gramos de cada alimento`.

### Task 3: Rango y corrección en un toque al registrar

**Files:**
- Modify: `src/web/components/ItemEditor.tsx`, `src/web/screens/NuevaComida.tsx` (`Parsed`, `fromParsed`, `MealDetail`, carga local y del servidor al editar, `useTemplate`, guardado)
- Test: `test/web/item-editor.test.tsx`, `test/web/nueva-comida.test.tsx`

**Interfaces:**
- Consumes: Tareas 1 y 2.
- Produces: `EditItem.grams_source?: GramSource | null` y `EditItem.base_source?: GramSource | null` (origen al cargar).

Comportamiento:
- Cada alimento y el total muestran `kcalLabel`. El total usa `mealError`.
- Escribir gramos o tocar un botón de porción pone `grams_source: 'persona'`, aunque los gramos no cambien. El rango de ese alimento se cierra.
- Cambiar de alimento conserva el origen: los gramos siguen siendo los estimados.
- Si algún alimento tiene `base_source` foto o texto y la persona no lo fijó (`grams_source !== 'persona'`), sobre el total aparece `¿Cuánto fue?` con dos botones, `Menos` y `Más` (`aria-pressed`). Ajustan ×0.75 y ×1.25 desde `base_grams` solo los alimentos con `base_source` foto o texto que la persona no fijó, y les ponen `'ajuste'`. Tocar el botón activo restaura `base_grams` y `base_source`. Pasar de uno a otro parte siempre de `base_grams`. Cuál está activo se deduce de los alimentos (`'ajuste'` con gramos menores o mayores que `base_grams`), no de un estado aparte: si se interpreta otra comida, ningún botón queda marcado.
- Bajo el total, solo si el rango es ancho: `Es un rango porque la porción es estimada. Ajusta los gramos y se cierra.`
- Alimentos de catálogo, recetas y código de barras agregados a mano: `'persona'`. Plantillas: el origen, la confianza y el factor que manda el servidor.
- Al cargar algo sin `grams_source` (comida vieja, resultado guardado en la cola de fotos), el origen se resuelve con `effectiveSource(item, input_mode)` y con ese se guarda.

- [ ] **Step 1: tests que fallan**
  - Editor: alimento de 400 kcal/100 g con 100 g, `texto` y confianza 0.9 muestra `300–500 kcal`; al tocar ×1 muestra `400 kcal` y desaparece la explicación.
  - `Menos` → 75 g y `aria-pressed="true"`; `Menos` otra vez → 100 g y origen `texto`; `Menos` y luego `Más` → 125 g. Un alimento escrito por la persona no cambia.
  - Sin alimentos estimados no existe `¿Cuánto fue?`.
  - Guardado: el `meal_item` lleva `grams_source` correcto en los cuatro casos (estimado, contado, ajustado, escrito).
  - Editar una comida calibrada (`ai_grams:100, cal_factor:1.2, grams:120, grams_source:'texto'`) muestra rango y conserva el factor al guardar.
  - Los tests actuales que esperan `131 kcal`, `196 kcal` y `327 kcal` se actualizan solo si ese alimento es estimado.
- [ ] **Step 2:** `npx vitest run test/web/item-editor.test.tsx test/web/nueva-comida.test.tsx` → FAIL.
- [ ] **Step 3:** implementar. `ItemEditor` solo se usa en `NuevaComida.tsx`.
- [ ] **Step 4:** tests → PASS; `npx tsc --noEmit` limpio.
- [ ] **Step 5:** commit `feat: rango de kcal y ajuste de un toque al registrar`.

### Task 4: Rango en Hoy

**Files:**
- Modify: `src/worker/day/summary.ts` (consulta de comidas y `meals[]`), `src/web/screens/Hoy.tsx` (`MealSummary`, `localDay`, anillo, leyenda, lista de comidas)
- Test: `test/worker/day-summary.test.ts`, `test/web/hoy.test.tsx`

**Interfaces:**
- Consumes: `mealError`, `dayRange`, `kcalLabel`, `remainingLabel`, `isWide` (Tarea 1); `grams_source` (Tarea 2).
- Produces: `meals[].kcal_err?: number` en `GET /api/day`.

Comportamiento:
- Lista: cada comida muestra `kcalLabel(toRange(m.kcal, m.kcal_err))`; sin `kcal_err`, el número de hoy.
- Leyenda de calorías: `1550–2050 / 2200 kcal`. Debajo, `remainingLabel`; si es null, el texto actual (`gap`). `Estás cerca de tu meta` no lleva la palomita de meta cumplida.
- Centro del anillo: si el rango es ancho, `≈` y el valor central redondeado a 50 (`≈400`), mínimo 0. El arco y su porcentaje siguen el valor central; si la meta cae dentro del rango, el arco puede verse completo mientras el texto dice que está cerca, y se acepta.
- `kcal_err` no debe llegar a lo que se manda a la IA: comprobar quién más usa `daySummary`.
- La mascota, la proteína, Cerrar día y el promedio de 7 días no cambian.

- [ ] **Step 1: tests que fallan**
  - Worker: comida con 729 kcal contadas y 100 kcal escritas → `kcal_err` 155.8 (`toBeCloseTo`); una comida sin alimentos → 0; los alimentos borrados y los de otra persona no suman.
  - Hoy con el día de la Tarea 1 (500, 700 y 600 kcal) y meta 2200: `1550–2050`, `Faltan entre 150 y 650 kcal`, `≈400`. Con meta 1900: `Estás cerca de tu meta`. Con meta 1400: el texto actual de meta cumplida.
  - Sin conexión, con las mismas comidas en la base local: los mismos textos.
  - Respuesta guardada sin `kcal_err`: `Faltan 906 kcal`, como hoy.
- [ ] **Step 2:** `npx vitest run test/worker/day-summary.test.ts test/web/hoy.test.tsx` → FAIL.
- [ ] **Step 3:** implementar. El servidor y `localDay` usan la misma `mealError` y le pasan el `input_mode` de la comida.
- [ ] **Step 4:** tests → PASS; `npm test` termina con código 0; `npx tsc --noEmit` limpio; `npm run build` correcto.
- [ ] **Step 5:** comprobar a 360 px de ancho que la leyenda y el centro del anillo no se cortan. Commit `feat: rango de kcal en Hoy`.

### Task 5: Publicar y revisar los márgenes

**Files:** Modify: `docs/especificacion.md` (apartado de estimación: tabla de márgenes, que son supuestos, y cómo revisarlos).

- [ ] **Step 1:** commit `docs: márgenes del rango de kcal`.
- [ ] **Step 2:** con permiso de la persona: `npx wrangler d1 migrations apply brazada --remote` y después `npm run deploy`.
- [ ] **Step 3:** con sesión iniciada: registrar "3 tacos de bistec" (esperado `580–870 kcal`), fijar la porción (se cierra) y ver Hoy con y sin conexión.
- [ ] **Step 4:** cuando haya unas 50 correcciones, comparar `abs(grams / ai_grams − 1)` por origen y confianza con la tabla y ajustar `GRAM_ERROR`. No antes: con menos datos sería ruido.

## Dependencias

Tarea 1 → 2 → 3 y 4 → 5. Las tareas 3 y 4 no comparten archivos.
