# Inventario de equipo en casa Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que en casa solo se sugieran ejercicios y pesos que la persona tiene, y que la app recomiende qué comprar.

**Architecture:** El catálogo se filtra a la entrada de cada vía cuando la sesión es en casa, con un predicado compartido por
servidor y teléfono. Los pesos disponibles entran a la progresión como un parámetro opcional; sin él, todo queda como hoy.
El gimnasio nunca recibe el inventario.

**Tech Stack:** TypeScript, Preact, Worker con D1, Dexie, Zod, `bun test` y Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-inventario-equipo-casa-design.md`

## Global Constraints

- Solo en casa y solo mancuernas y kettlebells. Sin pesos capturados se conserva el salto actual de 2 kg y no se exige par.
- Sin migración ni APK. El detalle va en `equipment.casa_detalle`.
- Mínimo 6 repeticiones con la reserva pedida; salto normal hasta 25; salto grande hasta 30.
- Hasta 30 pesos por tipo, de 0.5 a 100 kg, sin repetidos. Ajustables: mínimo < máximo, salto > 0.
- Máximo 3 compras; ocultar dura 90 días en ese teléfono; sin precios, enlaces ni notificaciones.
- «kg cada una» o «lb cada una». Ayuda: «Si son distintas, anota la más ligera».
- Textos exactos: «Te falta: …», «Con lo que tengo», «Este peso ya te quedó chico», «Ya lo tengo», «No me interesa».
- El gimnasio y los ejercicios propios conservan su resultado actual.
- Un equipo que no se conoce no se da por hecho. Servidor y teléfono dan el mismo resultado.
- Commits directos en `main`, un commit por tarea, solo con los archivos de la tarea.
- `isExerciseAllowed` no recibe parámetros nuevos: un parámetro olvidado fallaría en silencio.

## Decisiones de este plan

- `ex_ligas_streamline` también pide anclaje: sus pasos dicen «Ancla la liga arriba».
- La descarga conserva el 10 % actual y baja al disponible igual o menor. Con ajustables, 20 pasa a 18, no a 19.
- El thruster y el remo renegado piden par, pero sus kilos movidos se cuentan como hoy.

## Review Focus

- Pesos en libras (20 lb = 9.07 kg): el inventario, la receta y el campo muestran 20 lb; no 19.99 ni otro múltiplo (tarea 9).
- Último peso hecho en gimnasio que no está en casa: baja al disponible y recalcula repeticiones (tarea 3).
- Guardar Perfil o Plan con una copia vieja: no borra ni revierte el inventario (tarea 2).
- Marcar pesos y luego desmarcar «mancuernas»: no se sugieren mancuernas (tarea 2).
- Abrir varias veces la misma rutina: pesos y repeticiones no siguen bajando (tarea 4).

## Archivos nuevos

| Archivo | Responsabilidad |
|---|---|
| `src/shared/home-gear.ts` | Tipos, necesidades, piezas y pesos disponibles. No importa progresión ni peso inicial |
| `src/shared/home-catalog.ts` | Qué se puede hacer en casa y relleno de huecos |
| `src/shared/muscle-group.ts` | `muscleOf` y `GROUP_OF`, movidos para evitar un ciclo |
| `src/shared/gear-advice.ts` | Recomendaciones de compra |
| `src/web/training-place.ts` | Casa o gimnasio y última respuesta |
| `src/web/screens/MiEquipo.tsx` | Pantalla del inventario y compras |

---

### Task 1: Necesidades y piezas

**Files:**
- Create: `src/shared/home-gear.ts`, `test/shared/home-gear.test.ts`
- Modify: `src/shared/exercise-howto.ts`, `src/shared/starting-weight.ts` (`piecesPerRep`)
- Test: `test/web/session-recap.test.ts`

**Interfaces — Produces:**

```ts
export type Weights = {
  fixed: { kg: number; count: 1 | 2 }[];
  adjustable: { min_kg: number; max_kg: number; step_kg: number; count: 1 | 2 } | null;
};
export type Extra = 'anclaje' | 'pelota_grande' | 'balon' | 'rueda' | 'cajon' | 'cuerda';
export type HomeGear = { bench: 'no' | 'plano' | 'inclinable'; extras: Extra[]; dumbbells: Weights; kettlebells: Weights };
export type Need = 'banco_plano' | 'banco_inclinable' | Extra | 'no_en_casa';
export type ResolvedGear = HomeGear & { places: Set<string> };
export const NEEDS: Record<string, Need>;
export const CHAIR_OK: ReadonlySet<string>;
export function heldPieces(id: string): 1 | 2;                       // desconocido o propio: 1
export function missingFor(ex: { id: string; place?: string | null }, g: ResolvedGear): string[]; // [] = se puede
export function availableWeights(g: ResolvedGear, place: string, pieces: 1 | 2): number[] | undefined;
export function sameKg(a: number, b: number): boolean;               // tolerancia 0.03
```

`availableWeights`: `undefined` si no hay pesos capturados de ese tipo; `[]` si los hay pero ninguno sirve. Orden ascendente, une
fijas y ajustables y quita repetidos con `sameKg`. Las ajustables en libras se generan en libras y se convierte cada valor.
`missingFor` devuelve textos para pantalla: «banco», «banco inclinable», «un par de mancuernas del mismo peso», «cuerda»…

- [ ] **Step 1: Escribir las pruebas**

```ts
const gear = (p: Partial<ResolvedGear> = {}): ResolvedGear => ({
  places: new Set(['casa', 'mancuernas']), bench: 'no', extras: [],
  dumbbells: { fixed: [], adjustable: null }, kettlebells: { fixed: [], adjustable: null }, ...p });
