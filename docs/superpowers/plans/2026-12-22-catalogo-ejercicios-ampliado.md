# Catálogo de ejercicios ampliado: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 147 ejercicios nuevos (40 de movilidad), pasos en español y nivel en todo el catálogo global, sin perder el uso sin conexión.

**Architecture:** Las filas nuevas entran a D1 con la migración 0054, generada desde un CSV. Pasos y metadatos (nivel, movilidad, contraindicaciones) viven en `src/shared`, indexados por id: worker y web los comparten y el service worker ya los precachea. El esquema de D1 y `CatalogExercise` no cambian.

**Tech Stack:** TypeScript, Preact, Hono, Cloudflare D1, Dexie, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-catalogo-ejercicios-ampliado-design.md`

## Global Constraints

- Ningún id actual cambia. Los nuevos son `fx_<fedb_id>`.
- `migrations/0006_exercise_images.sql` y `data/exercise-map.csv` no se tocan: esa migración ya está aplicada.
- Lugares válidos para los nuevos: `casa|ligas|mancuernas|kettlebell|pelota|barra|maquinas|poleas`. Nunca `gimnasio`.
- Solo ejercicios con dos fotos. Sin strongman ni levantamiento olímpico.
- Pasos: 2 a 4 por ejercicio, en español, tono de `src/shared/exercise-howto.ts`, revisados contra las fotos. Los existentes no se reescriben.
- Principiante = menos de 8 entrenos `kind === 'gym'` en 28 días. Quien vuelve tras una pausa cuenta como principiante.
- Los ejercicios de experto se pueden ver, buscar y registrar siempre; solo se excluyen de las sugerencias a principiantes.

## Review Focus

1. Dolor de hombro, rodilla o espalda: ningún ejercicio nuevo contraindicado se sugiere (tarea 2).
2. Estirar pecho ayer: hoy no se bloquea el empuje ni suben las series efectivas (tarea 3).
3. Teléfono con el catálogo viejo guardado: recibe los nuevos en la siguiente visita con red (tarea 5).
4. Ejercicio propio, sin nivel ni pasos: se ve en «Todos» y su ficha no se rompe (tarea 5).
5. Principiante con equipo limitado: cada plantilla conserva al menos 3 ejercicios (tarea 2).

## Selección

- **movilidad** (40): `90_90_Hamstring`, `Ankle_Circles`, `Ankle_On_The_Knee`, `Arm_Circles`, `Calf_Stretch_Hands_Against_Wall`, `Calf_Stretch_Elbows_Against_Wall`, `Cat_Stretch`, `Childs_Pose`, `Chin_To_Chest_Stretch`, `Dancers_Stretch`, `Dynamic_Back_Stretch`, `Dynamic_Chest_Stretch`, `Front_Leg_Raises`, `Groiners`, `Hug_Knees_To_Chest`, `Knee_Across_The_Body`, `Kneeling_Forearm_Stretch`, `Kneeling_Hip_Flexor`, `Leg-Up_Hamstring_Stretch`, `Middle_Back_Stretch`, `On_Your_Side_Quad_Stretch`, `One_Arm_Against_Wall`, `One_Knee_To_Chest`, `Pelvic_Tilt_Into_Bridge`, `Runners_Stretch`, `Seated_Calf_Stretch`, `Seated_Floor_Hamstring_Stretch`, `Shoulder_Circles`, `Shoulder_Stretch`, `Side-Lying_Floor_Stretch`, `Side_Neck_Stretch`, `Side_Lying_Groin_Stretch`, `Standing_Hip_Circles`, `Standing_Hip_Flexors`, `Standing_Lateral_Stretch`, `Standing_Soleus_And_Achilles_Stretch`, `Triceps_Stretch`, `Upper_Back_Stretch`, `Worlds_Greatest_Stretch`, `Wrist_Circles`
- **casa** (17): `3_4_Sit-Up`, `Alternate_Heel_Touchers`, `Bent-Knee_Hip_Raise`, `Body_Tricep_Press`, `Butt-Ups`, `Cocoons`, `Cross-Body_Crunch`, `Crunch_-_Hands_Overhead`, `Flat_Bench_Leg_Pull-In`, `Flat_Bench_Lying_Leg_Raise`, `Incline_Push-Up_Close-Grip`, `Incline_Push-Up_Wide`, `Leg_Pull-In`, `Pushups_Close_and_Wide_Hand_Positions`, `Seated_Leg_Tucks`, `Split_Squats`, `Tuck_Crunch`
- **barra** (12): `V-Bar_Pullup`, `Band_Assisted_Pull-Up`, `Barbell_Incline_Bench_Press_-_Medium_Grip`, `Barbell_Lunge`, `Barbell_Shrug`, `Close-Grip_Barbell_Bench_Press`, `Front_Barbell_Squat`, `Barbell_Shoulder_Press`, `Reverse_Grip_Bent-Over_Rows`, `Stiff-Legged_Barbell_Deadlift`, `Trap_Bar_Deadlift`, `Reverse_Barbell_Curl`
- **mancuernas** (29): `Alternate_Hammer_Curl`, `Alternate_Incline_Dumbbell_Curl`, `Alternating_Deltoid_Raise`, `Bent-Arm_Dumbbell_Pullover`, `Bent_Over_Two-Dumbbell_Row_With_Palms_In`, `Close-Grip_Dumbbell_Press`, `Cross_Body_Hammer_Curl`, `Decline_Dumbbell_Bench_Press`, `Dumbbell_Alternate_Bicep_Curl`, `Dumbbell_Bench_Press_with_Neutral_Grip`, `Dumbbell_One-Arm_Shoulder_Press`, `Dumbbell_One-Arm_Triceps_Extension`, `Dumbbell_Seated_One-Leg_Calf_Raise`, `Dumbbell_Squat_To_A_Bench`, `Hammer_Grip_Incline_DB_Bench_Press`, `Incline_Dumbbell_Curl`, `Incline_Dumbbell_Flyes`, `Incline_Hammer_Curls`, `Lying_Rear_Delt_Raise`, `One-Arm_Side_Laterals`, `One_Arm_Dumbbell_Bench_Press`, `One_Arm_Dumbbell_Preacher_Curl`, `Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench`, `Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench`, `Seated_Dumbbell_Curl`, `Seated_Dumbbell_Press`, `Seated_Side_Lateral_Raise`, `Standing_Palms-In_Dumbbell_Press`, `Zottman_Curl`
- **poleas** (25): `Cable_Chest_Press`, `Cable_Crunch`, `Cable_Hammer_Curls_-_Rope_Attachment`, `Cable_Hip_Adduction`, `Cable_One_Arm_Tricep_Extension`, `Cable_Preacher_Curl`, `Cable_Rear_Delt_Fly`, `Cable_Rope_Overhead_Triceps_Extension`, `Cable_Russian_Twists`, `Cable_Seated_Lateral_Raise`, `Cable_Shoulder_Press`, `Close-Grip_Front_Lat_Pulldown`, `External_Rotation_with_Cable`, `Front_Cable_Raise`, `Kneeling_High_Pulley_Row`, `Low_Cable_Crossover`, `One-Legged_Cable_Kickback`, `One_Arm_Lat_Pulldown`, `Pull_Through`, `Reverse_Grip_Triceps_Pushdown`, `Seated_One-arm_Cable_Pulley_Rows`, `Standing_Biceps_Cable_Curl`, `Standing_Cable_Wood_Chop`, `Triceps_Pushdown_-_Rope_Attachment`, `Underhand_Cable_Pulldowns`
- **maquinas** (24): `Ab_Crunch_Machine`, `Butterfly`, `Calf_Press_On_The_Leg_Press_Machine`, `Dip_Machine`, `Hack_Squat`, `Leverage_Chest_Press`, `Leverage_High_Row`, `Leverage_Incline_Chest_Press`, `Leverage_Iso_Row`, `Leverage_Shoulder_Press`, `Lying_T-Bar_Row`, `Machine_Bench_Press`, `Machine_Bicep_Curl`, `Machine_Preacher_Curls`, `Machine_Triceps_Extension`, `Reverse_Machine_Flyes`, `Seated_Calf_Raise`, `Seated_Leg_Curl`, `Single-Leg_Leg_Extension`, `Smith_Machine_Bench_Press`, `Smith_Machine_Incline_Bench_Press`, `Standing_Leg_Curl`, `Thigh_Abductor`, `Thigh_Adductor`

---

### Task 1: Datos, migración y fotos

**Files:**
- Create: `data/exercise-map-2.csv`, `data/exercise-level.csv`, `migrations/0054_exercises_2.sql` (generado), `src/shared/exercise-meta.ts` (generado), `public/ex/<fedb_id>/{0,1}.jpg`
- Modify: `scripts/exercise-lib.ts`, `scripts/build-exercises.ts`, `test/web/voz-manifest.test.ts`
- Test: `test/shared/exercise-seed.test.ts`

**Interfaces:**
- Produces: `buildExerciseSql2(mapCsv: string, fedb: FedbExercise[]): string`; `buildExerciseMeta(mapCsv: string, levelCsv: string, fedb: FedbExercise[]): string`
- Produces, en `exercise-meta.ts`: `type Level = 'principiante'|'intermedio'|'experto'`; `levelOf(id: string): Level | null`; `isMobility(id: string): boolean`; `AVOID_SHOULDER`, `AVOID_KNEE`, `AVOID_BACK`, `AVOID_JUMP: ReadonlySet<string>`. No importa `workout-templates` (evita un ciclo).

CSV 2: `fedb_id,name_es,place,tipo,nivel,evita`. `tipo` = `movilidad` o vacío; `nivel` vacío = el de la fuente; `evita` = `hombro|rodilla|espalda|salto` combinables, o `-` si se revisó y no hay restricción. Para movilidad, `place` = `casa`. CSV de niveles: `id,nivel` para los 161 globales actuales, prellenado con la fuente; a mano los 7 que no están en el CSV original (`ex_bird_dog`, `ex_burpees`, `ex_ligas_streamline`, `ex_colgarse`, `ex_dominada_escapular`, `ex_remo_invertido`, `ex_dominada_negativa`).

- [ ] **Step 1: Pruebas que fallan.** `buildExerciseSql2` solo emite INSERT y lanza error con fedb_id inexistente, lugar `gimnasio`, nivel inválido, `evita` vacío o nombre repetido. Contra los archivos reales: 147 INSERT, ningún id repetido respecto de 0004, 0006 y 0050, nombres únicos en todo el catálogo, todo id global con `levelOf(id) !== null`, cada foto de 0054 existe en `public/ex`.
- [ ] **Step 2:** `npx vitest run test/shared/exercise-seed.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Descargar `exercises.json` a `data/fedb/` (ignorado por git; URL en `scripts/build-exercises.ts:4`). Escribir ambos CSV. Implementar las dos funciones. `build-exercises.ts` deja de escribir 0006, escribe 0054 y `exercise-meta.ts`, y descarga fotos de los dos mapas.
- [ ] **Step 4:** `npx tsx scripts/build-exercises.ts --images`. Esperado: 294 fotos nuevas; `git diff --stat migrations/0006_exercise_images.sql` vacío.
- [ ] **Step 5:** En `voz-manifest.test.ts`, `SIN_CLIP` pasa a ser los 4 actuales más los `name_es` del CSV 2. Los nuevos usan la voz del teléfono.
- [ ] **Step 6:** Repetir la prueba y la de voz. Esperado: PASS. Commit.

