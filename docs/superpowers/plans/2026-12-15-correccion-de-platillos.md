# Corrección de platillos — Plan de implementación

> **Estado:** implementado en `main` el 2026-12-15 (commits `863e90d` a `8e5fee4`). Este plan queda como registro: no volver a ejecutar las tareas. Las casillas no se marcaron durante el trabajo. El código se apartó del texto en las reglas de «Diferencias con el código»; ahí vale el código. Falta confirmar los pasos de producción del final.

**Problema:** una foto de atún a la mexicana quedó registrada como "Muslo de pollo guisado" y la persona lo notó después, en Hoy, con las kcal ya contadas.

**Goal:** que Brazada pregunte cuando la IA duda de la proteína de un platillo en una foto, y que siempre se pueda aclarar después de una foto, antes de guardar y sin perder lo que la persona ya cambió.

**Architecture:** una función compartida reconoce proteínas en un nombre. El Worker la usa para preguntar, solo en fotos, cuando la confianza es baja. También la usa para descartar alimentos del catálogo con otra proteína, elegidos por la IA o por parecido; esto aplica a foto, texto, voz y adiciones ocultas. La pantalla fusiona cada aclaración con la lista actual mediante una función pura. Cada alimento guardado conserva lo que la IA propuso primero, y los alimentos cambiados dejan de contar para las porciones aprendidas. Se agrega "Atún a la mexicana" al catálogo.

**Tech Stack:** Preact + Dexie (web), Hono Worker + D1 + Vectorize, zod, vitest.