const w = (...fixed: [number, 1 | 2][]) => ({ fixed: fixed.map(([kg, count]) => ({ kg, count })), adjustable: null });

it('sin banco no hay press de banca y sí press en el piso', () => {
  expect(missingFor({ id: 'fx_Dumbbell_Bench_Press', place: 'mancuernas' }, gear())).toEqual(['banco']);
  expect(missingFor({ id: 'fx_Dumbbell_Floor_Press', place: 'mancuernas' }, gear())).toEqual([]);
});
it('el inclinable sirve como plano, no al revés', () => {
  expect(missingFor({ id: 'ex_aperturas', place: 'mancuernas' }, gear({ bench: 'inclinable' }))).toEqual([]);
  expect(missingFor({ id: 'ex_press_inclinado', place: 'mancuernas' }, gear({ bench: 'plano' }))).toEqual(['banco inclinable']);
});
it('una sola de 12 no sirve para dos manos', () => {
  const g = gear({ dumbbells: w([5, 2], [12, 1]) });
  expect(availableWeights(g, 'mancuernas', 2)).toEqual([5]);
  expect(availableWeights(g, 'mancuernas', 1)).toEqual([5, 12]);
});
it('distingue «sin capturar» de «ninguno sirve»', () => {
  expect(availableWeights(gear(), 'mancuernas', 2)).toBeUndefined();
  expect(availableWeights(gear({ dumbbells: w([12, 1]) }), 'mancuernas', 2)).toEqual([]);
});
it('une fijas y ajustables', () => {
  const d = { fixed: [{ kg: 5, count: 2 as const }], adjustable: { min_kg: 4, max_kg: 8, step_kg: 2, count: 2 as const } };
  expect(availableWeights(gear({ dumbbells: d }), 'mancuernas', 2)).toEqual([4, 5, 6, 8]);
});
it('los curls alternos sostienen dos', () => expect(heldPieces('fx_Alternate_Hammer_Curl')).toBe(2));
```

Además, recorrer el catálogo sembrado (como en `test/shared/exercise-seed.test.ts`), lugares `casa`, `mancuernas`, `ligas`, `kettlebell` y
`pelota`. Si `howTo(id)` coincide con `/banco|cajón|escalón|rueda|cuerda|ancla|pelota|balón/i`, el id debe estar en `NEEDS` o `CHAIR_OK`.
Excepciones, por opcionales: `fx_Speed_Band_Overhead_Triceps` y `fx_Standing_Dumbbell_Calf_Raise`. Todo id de `NEEDS` y
`CHAIR_OK` existe en el catálogo.

En `session-recap.test.ts`: `movedKg` de press cubano y de los dos `fx_Palms-*_Dumbbell_Wrist_Curl_Over_A_Bench`, 10 × 20 kg, da 400.

- [ ] **Step 2: Correr** `npx bun test --isolate test/shared/home-gear.test.ts test/web/session-recap.test.ts`. Esperado: FAIL.

- [ ] **Step 3: Implementar.** `NEEDS`:
  - `banco_plano`: `fx_Dumbbell_Bench_Press`, `fx_One_Arm_Dumbbell_Bench_Press`, `fx_Dumbbell_Bench_Press_with_Neutral_Grip`,
    `fx_Close-Grip_Dumbbell_Press`, `ex_aperturas`, `ex_press_frances`, `fx_Straight-Arm_Dumbbell_Pullover`, `fx_Bent-Arm_Dumbbell_Pullover`,
    `fx_Lying_Rear_Delt_Raise`, `fx_Flutter_Kicks`, `fx_Flat_Bench_Leg_Pull-In`, `fx_Flat_Bench_Lying_Leg_Raise`
  - `banco_inclinable`: `ex_press_inclinado`, `fx_Hammer_Grip_Incline_DB_Bench_Press`, `fx_Incline_Dumbbell_Flyes`, `fx_Incline_Dumbbell_Curl`,
    `fx_Incline_Hammer_Curls`, `fx_Alternate_Incline_Dumbbell_Curl`, `fx_Dumbbell_Incline_Row`, `fx_Reverse_Flyes`,
    `fx_Reverse_Flyes_With_External_Rotation`
  - `cajon`: `ex_salto_cajon`, `fx_Step-up_with_Knee_Raise`, `fx_Dumbbell_Step_Ups`, `fx_Dumbbell_Seated_One-Leg_Calf_Raise`
  - `rueda`: `ex_rueda`. `cuerda`: `fx_Rope_Jumping`
  - `anclaje`: `fx_Internal_Rotation_with_Band`, `fx_Back_Flyes_-_With_Bands`, `fx_Cross_Over_-_With_Bands`, `fx_Band_Hip_Adductions`, `ex_ligas_streamline`
  - `pelota_grande`: `fx_Exercise_Ball_Crunch`, `fx_Ball_Leg_Curl`, `fx_Exercise_Ball_Pull-In`, `fx_Physioball_Hip_Bridge`
  - `balon`: `fx_Medicine_Ball_Chest_Pass`, `fx_Overhead_Slam`, `fx_Medicine_Ball_Full_Twist`
  - `no_en_casa`: `fx_Decline_Dumbbell_Bench_Press`, `fx_One_Arm_Dumbbell_Preacher_Curl`, `fx_Natural_Glute_Ham_Raise`,
    `fx_Hyperextensions_With_No_Hyperextension_Bench`

  Dos piezas: todos los `cada` y `kb2` de `TABLE` en `starting-weight.ts`, más press cubano, los dos curls de muñeca,
  `fx_Alternating_Renegade_Row` y `fx_Kettlebell_Thruster`. Es una tabla propia en `home-gear.ts`; una prueba comprueba que contiene
  todos los ids de `LOAD` con `load === 'cada_una'`.
  `piecesPerRep` suma solo press cubano y los dos curls de muñeca. No agregarlos a `LOAD`: cambiaría rangos y estimaciones.
  Instrucciones: `ex_rot_externa` dice que la liga se sujeta con las dos manos; las de `CHAIR_OK` dicen «banco o silla firme».

- [ ] **Step 4: Correr** lo anterior y `test/shared/exercise-howto.test.ts`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): declara qué equipo y cuántas pesas pide cada ejercicio`

