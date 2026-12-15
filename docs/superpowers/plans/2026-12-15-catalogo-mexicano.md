# Catálogo mexicano — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que registrar comida casera mexicana ("2 tacos", "un plato de pozole", "un licuado") encuentre el platillo correcto y se mida en porciones caseras, no en gramos.

**Architecture:** dos fuentes nuevas de filas globales en `foods`: platillos que el USDA ya trae y platillos calculados con recetas estándar a partir de ingredientes USDA que ya están en el catálogo. Una tabla `food_portions` da varias medidas por alimento. La búsqueda FTS ignora cantidades y medidas y entiende plurales. La IA devuelve cuántas piezas o platos dijo la persona y el servidor calcula los gramos.

**Tech Stack:** Hono + D1 (FTS5, Vectorize) en el Worker, Preact + Dexie en la web, zod, vitest, scripts en `tsx`.

**Spec (acordada en conversación, 2026-12-14):**
- El catálogo debe hablar mexicano: "1 plato de pozole", "1 taco", "1 licuado", no "Pollo, pechuga, carne solamente asada".
- Platillos frecuentes y porciones caseras valen más que el escáner de código de barras.
- Corregir la cantidad debe costar un toque.
- Fuera de alcance: mostrar kcal como rango, escáner, platillos regionales poco frecuentes.

## Global Constraints

- **No usar SMAE.** Tiene derechos de autor (`docs/especificacion.md` §10). Tampoco la tabla INCMNSZ/CONABIO ni la BAM: no se pudo verificar su licencia. Solo USDA FoodData Central.
- No editar migraciones aplicadas (`0001`–`0022`) ni añadir filas a `data/seed-foods.csv`: ese archivo genera `0002`.
- `foods.source` tiene un CHECK (`smae|usda|off|user|ai`) y la tabla tiene triggers FTS: no se reconstruye. Los platillos calculados usan `source='usda'`, `source_ref='receta:<slug>'`, `id='mx_<slug>'`.
- Valores por 100 g. En platillos calculados `sodium_mg` es siempre NULL: la receta no conoce la sal añadida y un número sería falso. En `meal_items` se guarda como 0, así que un día con un alimento (o receta) sin sodio conocido lleva `sodium_incomplete`: su suma es un mínimo, no cuenta para el hallazgo de sodio bajo, el de sodio alto dice «al menos» y Hoy muestra «al menos X mg». Otro micronutriente es NULL si falta en cualquier ingrediente.
- Los `UPDATE` a `foods` ponen `updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`: así el cron vuelve a calcular su embedding (`backfillFoodEmbeddings`, `src/worker/foods/semantic.ts`). Las filas nuevas se indexan solas.
- Ningún id de alimento existente cambia ni se borra: hay comidas guardadas que los usan.
- Despliegue: migraciones D1 primero, después `npm run deploy`.
- Los gramos de recetas y porciones de este plan son estimaciones de cocina casera, no datos medidos. La persona responsable del producto los revisa antes de la Tarea 1.

## Review Focus

1. "2 tacos", "un plato de pozole", "tamales": cantidad, medida y plural no impiden encontrar el alimento. Test en Tarea 4.
2. Búsqueda hecha solo de palabras ignoradas ("taza", "2"): usa el texto original, no devuelve error ni todo el catálogo. Test en Tarea 4.
3. Cambiar un alimento por otro en una comida: los botones de porción son los del alimento nuevo. Hoy quedan los del anterior (`ItemEditor.tsx`, `onPick`). Test en Tarea 5.
4. La IA dice "3 piezas" de algo que se mide en tazas: se usan los gramos de la IA, no 3 tazas. Test en Tarea 6.
5. Alimento guardado en el teléfono antes de esta versión, sin `portions`: se edita igual que hoy. Test en Tarea 3.

---

### Task 1: Platillos calculados con recetas estándar