### Task 2: Restricciones y nivel en el motor

**Files:**
- Modify: `src/shared/workout-templates.ts`, `src/shared/combined-session.ts`, `src/shared/progression.ts`
- Test: `test/shared/workout-templates.test.ts`, `test/shared/combined-session.test.ts`

**Interfaces:**
- Consumes: todo `exercise-meta.ts`
- Produces: `isBeginner(workouts28d: { kind: string }[]): boolean`; `strengthCatalog(catalog, r, c, beginner = false)`; `Args.beginner?: boolean`

- [ ] **Step 1: Pruebas que fallan.** `isBeginner` es true con 7 entrenos de pesas y false con 8; los de alberca no cuentan. `strengthCatalog` excluye movilidad siempre y experto solo con `beginner = true`. Con cada restricción de dolor, `isExerciseAllowed` es false para todos los ids de su `AVOID_*`. `isTimedExercise` es true para `fx_Childs_Pose`. Cada plantilla de pesas resuelta para principiante, sin dolor y con todo el equipo, conserva al menos 3 ejercicios.
- [ ] **Step 2:** Correr ambos archivos. Esperado: FAIL.
- [ ] **Step 3:** Sumar los `AVOID_*` a los cuatro Set de `workout-templates.ts:446-482` y corregir ahí `fx_Freehand_Jump_Squats` por `fx_Freehand_Jump_Squat`. Implementar las firmas y pasar `beginner` en `combined-session.ts:219`. `isTimedExercise` devuelve true si `isMobility(ex.id)`.
- [ ] **Step 4:** Repetir. Esperado: PASS. Commit.