### Task 2: Guardar el inventario

**Files:**
- Modify: `src/shared/training-profile.ts`, `src/shared/training-profile-schema.ts`, `src/shared/home-gear.ts`, `src/worker/training/routes.ts`, `src/web/training-profile.ts`
- Test: `test/shared/training-profile.test.ts`, `test/worker/training-profile.test.ts`

**Interfaces — Produces:**

```ts
// TrainingProfile.equipment gana: casa_detalle?: HomeGear
export function resolveGear(tp: TrainingProfile | null): ResolvedGear;              // home-gear.ts
export const homeGearInput: z.ZodType<{ casa: string[]; casa_detalle: HomeGear }>;   // training-profile-schema.ts
// PUT /api/training-profile/home-gear  body { casa, casa_detalle } → TrainingProfile
export async function saveHomeGear(i: { casa: string[]; casa_detalle: HomeGear }): Promise<TrainingProfile>;
// removeEquipment(p, 'casa', item) acepta también 'banco_plano' | 'banco_inclinable' | Extra
```

- [ ] **Step 1: Pruebas compartidas** de `resolveGear`:
  - `null`: `places` solo `casa`, banco `no`, sin extras.
  - Perfil sin `casa_detalle`: banco `no`, sin extras, `availableWeights` indefinido. Con `pelota` marcada: `pelota_grande` y `balon`.
  - Con pesos capturados y `equipment.casa` sin `mancuernas`: `places` no las incluye y `dumbbells` queda vacío. Igual anclaje sin `ligas`.
  - Quitar `banco_inclinable` deja `plano`; quitar `banco_plano` deja `no`. Las mancuernas se conservan.