**Files:**
- Create: `data/mx-recipes.csv`, `scripts/mx-lib.ts`, `scripts/build-mx-recipes.ts`, `migrations/0023_mx_recipes.sql` (generada)
- Modify: `scripts/seed-lib.ts` (exportar `insertFoodSql(row, updatedAt)` extrayéndola de `buildSeedSql`; la salida de `0002` no cambia)
- Test: `test/shared/mx-recipes.test.ts`, `test/worker/foods.test.ts`

**Interfaces:**
- Produces: `composeDish(recipe: MxRecipe, foods: Map<string, Record<string,string>>): Record<string,string>` con `MxRecipe = { slug: string; name_es: string; aliases: string; yield_g: number; portion_label: string; ingredients: { food: string; grams: number }[] }`. `foods` se indexa por `name_es` de `data/seed-foods.csv`. La porción por defecto es `yield_g`.

`data/mx-recipes.csv` (columnas `slug,name_es,aliases,yield_g,portion_label,ingredients`; ingredientes `Nombre:gramos` separados por `;`):

| slug | nombre | aliases | rinde g | porción | ingredientes |
|---|---|---|---|---|---|
| torta_jamon | Torta de jamón | torta\|torta de jamon con queso | 230 | 1 torta | Pan blanco tipo bolillo:90; Jamón de pierna rebanado:45; Queso fresco:25; Aguacate:25; Jitomate:25; Mayonesa:10; Lechuga romana:10 |
| mollete | Mollete | molletes | 120 | 1 pieza | Pan blanco tipo bolillo:45; Frijoles refritos:45; Queso chihuahua:30 |
| tostada_tinga | Tostada de tinga de pollo | tostada de pollo | 115 | 1 tostada | Tostada de maíz:13; Pechuga de pollo asada:35; Jitomate:20; Cebolla:10; Frijoles refritos:15; Crema ácida:10; Queso fresco:7; Aceite vegetal (soya):3; Lechuga romana:2 |
| tostada_frijol | Tostada de frijol con queso | tostada | 75 | 1 tostada | Tostada de maíz:13; Frijoles refritos:35; Queso fresco:12; Lechuga romana:10; Crema ácida:5 |
| sope_pollo | Sope con pollo | sope preparado\|sopes | 130 | 1 sope | Sope o gordita sola:55; Frijoles refritos:20; Pechuga de pollo asada:30; Crema ácida:8; Queso fresco:8; Lechuga romana:9 |
| sincronizada | Sincronizada | quesadilla de jamón\|gringa de jamón | 130 | 1 pieza | Tortilla de harina:70; Jamón de pierna rebanado:30; Queso asadero:30 |
| huevo_mexicana | Huevos a la mexicana | huevo a la mexicana\|huevo con jitomate | 165 | 1 plato | Huevo entero crudo:100; Jitomate:45; Cebolla:15; Chile serrano:5; Aceite vegetal (soya):7 |
| huevo_jamon | Huevo con jamón | huevos con jamón | 130 | 1 plato | Huevo entero crudo:100; Jamón de pierna rebanado:35; Aceite vegetal (soya):5 |
| huevo_chorizo | Huevo con chorizo | huevos con chorizo | 135 | 1 plato | Huevo entero crudo:100; Chorizo de cerdo crudo:45 |
| tinga | Tinga de pollo | pollo en tinga | 200 | 1 plato | Pechuga de pollo asada:110; Jitomate:70; Cebolla:40; Aceite vegetal (soya):8 |
| bistec_mexicana | Bistec a la mexicana | carne a la mexicana\|res a la mexicana | 220 | 1 plato | Bistec de res asado (sirloin):120; Jitomate:80; Cebolla:30; Chile serrano:5; Aceite vegetal (soya):8 |
| mole_pollo | Pollo con mole | mole con pollo\|pollo en mole | 220 | 1 plato | Muslo de pollo guisado:120; Mole:100 |
| picadillo_papa | Picadillo con papa | picadillo\|carne molida guisada | 200 | 1 plato | Carne molida de res 85/15 cocida:90; Papa cocida:60; Zanahoria cruda:25; Jitomate:45; Cebolla:15; Aceite vegetal (soya):4 |
| calabacitas | Calabacitas con elote y queso | calabacitas a la mexicana\|calabacitas guisadas | 190 | 1 plato | Calabacita cocida:110; Elote cocido:35; Jitomate:30; Cebolla:10; Queso fresco:20; Aceite vegetal (soya):5 |
| nopales_huevo | Nopales con huevo | huevo con nopales | 180 | 1 plato | Nopales cocidos:90; Huevo entero crudo:80; Cebolla:15; Jitomate:15; Aceite vegetal (soya):5 |
| ensalada_nopales | Ensalada de nopales | nopalitos | 150 | 1 plato | Nopales cocidos:100; Jitomate:30; Cebolla:12; Queso fresco:15 |
| frijoles_charros | Frijoles charros | puercos con chorizo | 240 | 1 plato | Frijoles pintos cocidos:140; Tocino frito:10; Chorizo de cerdo crudo:15; Jitomate:25; Cebolla:10; Agua natural:50 |
| esquites | Esquites | esquite\|elote en vaso | 180 | 1 vaso | Elote cocido:150; Mayonesa:15; Queso añejo:12; Jugo de limón:5 |
| elote_preparado | Elote preparado | elote con mayonesa y queso | 150 | 1 pieza | Elote cocido:120; Mayonesa:14; Queso añejo:14 |
| licuado_platano | Licuado de plátano | licuado\|licuado de platano con leche | 350 | 1 vaso | Leche semidescremada 2%:245; Plátano:100; Azúcar:8 |
| licuado_fresa | Licuado de fresa | licuado de fresas con leche | 350 | 1 vaso | Leche semidescremada 2%:245; Fresas:100; Azúcar:8 |
| arroz_leche | Arroz con leche | arroz dulce | 200 | 1 vaso | Arroz blanco cocido:80; Leche entera:130; Azúcar:20 |
| sopa_tortilla | Sopa de tortilla | sopa azteca | 330 | 1 plato | Caldo de pollo:240; Totopos:25; Jitomate:40; Aguacate:20; Queso fresco:15; Crema ácida:10 |
| entomatadas | Entomatadas de queso | entomatadas | 240 | 1 plato | Tortilla de maíz:90; Salsa roja casera:90; Queso fresco:45; Crema ácida:15; Aceite vegetal (soya):8 |
| enfrijoladas | Enfrijoladas | enfrijolada | 250 | 1 plato | Tortilla de maíz:90; Frijoles refritos:120; Queso fresco:30; Crema ácida:15; Aceite vegetal (soya):8 |
| enmoladas | Enmoladas de pollo | enmoladas\|enchiladas de mole | 270 | 1 plato | Tortilla de maíz:90; Mole:100; Pechuga de pollo asada:60; Queso fresco:15; Crema ácida:12 |