### Task 3: Sugerencias en servidor y teléfono

**Files:**
- Modify: `src/worker/suggestions/suggest.ts`, `src/web/local-context.ts`, `src/web/picked-session.ts`, `src/web/screens/SugerenciaEntreno.tsx`
- Test: `test/worker/suggestions.test.ts`, `test/web/entreno.test.tsx`

**Interfaces:**
- Consumes: `isBeginner`, `strengthCatalog`, `isMobility`
- Produces: `beginner: boolean` en `SuggestionContext` (opcional) y en lo que devuelve `loadLocalContext`

- [ ] **Step 1: Pruebas que fallan.** Con `fx_Dynamic_Chest_Stretch` registrado ayer no aparece `gym_upper_push_yesterday` ni suben las series efectivas, en servidor y en teléfono. `allowed_exercises` no trae movilidad nunca, ni experto si hay menos de 8 entrenos de pesas.
- [ ] **Step 2:** Correr ambos archivos. Esperado: FAIL.
- [ ] **Step 3:** Agregar `gs.exercise_id` a la consulta de series de 7 días y saltar movilidad al sumar. Filtrar esos ids en `localYesterdayMuscles`. Calcular `beginner` con los entrenos de 28 días y pasarlo a cada llamada de `strengthCatalog` y a `Args`. No filtrar el catálogo que ve la persona.
- [ ] **Step 4:** Repetir. Esperado: PASS. Commit.