- [ ] **Step 2: Pruebas del servidor:**
  - `PUT /home-gear` guarda y `GET` devuelve el mismo detalle; semana y actividades no cambian.
  - Un `PUT /` sin `casa_detalle` conserva el guardado **y la respuesta lo incluye**.
  - 400 con: 31 pesos, 0.4 kg, 101 kg, peso repetido, ajustable con mínimo = máximo, salto 0.
- [ ] **Step 3: Correr** `npx bun test --isolate test/shared/training-profile.test.ts` y `npx vitest run test/worker/training-profile.test.ts`. Esperado: FAIL.
- [ ] **Step 4: Implementar.** El esquema del perfil acepta `casa_detalle` opcional; sin eso Zod lo descarta. `saveTrainingProfile` del
  teléfono quita `casa_detalle` antes de enviar, para que Perfil, Plan y Bienvenida no reviertan el inventario con una copia vieja.
- [ ] **Step 5: Correr** lo mismo. Esperado: PASS. Agregar una prueba web: `saveTrainingProfile` no envía `casa_detalle`.
- [ ] **Step 6: Commit** `feat(perfil): guarda el inventario de equipo en casa`

### Task 3: Progresión con los pesos que hay

**Files:**
- Modify: `src/shared/progression.ts`, `src/shared/gym-progression.ts`
- Test: `test/shared/progression.test.ts`, `test/shared/gym-progression.test.ts`

**Interfaces:**
- Consumes: `availableWeights`, `heldPieces`, `sameKg`, `ResolvedGear`.
- Produces: último parámetro `avail?: readonly number[]` en `weightGrid`, `deloadWeight`, `lighterWeight` e `isTooHeavy`;
  `avail?` en los argumentos de `nextGymPrescription` y `capped?: true` en `GymPrescription`; `gear?: ResolvedGear` en los argumentos de
  `applyGymProgression`; `capped?: true` en `SuggestedGymExercise`.

**Cálculo del salto de `a` a `b`**, con `r = range.rir`:

```ts
const normal = Math.ceil((b / a) * (30 + range.min) - 30 - r - 1e-6);
const big = Math.ceil((b / a) * (36 + r) - 30 - r - 1e-6);
// normal <= 25: salta al llegar a max(range.max, normal), meta range.min, como hoy.
// normal > 25 y big <= 30: salta al llegar a big; meta = floor((30 + reps + r) / (b / a)) - 30 - r, al menos 6.
// si no: capped, con «Este peso ya te quedó chico» al llegar al tope del rango; las repeticiones siguen hasta 30.
```

Sin `avail`, el código actual no cambia, incluido el recorte a 25.

- [ ] **Step 1: Escribir las pruebas** (rango `ganar`, reserva 2, series cumplidas):

```ts
const at = (weight_kg: number, reps: number, avail: number[]) => nextGymPrescription({
  goal: 'ganar', place: 'mancuernas', holdProgress: false, avail,
  last: Array.from({ length: 4 }, () => ({ reps, weight_kg, rir: 2 })) });
it('de 5 a 8 espera a 29', () => {
  expect(at(5, 28, [5, 8, 15])).toMatchObject({ weight_kg: 5, reps: 29 });
  expect(at(5, 29, [5, 8, 15])).toMatchObject({ weight_kg: 8, reps: 6 });
});
it('de 8 a 15 no salta', () => expect(at(8, 30, [5, 8, 15])).toMatchObject({ weight_kg: 8, reps: 30, capped: true }));
it('sin un peso mayor se queda', () => expect(at(8, 30, [5, 8])).toMatchObject({ weight_kg: 8, capped: true }));
it('sin inventario no cambia', () => expect(at(5, 12, undefined as never)).toEqual(nextGymPrescription({
  goal: 'ganar', place: 'mancuernas', holdProgress: false,
  last: Array.from({ length: 4 }, () => ({ reps: 12, weight_kg: 5, rir: 2 })) })));
it('un peso del gimnasio baja al disponible', () => expect(at(14, 8, [5, 8, 12]).weight_kg).toBe(12));
```

  Más: descarga con `[18, 19, 20]` desde 20 da 18; con un solo peso conserva el peso y baja series. `capReps` nunca hace salto grande.
  Simulación en `gym-progression.test.ts`: 60 sesiones cumpliendo la receta con 5, 8 y 15. Llega a 8, no vuelve a 5 en las tres
  sesiones siguientes, solo usa pesos del inventario y nunca toca 15.