- [ ] **Step 1: tests que fallan**
```ts
// mx-recipes.test.ts: kcal por porción, ya calculadas con data/seed-foods.csv
const KCAL = { torta_jamon: 551, mollete: 296, sope_pollo: 252, mole_pollo: 309, licuado_platano: 242, esquites: 292, enfrijoladas: 494 };
// para cada slug: |kcal100 * yield_g / 100 − KCAL[slug]| <= 3
// todo platillo: sodium_mg === '' ; kcal100 entre 30 y 350 ; |4P + 4C + 9G − kcal| / kcal <= 0.15
// ingrediente inexistente → throw con el nombre del ingrediente
// slugs únicos; rinde <= suma de ingredientes * 1.03
// buildSeedSql(seed-foods.csv) === contenido de migrations/0002_seed_foods.sql
// salida de build-mx-recipes === contenido de migrations/0023_mx_recipes.sql
```
  En `foods.test.ts`: `GET /api/foods?q=molletes` → primer resultado `mx_mollete`, `owner:'global'`, `portion_label:'1 pieza'`, `default_portion_g:120`.
- [ ] **Step 2:** `npx vitest run test/shared/mx-recipes.test.ts test/worker/foods.test.ts` → FAIL.
- [ ] **Step 3:** implementar. La migración empieza con `UPDATE foods SET aliases = ... ` para quitar alias que ahora roban resultados: `usda_2708568` pierde `enmoladas entomatadas`. También añade el nombre genérico, conservando los alias previos: `usda_173735` gana `frijoles` y `usda_173424` gana `huevos huevos cocidos`; `usda_167820` repite `puerco` para ganar a los frijoles charros. Después, los 26 INSERT. Comando: `npx tsx scripts/build-mx-recipes.ts > migrations/0023_mx_recipes.sql`.
- [ ] **Step 4:** tests → PASS; `npm test` termina con código 0.
- [ ] **Step 5:** commit `feat: 26 platillos mexicanos calculados con recetas estándar`.