### Task 4: Pasos en español

**Files:**
- Modify: `src/shared/exercise-howto.ts`, `src/web/components/HowToSteps.tsx`, `src/web/screens/{ReproductorRutina,SugerenciaEntreno,SesionEntreno}.tsx`
- Test: `test/shared/exercise-howto.test.ts`, `test/web/entreno.test.tsx`

**Interfaces:**
- Produces: `HowToSteps({ id, name, collapsible?: boolean })`; plegable usa `<details>` con el texto «Cómo se hace»

- [ ] **Step 1: Pruebas que fallan.** Los 308 ids globales tienen entre 2 y 4 pasos, ninguno vacío. El reproductor muestra «Cómo se hace» plegado en el bloque principal y los pasos abiertos en el calentamiento.
- [ ] **Step 2:** Correr. Esperado: FAIL.
- [ ] **Step 3:** Redactar los pasos por grupos de unos 40, contrastados con las fotos. Agregar `collapsible` y usarlo fuera del calentamiento en las tres pantallas.
- [ ] **Step 4:** Repetir. Esperado: PASS. `npm run build` y anotar cuánto creció el JS comprimido; si pasa de 40 KB, cargar los pasos con `import()`.
- [ ] **Step 5:** Commit.

### Task 5: Nivel, Movilidad y uso sin conexión

**Files:**
- Modify: `src/shared/exercise-library.ts`, `src/web/screens/{Ejercicio,FichaEjercicio}.tsx`, `src/web/exercise-catalog.ts`, `src/web/sw.ts`
- Test: `test/shared/exercise-library.test.ts`, `test/web/ejercicio.test.tsx`

**Interfaces:**
- Produces: `filterExercises(list, { q, place, muscle, level?: Level | null })`

- [ ] **Step 1: Pruebas que fallan.** Movilidad lista `fx_Childs_Pose` y Pesas no. El selector «Nivel» (Todos, Principiante, Intermedio, Experto) filtra; un ejercicio propio solo sale en Todos y su ficha abre sin fila de nivel. Con `exercise_catalog_at` reciente guardado, el catálogo se vuelve a pedir.
- [ ] **Step 2:** Correr. Esperado: FAIL.
- [ ] **Step 3:** Implementar. Mostrar el nivel en la lista y en la ficha. `KEY` pasa a `exercise_catalog_at_2`; ajustar `combinar`, `metas` y `week-goals` en `test/web`. `EX_CACHE_MAX` de 120 a 240 y actualizar el tamaño del comentario.
- [ ] **Step 4:** Repetir. Esperado: PASS. Commit.

### Task 6: Comprobación final

- [ ] `npm test`, `npm run typecheck`, `npm run build`. Esperado: todo en verde.
- [ ] En local, con 0054 aplicada: abrir Movilidad, filtrar por nivel, abrir una ficha nueva, empezar una rutina y repetir la lista sin red.
- [ ] Desplegar solo si el usuario lo pide: aplicar 0054 y publicar el worker enseguida. Entre ambos pasos, el worker anterior podría sugerir estiramientos como pesas. No hace falta un APK nuevo: la app carga desde el servidor.