- [ ] **Step 2: Correr** `npx bun test --isolate test/shared/progression.test.ts test/shared/gym-progression.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.**
  - El mínimo del rango baja a 6 cuando el peso es el más ligero o se llegó a él desde el anterior con salto grande. Se deduce de `avail`,
    sin guardar estado. Aplica en `isTooHeavy`, en la repetición de la receta y en `withoutDeload`.
  - Primero se lleva cada peso registrado al disponible con `sameKg`. Si no existe, al igual o menor, con repeticiones recalculadas.
  - `withoutDeload`, `dose`, `lighterWeight` por estancamiento y `pickVariant` usan los pesos del ejercicio que corresponde.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS, incluidas las pruebas anteriores sin editarlas.
- [ ] **Step 5: Commit** `feat(entreno): la progresión usa los pesos que hay en casa`

### Task 4: Peso inicial y qué se puede hacer

**Files:**
- Create: `src/shared/home-catalog.ts`, `test/shared/home-catalog.test.ts`
- Modify: `src/shared/starting-weight.ts`, `src/shared/workout-templates.ts` (tipo)
- Test: `test/shared/starting-weight.test.ts`

**Interfaces — Produces:**

```ts
// StartingContext gana: gear?: ResolvedGear. SuggestedGymExercise gana: exact_weight?: true (el peso sale del inventario)
export function estimated1rm(id: string, ctx: StartingContext): number | null;        // starting-weight.ts
export type HomeKit = { gear: ResolvedGear; starting: StartingContext; goal: Goal; minRir: number };
export function canDoAtHome(ex: CatalogExercise, kit: HomeKit): boolean;
export function homeCatalog(catalog: CatalogExercise[], kit: HomeKit, keepIds?: Iterable<string>): CatalogExercise[];
```

- [ ] **Step 1: Pruebas:**
  - Estimación de 9 kg con pares de 5, 8 y 12: 8 kg y `exact_weight`.
  - Si el más ligero pasa de la estimación y permite 7 repeticiones: ese peso y 7. Si permite 5: `canDoAtHome` es `false`.
  - Aplicar `withStartingWeights` dos veces da lo mismo que una.
  - Sin 1RM estimable, `canDoAtHome` solo revisa equipo y piezas. Ejercicio propio en `casa`: `true`.
  - `homeCatalog` sin banco no contiene ids de `banco_*`; con `keepIds` conserva los indicados.
  - En una rutina propia (`template_id` que empieza con `rutina:`) no cambian las repeticiones; si no caben 6, queda sin estimación.
- [ ] **Step 2: Correr** `npx bun test --isolate test/shared/home-catalog.test.ts test/shared/starting-weight.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Sin `gear`, `withStartingWeights` queda igual.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): el peso inicial sale del inventario`

### Task 5: Rutinas que no se quedan cortas

**Files:**
- Create: `src/shared/muscle-group.ts`
- Modify: `src/shared/home-catalog.ts`, `src/shared/workout-templates.ts` (`resolveGymTemplate`, `filterGymTemplates`, `buildDeterministicSuggestion`), `src/shared/exercise-library.ts`, `src/shared/combined-session.ts`, `src/web/screens/SugerenciaEntreno.tsx`
- Test: `test/shared/workout-templates.test.ts`, `test/shared/combined-session.test.ts`

**Interfaces — Produces:**

```ts
export function fillGym(a: {
  exercises: SuggestedGymExercise[]; wantedMuscles: string[]; catalog: CatalogExercise[];
  isAllowed: (e: CatalogExercise) => boolean; dose: Pick<SuggestedGymExercise, 'sets' | 'reps' | 'rir' | 'rest_s'>;
}): { exercises: SuggestedGymExercise[]; short_note?: string };
// SuggestedWorkout gana short_note?: string. CardioBlock.substitution gana 'sin_cuerda'
// filterGymTemplates y buildDeterministicSuggestion ganan fullCatalog?: CatalogExercise[], fuera de prefs
```

- [ ] **Step 1: Pruebas:**
  - Casa con mancuernas y sin banco, todas las plantillas de fuerza: al menos 3 ejercicios o `short_note`; ninguno pide banco.
  - Un hueco de pecho sin candidato se llena con otro de pecho permitido, sin repetir. Dos órdenes distintos del catálogo dan el mismo resultado.
  - Sin ningún ejercicio posible de pecho: `short_note` es «Sin banco quedan pocas opciones de pecho».
  - Cuerda pedida sin cuerda: cardio sin impacto y `substitution: 'sin_cuerda'`.
  - Gimnasio: mismas salidas que antes.
- [ ] **Step 2: Correr** `npx bun test --isolate test/shared/workout-templates.test.ts test/shared/combined-session.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Rellenar antes del descarte de plantillas con menos de 3. El músculo del hueco se busca en `fullCatalog`, porque
  el candidato pudo salir del filtrado. Ordenar por nivel y luego id. `fullCatalog` no va en `prefs`: el servidor guarda `prefs` en la base.
  Mover `muscleOf` y `GROUP_OF` a `muscle-group.ts` y reexportarlos desde `exercise-library.ts`.