### Task 2: Platillos que el USDA ya trae

**Files:**
- Create: `data/mx-usda-map.csv`, `scripts/build-mx-usda.ts`, `migrations/0024_mx_usda.sql` (generada)
- Test: `test/shared/mx-usda.test.ts`, `test/worker/foods.test.ts`

**Interfaces:**
- Consumes: `insertFoodSql` (Tarea 1).
- Produces: filas `usda_<fdcId>` y, por cada una, la medida casera del USDA como porción por defecto.

**Requisito:** descargar `https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_json_2024-10-31.zip` (3.7 MB, USDA) a `data/usda/fndds-json/`, carpeta ignorada por git. Pedir permiso a la persona antes de descargar.

| fdcId | Descripción USDA (verificada) | name_es | aliases | portion_label |
|---|---|---|---|---|
| 2707129 | Soup, pozole | Pozole | pozole rojo\|pozole verde\|pozole blanco\|posole | 1 plato |
| 2705512 | Licuado or Batido | Licuado de fruta con leche | batido\|licuado de frutas | 1 vaso |
| 2708530 | Taco, meat, no cheese | Taco de carne | taco de bistec\|taco de asada\|taco de suadero\|taco al pastor\|taco de guisado\|taco\|tacos\|tacos de carne | 1 taco |
| 2708529 | Taco, fish | Taco de pescado | taco estilo baja\|taco de camarón | 1 taco |
| 2708532 | Taco, with beans, no cheese | Taco de frijol | taco de frijoles | 1 taco |
| 2708521 | Taco, corn tortilla, with beans, cheese | Taco de frijol con queso | | 1 taco |
| 2708583 | Gordita, cheese only | Gordita de queso | | 1 pieza |
| 2708586 | Gordita, meat, with beans | Gordita de carne con frijol | gordita de chicharrón | 1 pieza |
| 2710044 | Chiles rellenos, filled with meat and cheese | Chile relleno de carne y queso | chile relleno de picadillo | 1 pieza |
| 2707343 | Egg burrito | Burrito de huevo | | 1 pieza |
| 2708597 | Quesadilla, egg | Quesadilla de huevo | | 1 pieza |

Gramos de la porción: columnas `usda_portion` y `factor` de `data/mx-usda-map.csv`; el script busca en `foodPortions` el `portionDescription` exacto y multiplica `gramWeight` por `factor`. Si no existe, falla con el `fdcId`; no se inventa un peso. El archivo descargado es `data/usda/fndds-json/surveyDownload.json` (`SurveyFoods[]`, nutrientes por `nutrient.number`: 208 kcal, 203 proteína, 205 carbohidratos, 204 grasa, 291 fibra, 307 sodio, 306 potasio, 304 magnesio, 301 calcio, 303 hierro).

| fdcId | usda_portion | factor | gramos esperados |
|---|---|---|---|
| 2707129 | 1 cup | 1.5 | 367.5 |
| 2705512 | 1 cup | 1.5 | 324 |
| 2708530, 2708529, 2708532 | 1 small/regular | 1 | 100 |
| 2708521 | 1 small/regular | 1 | 105 |
| 2708583 | 1 item, any size | 1 | 125 |
| 2708586 | 1 item, any size | 1 | 175 |
| 2710044 | 1 chili | 1 | 143 |
| 2707343 | 1 item, any size | 1 | 180 |
| 2708597 | 1 full circle | 1 | 140 |