**Spec:** [diseño de la corrección de platillos](../specs/2026-12-15-correccion-de-platillos-design.md) (aprobado el 2026-12-15). Ahí están las [no-metas](../specs/2026-12-15-correccion-de-platillos-design.md#no-metas), los [enfoques considerados](../specs/2026-12-15-correccion-de-platillos-design.md#enfoques-considerados) y [cómo se mide](../specs/2026-12-15-correccion-de-platillos-design.md#cómo-se-mide). Se descartó cambiar solo la instrucción de la IA, porque ya pregunta de forma irregular.

**Fuera de alcance:** mejorar el reconocimiento de la IA y una función para corregir comidas ya guardadas.

## Global Constraints

- Se pregunta por la proteína si `confidence` es menor que `PROTEIN_ASK_BELOW = 0.7`, con las demás condiciones de §1 del diseño. La pregunta nunca bloquea Guardar.
- Los textos de la interfaz son exactos (tabla de abajo). La pantalla reconoce la pregunta de Brazada comparando la frase completa: si cambia, debe cambiar igual en el Worker y en la web.
- Una aclaración nunca cambia un alimento que la persona eligió o agregó. Los gramos que la persona ajustó se conservan, salvo que la aclaración mencione una cantidad de ese alimento y la IA los haya cambiado.
- Migraciones nuevas: `0027_mx_recipes_2.sql` y `0028_ai_original.sql`. No se edita ninguna anterior.
- `0023_mx_recipes.sql` debe seguir idéntica a lo que genera `scripts/build-mx-recipes.ts`.
- Los campos nuevos son opcionales en la pantalla, porque la cola sin conexión puede contener resultados de una versión anterior.
- No cambiar cómo se calculan `confidence`, el rango de kcal ni sus márgenes.
- El trabajo se hizo en la rama `feat/correccion-platillos`, ya integrada en `main`.
- Aplicar migraciones en producción y desplegar queda fuera de las tareas: requiere la aprobación del responsable del repositorio.

| Texto | Dónde y cuándo aparece |
|---|---|
| `¿Es correcto «{nombre}»? Si no, escribe qué es.` | Pregunta de Brazada, generada por el Worker |
| `Está bien` | Botón que cierra la pregunta de Brazada |
| `Omitir` | Botón que cierra una pregunta de la IA |
| `¿Algo no es correcto?` | Enlace después de una foto, cuando no hay pregunta |
| `Calculado con: {alimento}` | En cada alimento, si el del catálogo tiene otro nombre |
| `Ej. es atún, sin aceite` | Ejemplo en la nota, que se escribe antes de analizar |
| `Ej. es atún` | Ejemplo en la aclaración, que se escribe después de analizar |

## Review Focus

1. Dos alimentos con el mismo nombre en la lista: cada uno se empareja una sola vez con un alimento de la aclaración. Prueba en Tarea 6.
2. Se elige otra foto sin analizarla: no se puede aclarar con los alimentos de la anterior. Prueba en Tarea 7.
3. Resultado en cola de una versión anterior, sin `food_name` ni `ref`: se abre y se guarda. Prueba en Tarea 7.
4. La aclaración falla y se reintenta: la lista sigue igual y la nota no se duplica. Prueba en Tarea 7.
5. Platillo con dos proteínas ("huevo con chorizo"): un alimento del catálogo se acepta si comparte al menos una. Prueba en Tarea 1.
6. Texto o voz con conflicto de proteína: el alimento sale como `sin_coincidencia` si no queda otro candidato. La regla está en `resolveFood`, común a todas las entradas. Prueba en Tarea 3.
7. Alimento cambiado por la persona: sus gramos no alteran las porciones aprendidas. Prueba en Tarea 5.

## Límites conocidos

- 0.7 es un supuesto basado en una sola foto. Se ajusta con las siguientes 20 comidas con foto. Aclarar suele reemplazar la confianza original, así que hay que anotarla a mano antes de aclarar.
- Una proteína que no está en la lista de sinónimos no genera pregunta ni conflicto.
- Un error con confianza de 0.7 o más no genera pregunta. La persona puede notarlo por el nombre del platillo o, si aparece, por `Calculado con`, y corregirlo con `¿Algo no es correcto?`.
- Un platillo con dos proteínas puede quedar con un alimento que solo tiene una: "Huevo con chorizo" como "Huevo cocido". `Calculado con` lo deja ver.
- A qué alimento se refiere una cantidad se deduce de las palabras de la aclaración. "2 tacos de pollo" también puede cambiar los gramos ajustados de "Pollo guisado". "La mitad de arroz y frijoles" solo cambia el arroz ajustado.
- Si la aclaración cambia el alimento, los gramos que la persona corrija después no enseñan porciones, aunque la estimación ya fuera para el alimento correcto.
- Cada aclaración gasta un uso de la cuota diaria, o dos si la primera respuesta de la IA es inválida.

## Diferencias con el código

Las reglas vigentes están en `docs/especificacion.md` §5.1. El código se apartó de las tareas en esto, incluidas las correcciones del 2026-12-16:

- **Tarea 1:** `carne` y `pescado` no cuentan si el nombre ya dice el animal. "Pechuga de pavo" es pavo. También se reconocen `bisteces` y `bisté`. Además de `sin`, cuentan como negación `no` y `ni`.
- **Tarea 3:** si el nombre del alimento ya menciona proteína, sus alias solo suman animales concretos, no `carne` ni `pescado`.
- **Tarea 4:** la pantalla envía `has_photo`, y una aclaración guarda la foto si todavía no estaba guardada.
- **Tarea 6:** si la IA repite los gramos enviados, no cuentan como estimación nueva. Con el mismo nombre, el alimento se conserva solo si tenía `food_id`. El aviso `sin_coincidencia` sigue al alimento y `gramos_fuera_de_rango`, a los gramos. Lo agregado a mano también marca `grams_touched` y no guarda `ai_grams`. Una cantidad solo cambia los gramos ajustados del alimento al que se refiere. El factor aprendido no se aplica dos veces. Menos y Más no impiden que una aclaración quite un alimento.
- **Tarea 7:** una respuesta se ignora si mientras tanto se abrió otra foto o lista. Guardar se deshabilita durante la espera. Solo el enlace exige que no haya `editId`; la pregunta sobre una foto nueva también se muestra al editar. Un alimento con `food_picked` deja de contar para la pregunta de Brazada.

---

### Task 1: Proteínas en un nombre

**Files:**
- Create: `src/shared/protein.ts`
- Test: `test/shared/protein.test.ts`

**Interfaces:**
- Consumes: `fold`, `singular` de `src/shared/food-query.ts`.
- Produces:
  - `type Protein = 'pollo'|'pavo'|'res'|'cerdo'|'pescado'|'atun'|'salmon'|'tilapia'|'mojarra'|'sardina'|'mariscos'|'huevo'|'carne'`
  - `proteinsOf(text: string): Set<Protein>`
  - `sharesProtein(a: string, b: string): boolean`
  - `proteinConflict(name: string, food: string): boolean`

- [ ] **Step 1: Escribir la prueba que falla**

```ts
const of = (t: string) => [...proteinsOf(t)].sort();

it('reconoce proteínas por palabra completa', () => {
  expect(of('Atún a la mexicana')).toEqual(['atun']);
  expect(of('Fresa con crema')).toEqual([]);
  expect(of('Bistec encebollado')).toEqual(['res']);
  expect(of('Jamón de pavo')).toEqual(['pavo']);
  expect(of('Enchiladas sin carne')).toEqual([]);
  expect(of('Huevos con chorizo')).toEqual(['cerdo', 'huevo']);
  expect(of('Camarones al ajo')).toEqual(['mariscos']);
});

it.each([
  ['Atún a la mexicana', 'Muslo de pollo guisado', true],
  ['Atún a la mexicana', 'Huevos a la mexicana', true],
  ['Guisado de salmón', 'Atún en agua drenado', true],
  ['Chilaquiles con pollo', 'Chilaquiles', false],
  ['Tinga', 'Tinga de pollo', false],
  ['Taco de res', 'Taco de carne', false],
  ['Taco de carne', 'Taco de res con queso', false],
  ['Taco de carne', 'Taco de pollo con queso', true],
  ['Taco de atún', 'Taco de pescado', false],
  ['Huevo con chorizo', 'Huevo cocido', false],
])('conflicto entre "%s" y "%s": %s', (a, b, esperado) => {
  expect(proteinConflict(a, b)).toBe(esperado);
  expect(proteinConflict(b, a)).toBe(esperado);
});

it('sharesProtein exige que ambos mencionen una compatible', () => {
  expect(sharesProtein('Taco de res', 'Taco de carne')).toBe(true);
  expect(sharesProtein('Chilaquiles con pollo', 'Chilaquiles')).toBe(false);
});
```

- [ ] **Step 2: Comprobar que falla**

Run: `npx vitest run test/shared/protein.test.ts`
Expected: FAIL, no existe `src/shared/protein.ts`.

- [ ] **Step 3: Implementar las tres funciones**

Un mapa de palabra (sin acentos, en singular) a proteína con los sinónimos de §1 del diseño, más `pechuga` → pollo, `puerco`/`tocino`/`carnitas` → cerdo y `marisco` → mariscos. Se omite la palabra que sigue a `sin`. Con `jamón de pavo`, `pavo` gana sobre `jamón`. Compatibles en ambos sentidos: `carne` con res y cerdo; `pescado` con atún, salmón, tilapia, mojarra y sardina.

- [ ] **Step 4: Comprobar que pasa**

Run: `npx vitest run test/shared/protein.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/protein.ts test/shared/protein.test.ts
git commit -m "feat: reconocer la proteína en el nombre de un platillo"
```

---

### Task 2: Atún a la mexicana en el catálogo

**Files:**
- Create: `data/mx-recipes-2.csv`, `migrations/0027_mx_recipes_2.sql` (generada)
- Modify: `scripts/mx-lib.ts`, `scripts/build-mx-recipes.ts`
- Test: `test/shared/mx-recipes.test.ts`, `test/worker/catalogo-mx.test.ts`

**Interfaces:**
- Produces: alimento `mx_atun_mexicana`; `buildMxSql(recipesCsv: string, seedCsv: string, opts?: { source?: string; aliasFixes?: Record<string, string> }): string`. Sin `opts`, la salida es la actual.

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
// test/shared/mx-recipes.test.ts
const recipes2Csv = readFileSync('data/mx-recipes-2.csv', 'utf8');

it('0027 sale de mx-recipes-2.csv y no repite las correcciones de alias', () => {
  const sql = buildMxSql(recipes2Csv, seedCsv, { source: 'data/mx-recipes-2.csv', aliasFixes: {} });
  expect(sql).toBe(readFileSync('migrations/0027_mx_recipes_2.sql', 'utf8'));
  expect(sql).not.toContain('UPDATE foods');
});

it('atún a la mexicana: unas 196 kcal y 24 g de proteína por plato', () => {
  const d = composeDish(parseRecipes(recipes2Csv)[0], foods);
  expect(d).toMatchObject({ id: 'mx_atun_mexicana', default_portion_g: '210', portion_label: '1 plato' });
  expect(Number(d.kcal) * 2.1).toBeCloseTo(196, -1);
  expect(Number(d.protein_g) * 2.1).toBeCloseTo(24, 0);
});
```

En `test/worker/catalogo-mx.test.ts`, agregar a `CASOS` `['atún a la mexicana', 'mx_atun_mexicana']` y `['atún guisado', 'mx_atun_mexicana']`, y a `GENERICOS` `['atún', ['usda_173709']]`.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx vitest run test/shared/mx-recipes.test.ts test/worker/catalogo-mx.test.ts`
Expected: FAIL, no existe `data/mx-recipes-2.csv`.

- [ ] **Step 3: Crear el CSV**

```csv
slug,name_es,aliases,yield_g,portion_label,ingredients
atun_mexicana,Atún a la mexicana,atún guisado|guisado de atún|atún con jitomate,210,1 plato,Atún en agua drenado:120; Jitomate:60; Cebolla:25; Chile serrano:5; Aceite vegetal (soya):8
```

- [ ] **Step 4: Agregar `opts` a `buildMxSql` y un argumento a `build-mx-recipes.ts`**

`source` cambia la ruta del encabezado y `aliasFixes` reemplaza a `ALIAS_FIXES`. Sin argumento, el script genera lo de `0023`; con la ruta del CSV, usa esa ruta y `aliasFixes: {}`.

Run: `npx tsx scripts/build-mx-recipes.ts data/mx-recipes-2.csv > migrations/0027_mx_recipes_2.sql`

- [ ] **Step 5: Comprobar que pasan**

Run: `npx vitest run test/shared/mx-recipes.test.ts test/worker/catalogo-mx.test.ts && git diff --exit-code migrations/0023_mx_recipes.sql`
Expected: PASS, y `0023` sin cambios. Si "atún" deja de dar `usda_173709`, quitar el alias "atún con jitomate" antes que cambiar la búsqueda.

- [ ] **Step 6: Commit**

```bash
git add data/mx-recipes-2.csv migrations/0027_mx_recipes_2.sql scripts/mx-lib.ts scripts/build-mx-recipes.ts test/shared/mx-recipes.test.ts test/worker/catalogo-mx.test.ts
git commit -m "feat: atún a la mexicana en el catálogo"
```

---

### Task 3: No aceptar un alimento con otra proteína

**Files:**
- Modify: `src/worker/meals/parse.ts` (`resolveFood`, `finalize`, `ParsedItem`)
- Test: `test/worker/parse-meal.test.ts`

**Interfaces:**
- Consumes: `proteinConflict`, `sharesProtein` (Tarea 1).
- Produces: `ParsedItem.food_name?: string`, el `name_es` del alimento resuelto; ausente en `sin_coincidencia`.

- [ ] **Step 1: Escribir las pruebas que fallan**

Para la búsqueda por parecido, usar un `env` con `AI` y `FOODS_INDEX` falsos, como `makeFakeAi` y `makeFakeIndex` de `test/worker/semantic-foods.test.ts`; moverlos a `test/worker/helpers.ts`.

```ts
it('el parecido con otra proteína se descarta y se toma el siguiente que la comparte', async () => {
  // índice: usda_172389 (pollo guisado) 0.90, mx_calabacitas 0.85, usda_173709 (atún en agua) 0.70
  const r = await parse('Cazuela de atún zzq');
  expect(r.items[0]).toMatchObject({ food_id: 'usda_173709', food_name: 'Atún en agua drenado' });
});

it('si todos los parecidos son de otra proteína, la persona elige', async () => {
  // índice: solo usda_172389
  const r = await parse('Cazuela de atún zzq');
  expect(r.items[0]).toMatchObject({ food_id: null, flag: 'sin_coincidencia' });
  expect(r.items[0].food_name).toBeUndefined();
});

it('un match_id con otra proteína se ignora', async () => {
  // name_es 'Atún a la mexicana', match_id 'usda_172389'
  expect(r.items[0].food_id).toBe('mx_atun_mexicana');
});

it('un match_id sin proteína en su nombre se respeta', async () => {
  // name_es 'Chilaquiles con pollo', match_id 'usda_2708505'
  expect(r.items[0].food_id).toBe('usda_2708505');
});
```

- [ ] **Step 2: Comprobar que fallan**

Run: `npx vitest run test/worker/parse-meal.test.ts`
Expected: FAIL en las pruebas de descarte y en `food_name`.

- [ ] **Step 3: Implementar en `resolveFood`**

Comparar contra `name_es` + `aliases`. Leer los alias con una consulta `SELECT id, aliases FROM foods WHERE id IN (...)` solo para el `match_id` y los 5 candidatos; no tocar `FOOD_COLS`. Entre los candidatos sin conflicto, primero los que cumplen `sharesProtein` y después el resto, en orden de parecido.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx vitest run test/worker/parse-meal.test.ts test/worker/semantic-foods.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/worker/meals/parse.ts test/worker/parse-meal.test.ts test/worker/helpers.ts test/worker/semantic-foods.test.ts
git commit -m "fix: no usar un alimento parecido con otra proteína"
```

---

### Task 4: Preguntar por la proteína y aclarar con referencia

**Files:**
- Modify: `src/worker/meals/parse.ts` (`parseMealInput`, `modelOutput`, `modelJsonSchema`, `SYSTEM`, `ParsedItem`, `parseMeal`)
- Test: `test/worker/parse-meal.test.ts`, `test/worker/parse-refine.test.ts`

**Interfaces:**
- Consumes: `proteinsOf`, `sharesProtein` (Tarea 1).
- Produces:
  - `export const PROTEIN_ASK_BELOW = 0.7`
  - `refine.previous_items[].ref?: number` (entero de 0 a 29)
  - `ParsedItem.ref?: number | null`, también en `hidden_additions`

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
const P = '¿Es correcto «Pollo guisado»? Si no, escribe qué es.';

it.each([
  ['duda de la proteína', [{ name_es: 'Pollo guisado', confidence: 0.62 }], {}, P],
  ['sin duda', [{ name_es: 'Pollo guisado', confidence: 0.75 }], {}, null],
  ['sin proteína', [{ name_es: 'Cebolla', confidence: 0.4 }], {}, null],
  ['la nota ya lo dice', [{ name_es: 'Pollo guisado', confidence: 0.62 }], { text: 'es pollo' }, null],
  ['elige el de menor confianza', [{ name_es: 'Huevo cocido', confidence: 0.65 }, { name_es: 'Pollo guisado', confidence: 0.5 }], {}, P],
])('pregunta en fotos: %s', async (_n, items, extra, esperado) => { /* parseMeal con image: IMG */
  expect(r.question).toBe(esperado);
});
```

Agregar además:
- La pregunta de la IA (`¿Maíz o harina?`) se conserva; `question: ''` cuenta como vacía.
- Con texto y sin foto no se agrega pregunta.
- Con `refine`, aunque `previous_items` sea `[]`, no se agrega pregunta.
- Con `refine`, el mensaje al modelo lleva `ref` en cada previo; `ref: 0` de la IA sale en `items[0].ref` y `ref: 'x'` sale como `null` sin tirar el análisis.
- Con `refine` e `image`, `PHOTOS` no recibe otra foto y la respuesta no trae `photo_key`.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx vitest run test/worker/parse-meal.test.ts test/worker/parse-refine.test.ts`
Expected: FAIL en las pruebas nuevas.

- [ ] **Step 3: Agregar `ref` al contrato**

Zod: `z.number().int().nullish().catch(null)` en `items` y `hidden_additions`. JSON Schema: `ref: { type: ['integer', 'null'] }`, incluido en `required`. En `SYSTEM`: agregar `"ref":number|null` a las dos formas y estas reglas:

```
- "ref" es el "ref" del alimento de "correccion.previos" del que viene este; usa null si es nuevo o si no hay "correccion".
- Los guisados "a la mexicana" (atún, bistec, huevo, pollo) también son un platillo conocido: un solo alimento, sin aceite aparte.
```

- [ ] **Step 4: Implementar la pregunta y no volver a subir la foto**

La regla de §1 del diseño se evalúa sobre `res.data.items` con `visible: true`, después de validar la respuesta. No se pregunta si `sharesProtein(nota, nombre)` es verdadero. Con `refine` y alimentos previos, la foto no se guarda otra vez y la respuesta no trae `photo_key`.

- [ ] **Step 5: Comprobar que pasan**

Run: `npx vitest run test/worker/parse-meal.test.ts test/worker/parse-refine.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/worker/meals/parse.ts test/worker/parse-meal.test.ts test/worker/parse-refine.test.ts
git commit -m "feat: preguntar por la proteína cuando la foto deja duda"
```

---

### Task 5: Guardar lo que la IA propuso primero

**Files:**
- Create: `migrations/0028_ai_original.sql`
- Modify: `src/shared/entities.ts`, `src/worker/sync/apply.ts`, `src/worker/meals/calibration.ts`
- Test: `test/worker/sync.test.ts`, `test/worker/calibration.test.ts`, `test/worker/repeat.test.ts`

**Interfaces:**
- Produces: `meal_items.ai_name TEXT` y `meal_items.ai_food_id TEXT`, sin `CHECK` ni clave foránea; `export const AI_NAME_MAX = 200` en `src/shared/entities.ts`; en `mealItemSchema`, `ai_name: opt(z.string().max(AI_NAME_MAX))` y `ai_food_id: opt(id)`.

- [ ] **Step 1: Escribir las pruebas que fallan**

- Sync: guardar un `meal_item` con `ai_name: 'Pollo guisado'`, `ai_food_id: 'usda_172389'` y `food_id: 'mx_atun_mexicana'`; una edición posterior con ambos en `null` los conserva.
- Calibración, con `MIN_SAMPLES` filas de gramos corregidos en cada caso:

| `ai_name` | `ai_food_id` | `food_id` | ¿Cuenta? |
|---|---|---|---|
| `null` | `null` | F | Sí (fila anterior) |
| `'X'` | F | F | Sí |
| `'X'` | otro | F | No |
| `'X'` | `null` | F | No |

- Calibración: las filas excluidas no ocupan lugar en la ventana. Con `WINDOW * 2` filas excluidas más recientes y `MIN_SAMPLES` válidas más viejas, el factor se calcula.
- Repetir: la copia tiene `ai_name` y `ai_food_id` en `null`.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx vitest run test/worker/sync.test.ts test/worker/calibration.test.ts test/worker/repeat.test.ts`
Expected: FAIL, no existe la columna `ai_name`.

- [ ] **Step 3: Implementar**

Agregar ambas columnas a `KEEP_IF_NULL.meal_item`. En el `SELECT` interno de `recalcPortionCalibration`: `AND (mi.ai_name IS NULL OR mi.ai_food_id = mi.food_id)`. `/repeat` y `/templates` no cambian: ya enumeran sus columnas.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx vitest run test/worker/sync.test.ts test/worker/calibration.test.ts test/worker/calibration-source.test.ts test/worker/repeat.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add migrations/0028_ai_original.sql src/shared/entities.ts src/worker/sync/apply.ts src/worker/meals/calibration.ts test/worker/sync.test.ts test/worker/calibration.test.ts test/worker/repeat.test.ts
git commit -m "fix: cambiar de alimento ya no altera las porciones aprendidas"
```

---

### Task 6: Editor y fusión de la aclaración

**Files:**
- Create: `src/web/refine-merge.ts`
- Modify: `src/web/components/ItemEditor.tsx`
- Test: `test/web/refine-merge.test.ts`, `test/web/item-editor.test.tsx`

**Interfaces:**
- Consumes: `fold` de `src/shared/food-query.ts`.
- Produces:
  - `EditItem` agrega `food_name?: string | null`, `food_picked?: boolean`, `grams_touched?: boolean`, `ai_name?: string | null`, `ai_food_id?: string | null`
  - `ItemEditor` acepta `disabled?: boolean`
  - `type RefinedItem = { item: EditItem; ref?: number | null }`
  - `mentionsAmount(text: string): boolean`
  - `mergeRefined(prev: EditItem[], sentKeys: string[], next: RefinedItem[], correction: string): EditItem[]`; `ref` es la posición en `sentKeys`

- [ ] **Step 1: Escribir las pruebas que fallan**

`mergeRefined`, partiendo de `pollo` (`key: 'a'`, 220 g, `ai_name: 'Pollo guisado'`, `ai_food_id: 'usda_172389'`):

| Caso | Aclaración | Resultado esperado |
|---|---|---|
| Vuelve `Atún a la mexicana`, 210 g, `ref: 0` | `es atún` | alimento nuevo, 210 g, `key: 'a'`, conserva `ai_name` y `ai_food_id` del pollo |
| Igual, con `grams_touched` y 180 g | `es atún` | alimento nuevo, 180 g |
| Igual, con `grams_touched` y 180 g; vuelve 150 g | `es atún, eran 150 g` | alimento nuevo, 150 g |
| Mismo nombre, 150 g | `eran 150 g` | mismo alimento, 150 g |
| `food_picked`, y la IA lo renombra | `sin aceite` | el alimento elegido se conserva |
| `recipe_id`, y la IA no lo devuelve | `sin aceite` | se conserva |
| Aceite sin tocar que la IA no devuelve | `sin aceite` | se quita |
| Aceite con `grams_touched` que la IA no devuelve | `es atún` | se conserva |
| `ref: null` y un nombre nuevo | `y 2 tortillas` | se agrega al final |
| Dos `Tortilla` previas y dos devueltas sin `ref` | `es atún` | dos, cada una con su `key` |
| `ref` repetido | `es atún` | el primero usa el previo; el segundo se intenta emparejar por nombre con otro previo y, si no, cuenta como nuevo |
| `ref` fuera de rango | `es atún` | se intenta emparejar por nombre y, si no, cuenta como nuevo; no falla |

`mentionsAmount`: verdadero para `eran 150 g`, `2 tortillas`, `la mitad`, `medio plato`, `el doble` y `dos tacos`; falso para `es atún` y `sin aceite`.

`ItemEditor`:
- Muestra `Calculado con: Muslo de pollo guisado` para `Pollo guisado`; no lo muestra si solo cambian acentos o mayúsculas, ni si falta `food_name`.
- Elegir otro alimento marca `food_picked`, borra `food_name` y conserva `ai_name` y `ai_food_id`.
- Escribir gramos, tocar una porción y tocar Menos o Más marcan `grams_touched`; deshacer Menos o Más lo quita.
- `fromFood` y `fromRecipe` marcan `food_picked`.
- Con `disabled`, campos y botones quedan deshabilitados.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx vitest run test/web/refine-merge.test.ts test/web/item-editor.test.tsx`
Expected: FAIL, no existe `src/web/refine-merge.ts`.

- [ ] **Step 3: Implementar**

Emparejar primero por `ref` y después por `fold(name_es)`, cada previo una vez. "Conservar el alimento" incluye `name_es`, `food_id`, `recipe_id`, `per100`, `flag`, `food_name` y porciones. "Usar los gramos nuevos" incluye `grams`, `base_grams`, `ai_grams`, `ai_confidence`, `cal_factor`, `grams_source` y `base_source`. El orden es el de la lista previa, con los nuevos al final. Para `disabled`, envolver el editor en un `<fieldset disabled>` sin borde.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx vitest run test/web/refine-merge.test.ts test/web/item-editor.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/web/refine-merge.ts src/web/components/ItemEditor.tsx test/web/refine-merge.test.ts test/web/item-editor.test.tsx
git commit -m "feat: mostrar el alimento usado y conservar los cambios al aclarar"
```

Si `fieldset` necesita estilo, incluir `src/web/styles.css` en el commit.

---

### Task 7: Aclarar desde Nueva comida

**Files:**
- Modify: `src/web/screens/NuevaComida.tsx`
- Test: `test/web/nueva-comida.test.tsx`

**Interfaces:**
- Consumes: `mergeRefined`, `RefinedItem` y los campos nuevos de `EditItem` (Tarea 6); `ref`, `food_name` y `question` (Tareas 3 y 4); `AI_NAME_MAX` (Tarea 5).
- Produces: `meal_item` guardado con `ai_name` y `ai_food_id`.

- [ ] **Step 1: Escribir las pruebas que fallan**

1. Tras analizar una foto sin pregunta aparece `¿Algo no es correcto?`; al tocarlo se abre el campo. Con comida por texto o al editar una guardada no aparece.
2. Con `question` de Brazada, `Está bien` la cierra; con `¿Maíz o harina?` el botón dice `Omitir`. Guardar funciona sin responder.
3. Enviar `es atún` manda `refine: { previous_items: [{ ref: 0, name_es, grams }], correction: 'es atún' }` y la lista muestra el atún.
4. Con un alimento elegido a mano antes de aclarar, ese alimento sigue en la lista.
5. Aclaración con error de red, con 429 y con `{ error: 'no_entendido', items: [] }`: lista, pregunta, nota de la foto y respuesta escrita siguen igual. Al reintentar, `text` contiene `es atún` una sola vez.
6. Elegir otra foto sin analizarla, o quitar la foto: desaparecen el enlace y la pregunta de la foto anterior.
7. Mientras se espera la aclaración, el editor está deshabilitado.
8. Tras aclarar, la comida se guarda con el `photo_key` del primer análisis y con `ai_name` y `ai_food_id` originales.
9. Un `ai_name` de 300 caracteres se guarda recortado a 200.
10. Un resultado en cola sin `food_name` ni `ref` se abre y se guarda.
11. Sin alimentos previos, aclarar manda `refine` con `previous_items: []`.
12. Con pregunta y porciones calibradas se ven los dos avisos.
13. Cambiar o quitar el alimento que nombra la pregunta de Brazada la cierra.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx vitest run test/web/nueva-comida.test.tsx`
Expected: FAIL en las pruebas nuevas.

- [ ] **Step 3: Implementar**

- Separar de `runParse` la petición de la aplicación del resultado: "Interpretar" y "Analizar foto" reemplazan la lista; `answerQuestion` usa `mergeRefined` y solo cambia el estado si la respuesta trae alimentos.
- `analyzedPhoto` guarda el `dataUrl` analizado, también al abrir un pendiente de la cola. El enlace y las preguntas de una foto exigen `analyzedPhoto === photoDataUrl` y que no haya `editId`.
- Reconocer la pregunta de Brazada por su texto exacto, construido con el nombre de un alimento de la lista.
- `maxLength={200}` en la aclaración y los textos de Global Constraints.
- `fromParsed` llena `food_name`, `ai_name: p.name_es.slice(0, AI_NAME_MAX)` y `ai_food_id: p.food_id`.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx vitest run test/web/nueva-comida.test.tsx test/web/dictado.test.tsx test/web/pending-ai-v6.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/web/screens/NuevaComida.tsx test/web/nueva-comida.test.tsx
git commit -m "feat: aclarar qué platillo es después de una foto"
```

---

### Task 8: Documentar y comprobar todo

**Files:**
- Modify: `docs/especificacion.md` (§5.1, §10)

- [ ] **Step 1: Actualizar la especificación**

En §5.1: la regla de 0.7, `ref`, `food_name`, el descarte por proteína y las columnas `ai_name` y `ai_food_id`. En §10: `0027`, con el comando que la genera. Dejar escrito que 0.7 es un supuesto basado en una sola foto.

- [ ] **Step 2: Comprobar todo el proyecto**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: pruebas en verde, sin errores de tipos nuevos respecto a `main` y build completo.

- [ ] **Step 3: Probar la pantalla en local**

Con `npm run dev` y datos de prueba: analizar una foto, aclarar `es atún`, cambiar un alimento a mano y aclarar otra vez. Revisar en ancho de teléfono (375 px) que la pregunta, "Calculado con" y los botones no se corten. Si la IA no está disponible en local, anotarlo y no darlo por probado.

- [ ] **Step 4: Commit**

```bash
git add docs/especificacion.md
git commit -m "docs: aclaración de platillos y regla de proteína"
```

## Después de las tareas (con aprobación del responsable del repositorio)

1. Aplicar `0027` y `0028` en producción.
2. Desplegar Worker y web.
3. Repetir el análisis de la foto del atún. La IA nunca dijo atún en 5 intentos, así que volver a ver pollo no es un fallo. Si lo propone con confianza menor que 0.7 y no hace su propia pregunta, debe aparecer la de Brazada. Al aclarar `es atún`, la lista debe mostrar el atún.
4. Corregir a mano la comida del 2026-12-15, que sigue registrada como pollo.