- [ ] **Step 4: Correr** lo mismo y `test/shared/exercise-library.test.ts`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): completa la rutina cuando falta equipo`

### Task 6: Sugerencia del servidor

**Files:**
- Modify: `src/worker/suggestions/suggest.ts`
- Test: `test/worker/suggestions-profile.test.ts`, `test/worker/suggestions.test.ts`

**Interfaces:** Consumes: `resolveGear`, `homeCatalog`, `fillGym`, `gear` en progresión y peso inicial.

- [ ] **Step 1: Pruebas**, con perfil de casa, pares de 5 y 8 kg y sin banco:
  - Automática: ningún ejercicio de banco; todo peso de mancuerna es 5 u 8.
  - IA simulada que responde `fx_Dumbbell_Bench_Press`: no aparece en la salida y la rutina se completa.
  - Los candidatos enviados a la IA no incluyen ids de banco.
  - Cambiar el inventario rehace la rutina sin aceptar y no la aceptada; esta conserva sus ejercicios.
  - Perfil de gimnasio con ese mismo `casa_detalle`: sale igual que sin él.
- [ ] **Step 2: Correr** `npx vitest run test/worker/suggestions-profile.test.ts test/worker/suggestions.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Con `targetKind === 'casa'`, armar el catálogo de casa una vez y usarlo en plantillas, candidatos de IA,
  validación, progresión, calentamiento y cardio. Pasar el equipo de forma explícita: `activity: 'casa'` se asigna después de los pesos.
  Al releer una guardada, `keepIds` son los ejercicios que ya trae.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): la sugerencia respeta el equipo de casa`

### Task 7: Teléfono igual que el servidor

**Files:**
- Modify: `src/web/screens/SugerenciaEntreno.tsx`, `src/web/swap-options.ts`, `src/web/picked-session.ts`, `src/web/screens/FichaEjercicio.tsx`, `src/web/local-context.ts`
- Create: `test/shared/home-parity.test.ts`
- Test: `test/web/swap-exercise.test.tsx`, `test/web/sugerencia-entreno.test.tsx`

**Interfaces — Produces:** `Library` gana `gear: ResolvedGear | null` (`null` en gimnasio); `loadLibrary(date, durationMin?, place?: 'casa' | 'gimnasio')`.

- [ ] **Step 1: Pruebas:**
  - Paridad: con el mismo catálogo, historial e inventario, la vía automática del servidor y la del teléfono dan los mismos ids, pesos y repeticiones.
  - «Cambiar» en casa sin banco no ofrece ejercicios de banco y sus pesos existen.
  - Las alternativas de la ficha en casa tampoco.
  - Sin conexión, una sugerencia guardada y sin aceptar se rehace si cambió el `updated_at` del perfil.
- [ ] **Step 2: Correr** `npx bun test --isolate test/shared/home-parity.test.ts test/web/swap-exercise.test.tsx test/web/sugerencia-entreno.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** En `buildLocalFallback` el catálogo se calcula antes de saber si es casa: pasarlo como parámetro a `combined`.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): el teléfono respeta el equipo de casa sin conexión`

### Task 8: Casa o gimnasio

**Files:**
- Create: `src/web/training-place.ts`
- Modify: `src/web/own-routine.ts`, `src/web/components/EmpezarPropia.tsx`, `src/web/components/MisRutinas.tsx`, `src/web/screens/Ejercicio.tsx`, `src/web/screens/SesionEntreno.tsx`, `src/web/screens/ReproductorRutina.tsx`
- Test: `test/web/own-routine.test.ts`, `test/web/mis-rutinas.test.tsx`, `test/web/ejercicio.test.tsx`

**Interfaces — Produces:**

```ts
export type Place = 'casa' | 'gimnasio';
export function fixedPlace(tp: TrainingProfile | null): Place | null; // null: marcó ambos, hay que preguntar
export function lastPlace(): Place; export function savePlace(p: Place): void; // clave brazada.training_place
export async function buildFromRoutine(r: Routine, activity: Place): Promise<SuggestedWorkout | null>;
export async function buildExercise(exercise_id: string, activity: Place): Promise<SuggestedGymExercise>;
```

- [ ] **Step 1: Pruebas:** solo casa no pregunta. Con ambos, «¿Casa o gimnasio?» sale antes de armar y recuerda la respuesta. «Repetir» usa la
  actividad original sin preguntar. Una rutina propia en casa con banco faltante conserva el ejercicio, dice «Te falta: banco» y ofrece
  «Cambiar». Su último peso de 14 kg pasa a 12 si hay 12. El selector de Ejercicio rehace las sesiones listas.
- [ ] **Step 2: Correr** `npx bun test --isolate test/web/own-routine.test.ts test/web/mis-rutinas.test.tsx test/web/ejercicio.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** El aviso de equipo va separado del de «hoy no conviene».
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): pregunta si entrenas en casa o en el gimnasio`

### Task 9: Pesos en el reproductor

**Files:**
- Modify: `src/web/set-effort.ts`, `src/web/ramp-sets.ts`, `src/web/starting-weight-text.ts`, `src/web/screens/ReproductorRutina.tsx`
- Test: `test/web/set-effort.test.ts`, `test/web/ramp-sets.test.ts`, `test/web/starting-weight-text.test.ts`

**Interfaces — Produces:** último parámetro `avail?: readonly number[]` (kg) en `stepWeight`, `nextSetWeight` y `rampSets`.

- [ ] **Step 1: Pruebas**, con 5, 8 y 15 kg:
  - `stepWeight('8', 1)` da `'15'`; `('15', 1)` se queda en `'15'`; `('5', -1)` en `'5'`; desde `'10'`, + da `'15'` y − da `'8'`.
  - «Fácil» en 8 kg no propone 15: con salto mayor a 25 % se queda en 8.
  - La aproximación solo usa pesos disponibles menores al de trabajo, sin repetir.
  - Libras: inventario de 9.07 y 13.61 kg muestra 20 y 30 lb. Con `exact_weight`, 8 kg muestra 17.6 lb, no 20.
  - Sin `avail`: igual que hoy.
- [ ] **Step 2: Correr** `npx bun test --isolate test/web/set-effort.test.ts test/web/ramp-sets.test.ts test/web/starting-weight-text.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** El reproductor pasa los pesos solo si la rutina abierta es de casa. En los extremos, el botón se desactiva.
- [ ] **Step 4: Correr** lo mismo y `test/web/ramp-player.test.tsx test/web/reproductor-rutina.test.tsx`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): − y + recorren tus pesos`

### Task 10: «kg cada una»

**Files:**
- Modify: `src/web/screens/ReproductorRutina.tsx`, `src/web/screens/NuevoEntreno.tsx`, `src/web/screens/EditarEntreno.tsx`, `src/web/components/WorkoutSets.tsx`
- Test: `test/web/reproductor-rutina.test.tsx`, `test/web/registro-pesas.test.tsx`, `test/web/editar-entreno.test.tsx`, `test/web/workout-sets.test.tsx`

- [ ] **Step 1: Pruebas** en las cuatro pantallas: sentadilla con mancuernas dice «Kg cada una» y muestra «Si son distintas, anota la más ligera» donde
  se escribe; sentadilla goblet dice solo «Kg»; en libras, «Lb cada una». El valor guardado sigue siendo el escrito.
- [ ] **Step 2: Correr** `npx bun test --isolate` con esos cuatro archivos. Esperado: FAIL.
- [ ] **Step 3: Implementar** con `heldPieces(id) === 2`.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(entreno): aclara que el peso es de cada mancuerna`