- [ ] **Step 1: tests que fallan:** la selección de porción con un JSON de ejemplo de tres alimentos (medida exacta, taza × 1.5, sin medida → throw con el fdcId); los gramos de la tabla anterior contra la migración generada; la migración generada se compara con la comprometida solo si el JSON existe (está ignorado por git); `q=pozole` → primero `usda_2707129`; `q=taco de bistec` → primero `usda_2708530`; `usda_2708515` sigue existiendo y aparece con `q=taco res queso`.
- [ ] **Step 2:** `npx vitest run test/shared/mx-usda.test.ts test/worker/foods.test.ts` → FAIL.
- [ ] **Step 3:** implementar. La migración actualiza aliases para que el taco sin queso gane: `usda_2708515` → `taco de res con queso taco de asada con queso`; `usda_2708517` → `taco de cerdo con queso gringa taco de carnitas con queso`; `usda_2708519` → `taco de pollo con queso tacos de tinga con queso`.
- [ ] **Step 4:** tests → PASS; `npm test` termina con código 0.
- [ ] **Step 5:** commit `feat: pozole, tacos sin queso y otros platillos del USDA`.

### Task 3: Varias porciones caseras por alimento

**Files:**
- Create: `migrations/0025_food_portions.sql`
- Modify: `src/worker/foods/queries.ts` (`FoodHit`, `FOOD_COLS`), `src/worker/foods/semantic.ts:~103` (consulta sin usuario: usar `FOOD_COLS` con la misma forma), `src/web/components/FoodSearch.tsx` (`FoodLite`), `src/web/components/ItemEditor.tsx`, `src/shared/foods-api.ts`
- Test: `test/worker/foods.test.ts`, `test/web/item-editor.test.tsx`

**Interfaces:**
- Produces: `type FoodPortion = { label: string; grams: number }` en `src/shared/foods-api.ts`; `parsePortions(raw: unknown): FoodPortion[]` (tolera ausente, null y JSON inválido → `[]`); `FoodHit.portions: string | null` (JSON de `json_group_array`, ordenado por `sort`); `EditItem.portions?: FoodPortion[]`.

Tabla: `food_portions(food_id TEXT NOT NULL REFERENCES foods(id), label TEXT NOT NULL, grams REAL NOT NULL CHECK (grams > 0), sort INTEGER NOT NULL, PRIMARY KEY (food_id, label))`. Son medidas **adicionales** a `default_portion_g`.

| Alimentos | Medidas adicionales |
|---|---|
| usda_168878, usda_2709085 (arroz) | 1 cucharada 12 g (½ taza ya sale de la porción por defecto, 1 taza) |
| usda_173735, usda_175200 (frijoles de olla) | 1 cucharada 15 g; 1 plato 250 g |
| usda_2707396 (refritos) | 1 cucharada 17 g |
| usda_2707135, usda_2707128, usda_2709161 (caldos y fideo) | 1 plato 350 g |
| usda_2707129 (pozole) | 1 plato grande 500 g |
| usda_171706 (aguacate) | 1 rebanada 20 g; 1/2 pieza 100 g |
| usda_2705614 (crema) | 1 cucharadita 5 g; 1 cucharada 15 g |
| usda_171411, usda_171413, usda_172336 (aceites) | 1 cucharadita 5 g; 1 cucharada 14 g |
| usda_2710569, usda_2710602 (aguas frescas) | 1 vaso 250 g; 1 litro 1000 g |
| usda_2708505 (chilaquiles) | 1 plato 250 g |