### Task 11: Pantalla «Mi equipo» y avisos

**Files:**
- Create: `src/web/screens/MiEquipo.tsx`, `test/web/mi-equipo.test.tsx`
- Modify: `src/web/app.tsx`, `src/web/back.ts`, `src/web/screens/Ejercicio.tsx`, `src/web/screens/Perfil.tsx`, `src/web/screens/FichaEjercicio.tsx`, `src/web/screens/SugerenciaEntreno.tsx`, `src/shared/exercise-library.ts`

**Interfaces — Produces:** ruta `/perfil/equipo`, declarada antes de `/perfil/:seccion`; `filterExercises` gana `gear?: ResolvedGear` en sus filtros.

- [ ] **Step 1: Pruebas:**
  - Agregar 5 kg ×2 y 12 kg ×1, banco «No», guardar: envía ese `casa_detalle`. En libras, 20 se guarda como 9.07.
  - Peso repetido o fuera de límites: mensaje junto al campo, sin enviar.
  - Si falla el guardado, lo capturado sigue en pantalla y se puede reintentar.
  - Anclaje solo aparece con ligas. Se pueden tener fijas y ajustables.
  - Ejercicio muestra «Dinos qué pesos tienes» si entrena en casa y falta el detalle; cerrada, no vuelve.
  - La lista dice «Te falta: banco» y «Con lo que tengo» la filtra; al volver de una ficha conserva el filtro.
  - En la sugerencia, el botón dice «No tengo banco» y conserva las mancuernas; también sale para rueda, cuerda y cajón.
  - Una rutina aceptada que ya no se puede hacer dice «Te falta: …», no «Hoy no conviene». `short_note` se ve.