- [ ] **Step 1: tests que fallan:** `GET /api/foods?q=pozole` trae `portions` con `1 plato grande`, 500; alimento sin medidas → `portions` nulo o `[]`; el buscador semántico con usuario y sin usuario devuelve la misma forma. Editor: con `portions` aparece el botón "1 cucharada" y al tocarlo fija sus gramos; sin `portions` los botones son los de hoy (los tests actuales siguen pasando sin cambios).
- [ ] **Step 2:** `npx vitest run test/worker/foods.test.ts test/web/item-editor.test.tsx` → FAIL.
- [ ] **Step 3:** implementar. `portions` es una subconsulta sobre `f.id` dentro de `FOOD_COLS`; todos los que importan esa constante (`routes.ts`, `barcode.ts`, `review.ts`, `semantic.ts`) ya usan el alias `f`. `sync/apply.ts` tiene otra constante local con el mismo nombre: no se toca. El INSERT omite la medida cuya etiqueta ya sea la porción por defecto del alimento. `fromFood` llena `portions` con `parsePortions(f.portions)`. Los botones nuevos van después de ½, 1, 2 y 3, con `aria-label` que nombra el alimento (`1 cucharada de Arroz blanco cocido`).
- [ ] **Step 4:** tests → PASS; `npx tsc --noEmit` limpio.
- [ ] **Step 5:** commit `feat: medidas caseras adicionales por alimento`.

### Task 4: Búsqueda que entiende cantidades, medidas y plurales

**Files:**
- Modify: `src/worker/foods/routes.ts` (`ftsQuery`, `searchFoods`), `src/web/components/FoodSearch.tsx` (`searchLocal`)
- Create: `src/shared/food-query.ts`
- Test: `test/shared/food-query.test.ts`, `test/worker/foods.test.ts`, `test/worker/catalogo-mx.test.ts`

**Interfaces:**
- Produces: `foodTokens(q: string): string[][]`: un grupo por palabra útil, con la palabra y su singular. `ftsQuery(q)` une cada grupo con `OR` y los grupos con `AND`, siempre como prefijo. Sigue devolviendo `null` si no hay letras ni números.

Palabras ignoradas: `un una unos unas uno dos tres cuatro cinco seis siete ocho nueve diez medio media de del la el los las al a con y plato platos taza tazas vaso vasos pieza piezas orden ordenes porcion porciones cucharada cucharadas cucharadita cucharaditas rebanada rebanadas g gr gramos kg kilo ml l litro litros` (no `lata`: distingue alimentos), y un número si es la primera palabra. Si no queda ninguna, se usan todas.
Singular: `([lrndj])es$` → `$1`; si no, `s$` → vacío; solo en palabras de 4 letras o más.

- [ ] **Step 1: tests que fallan**
```ts
foodTokens('2 tacos de bistec')      // [['tacos','taco'],['bistec']]
foodTokens('un plato de pozole')     // [['pozole']]
foodTokens('tamales')                // [['tamales','tamal']]
foodTokens('taza')                   // [['taza']]
ftsQuery('2 tacos de bistec')        // '("tacos"* OR "taco"*) AND ("bistec"*)'
ftsQuery('" OR *')                   // '("or"*)'
```
  `catalogo-mx.test.ts` es la prueba de aceptación: cada consulta debe traer el id esperado como primer resultado de `searchFoods` (la IA usa solo el primero):
  `2 tacos de bistec`→usda_2708530 · `un plato de pozole`→usda_2707129 · `licuado de plátano`→mx_licuado_platano · `torta`→mx_torta_jamon · `torta de jamón`→mx_torta_jamon · `molletes`→mx_mollete · `tostadas de tinga`→mx_tostada_tinga · `sopes`→mx_sope_pollo · `huevos con jamón`→mx_huevo_jamon · `huevo a la mexicana`→mx_huevo_mexicana · `picadillo`→mx_picadillo_papa · `pollo con mole`→mx_mole_pollo · `enfrijoladas`→mx_enfrijoladas · `enmoladas`→mx_enmoladas · `sopa azteca`→mx_sopa_tortilla · `esquites`→mx_esquites · `frijoles charros`→mx_frijoles_charros · `arroz con leche`→mx_arroz_leche · `3 tamales`→usda_2708570 · `chilaquiles`→usda_2708505 · `quesadillas`→usda_2708591 · `tortillas`→usda_2707823 · `frijoles de olla`→usda_173735 · `arroz rojo`→usda_2709085 · `una concha`→usda_2707675.
  Nombres genéricos, también como primer resultado: `huevo`→usda_173424 o usda_171287 · `huevos`→usda_173424 · `pollo`→usda_171477 o usda_172388 · `papa`→usda_170438 · `avena`→usda_173904 · `carne`→usda_174034 · `cerdo` y `puerco`→usda_167820 · `crema`→usda_2705614 · `queso`→usda_172223 · `frijoles`→usda_173735 · `taco` y `tacos`→usda_2708530 · `quesadilla`→usda_2708591.
  Además `searchFoods('Aceite', 1)` devuelve un aceite: la IA lo usa para la grasa oculta.
- [ ] **Step 2:** `npx vitest run test/shared/food-query.test.ts test/worker/catalogo-mx.test.ts` → FAIL.
- [ ] **Step 3:** implementar. En `searchFoods`, ordenar con `bm25(foods_fts)` sin pesos: dar más peso al nombre hacía que "papa" trajera Papaya y "avena", Leche de avena; los alimentos propios siguen primero. `searchLocal` exige que cada grupo aparezca en el nombre. Si una consulta de aceptación falla, se corrigen los alias en la migración aún no aplicada, no la prueba.
- [ ] **Step 4:** tests → PASS, incluidos los de `close-day` (usa `ftsQuery`); `npm test` termina con código 0.
- [ ] **Step 5:** commit `feat: la búsqueda ignora cantidades y medidas y entiende plurales`.

### Task 5: Porciones en foto, texto y al cambiar de alimento

**Files:**
- Modify: `src/worker/meals/parse.ts` (`FoodRow`, `COLS`, `ParsedItem`, `finalize`), `src/web/screens/NuevaComida.tsx:36` (`fromParsed`), `src/web/components/ItemEditor.tsx` (`onPick`)
- Test: `test/worker/parse-meal.test.ts`, `test/web/item-editor.test.tsx`

**Interfaces:**
- Consumes: `FoodPortion`, `parsePortions` (Tarea 3).
- Produces: `ParsedItem` gana `portion_g: number | null`, `portion_label: string | null`, `portions: FoodPortion[]`.

- [ ] **Step 1: tests que fallan:** `parseMeal` con un taco devuelve `portion_label:'1 taco'` y su peso; sin coincidencia devuelve nulos y `[]`. En el editor, cambiar "Tortilla de maíz" por "Pozole" reemplaza los botones de tortilla por "1 plato" y **no** cambia los gramos ya escritos.
- [ ] **Step 2:** `npx vitest run test/worker/parse-meal.test.ts test/web/item-editor.test.tsx` → FAIL.
- [ ] **Step 3:** implementar. `onPick` copia `portion_g`, `portion_label`, `portion_source` y `portions` del alimento elegido. Si una respuesta de IA guardada en cola no trae los campos nuevos, `fromParsed` usa null y `[]`.
- [ ] **Step 4:** tests → PASS.
- [ ] **Step 5:** commit `fix: las porciones siguen al alimento en foto, texto y cambios`.

### Task 6: "3 tacos" son 3 tacos

**Files:**
- Modify: `src/worker/meals/parse.ts` (`modelOutput`, `modelJsonSchema`, `SYSTEM`, resolución de gramos)
- Create: `src/shared/portion-count.ts`
- Test: `test/shared/portion-count.test.ts`, `test/worker/parse-meal.test.ts`

**Interfaces:**
- Consumes: `FoodPortion` (Tarea 3), campos de porción (Tarea 5).
- Produces: `gramsFromCount(count: number | null | undefined, unit: string | null | undefined, food: { portion_g: number | null; portion_label: string | null; portions: FoodPortion[] }): number | null`. El modelo devuelve además `count: number|null` y `unit: string|null`; en zod son `.nullish()`.

Regla: una etiqueta es `cantidad unidad …`, con cantidad entera o fracción (`1 taco`, `3 piezas`, `1/4 pieza`, `1/2 taza`); los gramos de una unidad son los de la medida entre esa cantidad. Las comparaciones usan el singular en ambos lados y, entre medidas con la misma unidad, gana la primera (la porción por defecto va primero). Una etiqueta sin ese formato no tiene unidad y no sirve para contar. Si `unit` en singular coincide con la unidad de alguna medida, gramos = `count` × los gramos de una unidad. Si `unit` es `pieza`, sirve la porción por defecto salvo que su unidad sea `taza|plato|vaso|cucharada|cucharadita|litro`. En otro caso, o con `count` fuera de 0.25–20, devuelve null y se usan los gramos de la IA.