- [ ] **Step 2: Correr** `npx bun test --isolate test/web/mi-equipo.test.tsx test/web/ejercicio.test.tsx test/web/sugerencia-entreno.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar** con los estilos de `TrainingProfileForm`; no cambiar sus opciones ni la bienvenida.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS. Revisar la pantalla a 375×812 en la app local.
- [ ] **Step 5: Commit** `feat(perfil): pantalla Mi equipo`

### Task 12: Qué conviene comprar

**Files:**
- Create: `src/shared/gear-advice.ts`, `test/shared/gear-advice.test.ts`
- Modify: `src/web/screens/MiEquipo.tsx`, `test/web/mi-equipo.test.tsx`

**Interfaces — Produces:**

```ts
export type GearAdvice =
  | { key: string; kind: 'par'; kg: number; exercises: number }
  | { key: string; kind: 'peso'; equip: 'mancuernas' | 'kettlebell'; kg: number; count: 1 | 2; exercises: number; estimated: boolean }
  | { key: string; kind: 'equipo'; item: Need; adds: string[] };
export function gearAdvice(a: {
  gear: ResolvedGear; catalog: CatalogExercise[]; starting: StartingContext; sessions: Map<string, GymSession[]>;
  goal: Goal; units: UnitSystem; constraints: DerivedConstraints; hidden: ReadonlySet<string>;
}): GearAdvice[]; // máximo 3, en orden: par, peso, equipo
```

- [ ] **Step 1: Pruebas:**
  - 8 kg ×1 y ejercicios de dos manos en su historial: primero completar el par de 8.
  - Tope en 8 kg con pares de 8 y 15 en 3 ejercicios: par de 10 o 12, el que destrabe más y permita 6; dice 3 ejercicios. En libras, múltiplo de 5.
  - Sin historial y con peso corporal: hasta tres pesos con `estimated: true`. Sin peso corporal: solo equipo.
  - Con dolor o descarga: ningún peso. Una clave oculta no sale. Nunca más de 3 ni algo que ya tiene.
  - Sin banco: banco inclinable, con los grupos que agrega.
  - Pantalla: tres pesos muestran «Unas ajustables cubrirían los tres». «Ya lo tengo» lo guarda en el inventario. «No me interesa» lo oculta y
    reaparece a los 90 días.
- [ ] **Step 2: Correr** `npx bun test --isolate test/shared/gear-advice.test.ts test/web/mi-equipo.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** El tope sale de `capped`, no del texto. Pesos comunes en kg: 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20 y 25.
- [ ] **Step 4: Correr** lo mismo. Esperado: PASS.
- [ ] **Step 5: Verificación completa:** `npm run check && npm run lint && npm run fmt:check && npm test`. Esperado: todo en verde.
- [ ] **Step 6: Commit** `feat(entreno): recomienda qué equipo comprar`