- [ ] **Step 1: tests que fallan**
```ts
const taco = { portion_g: 100, portion_label: '1 taco', portions: [] };
gramsFromCount(3, 'tacos', taco)   // 300
gramsFromCount(3, 'pieza', taco)   // 300
gramsFromCount(3, 'pieza', { portion_g: 158, portion_label: '1 taza', portions: [] }) // null
gramsFromCount(2, 'platos', { portion_g: 240, portion_label: '1 taza', portions: [{ label: '1 plato', grams: 350 }] }) // 700
gramsFromCount(1, 'pieza', { portion_g: 50, portion_label: '1/4 pieza', portions: [] })   // 200
gramsFromCount(2, 'piezas', { portion_g: 280, portion_label: '3 piezas', portions: [] })   // 186.67 (toBeCloseTo)
gramsFromCount(1, 'pieza', { portion_g: 120, portion_label: '1/2 taza', portions: [] })    // null
gramsFromCount(null, 'taco', taco) // null
gramsFromCount(50, 'taco', taco)   // null
```
  En `parse-meal.test.ts`: la IA responde `grams:180, count:3, unit:'taco'` → `ai_grams` y `grams` iguales a 3 × la porción; con una calibración guardada, los gramos contados no cambian (`cal_factor` nulo, sin `calibrated`): el factor corrige estimaciones de la IA, no cuentas; con `count` y `unit` nulos se respetan los gramos de la IA; una respuesta sin `count` ni `unit` funciona como hoy.
- [ ] **Step 2:** `npx vitest run test/shared/portion-count.test.ts test/worker/parse-meal.test.ts` → FAIL.
- [ ] **Step 3:** implementar. Añadir a `SYSTEM`, literal:
  - `- Si es un platillo conocido (pozole, torta, chilaquiles, enchiladas, taco, licuado…), devuelve UN solo alimento con el nombre del platillo; no lo separes en ingredientes ni agregues aceite en "hidden_additions" por él.`
  - `- "count" y "unit" son la cantidad que la persona dijo o que se puede contar en la foto (3 y "taco", 1 y "plato"). Si no se puede contar, usa null en ambos. "grams" va siempre.`
  - `- Si la persona dio el peso o el tamaño (200 g, grande, chico), "count" y "unit" son null y "grams" respeta lo que dijo.`
- [ ] **Step 4:** tests → PASS; `npm test` termina con código 0.
- [ ] **Step 5:** commit `feat: las cantidades contadas usan el peso de la porción`.

### Task 7: Comprobación en producción

**Files:** Modify: `docs/especificacion.md` §10 (fuentes, recetas estándar y por qué el sodio va vacío), `src/web/components/FoodSearch.tsx` (crédito bajo los resultados: `Catálogo base: USDA FoodData Central y recetas estándar de Brazada`). Test: `test/web/food-search.test.tsx`.

- [ ] **Step 0:** test del crédito visible con resultados, implementarlo y hacer commit `feat: crédito a USDA FoodData Central`.

- [ ] **Step 1:** con permiso de la persona, aplicar `0023`–`0025` con `npx wrangler d1 migrations apply brazada --remote` y después `npm run deploy`.
- [ ] **Step 2:** `SELECT count(*) FROM foods WHERE id LIKE 'mx_%'` → 26. Tras 15–30 min, ningún `mx_%` sin fila en `food_embeddings`.
- [ ] **Step 3:** con sesión iniciada, registrar por texto: "3 tacos de bistec", "un plato de pozole", "torta de jamón y un licuado de plátano", "huevos a la mexicana con 2 tortillas". Esperado: un solo alimento por platillo, sin "No está en el catálogo", con botones de porción.
- [ ] **Step 4:** commit `docs: fuentes del catálogo mexicano`.

## Dependencias

Tarea 1 → 2 → 4 · Tarea 2 → 3 → 5 → 6 · todas → 7.
