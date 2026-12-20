# Sesión combinada: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que Rutina y Plan ofrezcan calentamiento con fotos, pesas y cardio por intervalos, guiados y guardados en el historial.

**Architecture:** La IA sigue eligiendo solo las pesas. Un módulo puro agrega después el calentamiento y el cardio como campos opcionales separados de `gym_exercises`. Los intervalos se guardan en `gym_sets` con `block` y `duration_s`, y las consultas de pesas los excluyen.

**Tech Stack:** TypeScript, Preact, Dexie, Zod, Cloudflare Workers + D1, Vitest.

**Spec:** [docs/superpowers/specs/2026-12-20-sesion-combinada-design.md](../specs/2026-12-20-sesion-combinada-design.md)

## Global Constraints

- `combine` se omite cuando no existe; nunca vale `null`.
- `duration_s` acepta enteros de 1 a 3600, igual en Zod y en el CHECK de SQL. Nunca se guarda una serie de 0 s.
- `block` ausente o NULL significa pesas. Las filas cronometradas llevan `reps`, `weight_kg` y `rir` en null.
- Sin bloques, el reproductor se comporta igual que hoy.
- La IA nunca elige ni valida ejercicios de cardio; todo ejercicio sale del catálogo.
- Textos en español, sin conexión incluida. Sin videos en esta entrega.
- Un commit por tarea en `main`. No tocar producción sin permiso de Luis.

## Review Focus

1. Un cliente viejo sincroniza una serie sin los campos nuevos: `block` y `duration_s` se conservan (tarea 1).
2. Calentamiento y 8 intervalos no cambian series efectivas, hombro, peso sugerido ni estancamiento (tareas 1 y 3).
3. Una sesión de menos de 30 min con combinación elegida sale solo con pesas y sin error (tarea 2).
4. Dolor leve de tobillo o pantorrilla quita los saltos; en casa sin máquinas se avisa que el sustituto no es cardio real (tarea 2).
5. Una sesión guiada a medias, guardada antes de actualizar, no salta a otro ejercicio (tarea 4).

## Reglas compartidas

Cada ronda dura 60 s, así que minutos de cardio = rondas.

| Duración total | Calentamiento | Rondas |
|---|---|---|
| menos de 30 | ninguno | ninguna |
| 30–44 | 5 min | 6 |
| 45–59 | 5 min | 8 |
| 60 o más | 7 min | 10 |

| Nivel | Trabajo / descanso |
|---|---|
| 0 | 20 / 40 s |
| 1 | 25 / 35 s |
| 2 | 30 / 30 s |
| 3 | 35 / 25 s |
| 4 | 40 / 20 s |

- Sin historial: nivel 0. El historial se lee por ejercicio: avanzar en bici no sube la cuerda.
- Nivel de una sesión: el más alto cuyo trabajo sea ≤ el mayor `duration_s` registrado (mínimo 0).
- Sesión completa: rondas con ≥ 80 % del trabajo de ese nivel ≥ las rondas que tocan a la duración de ese entreno (6 si duró menos de 30 min).
- Sube 1 con dos sesiones seguidas completas, del mismo nivel y con RPE ≤ 7. Baja 1 si la última quedó incompleta o tuvo RPE ≥ 9. En otro caso, o con `holdProgress`, se mantiene; `holdProgress` no impide bajar.
- Fatiga: nivel 0 y opción sin impacto.

---

### Task 1: Guardar segundos por bloque

**Files:**
- Create: `migrations/0044_gym_set_blocks.sql`
- Modify: `src/shared/entities.ts:156`, `src/shared/entity-constants.ts:13`, `src/worker/suggestions/suggest.ts:276` y `:559`
- Test: `test/shared/entities.test.ts`, `test/worker/sync.test.ts`, `test/worker/suggestions.test.ts`

**Interfaces:**
- Produces: columnas y campos `gym_set.block?: 'calentamiento' | 'principal' | 'cardio' | null` y `gym_set.duration_s?: number | null`.

- [ ] **Step 1: Pruebas que fallan**
  - Esquema: `duration_s` 1 y 3600 pasan; 0, 3601 y 1.5 fallan; una serie sin campos nuevos pasa.
  - Sync: subir `{block:'cardio', duration_s:30, reps:null}` y bajarla devuelve los mismos valores; reenviarla con `updated_at` mayor y sin esos campos los conserva.
  - Sugerencias: con las mismas series de pesas, agregar 2 filas `calentamiento` y 8 `cardio` deja iguales `weekly_sets_by_muscle`, `gym_history`, `gym_sessions` y la subcarga de hombro de `loadSuggestionContext`.
- [ ] **Step 2:** `npx vitest run test/shared/entities.test.ts test/worker/sync.test.ts test/worker/suggestions.test.ts` → FAIL.
- [ ] **Step 3: Implementar**

```sql
ALTER TABLE gym_sets ADD COLUMN block TEXT CHECK (block IS NULL OR block IN ('calentamiento','principal','cardio'));
ALTER TABLE gym_sets ADD COLUMN duration_s INTEGER CHECK (duration_s IS NULL OR duration_s BETWEEN 1 AND 3600);
```

  Zod con `opt(...)`; `KEEP_IF_NULL.gym_set = ['block', 'duration_s']`; en ambas consultas, `AND (gs.block IS NULL OR gs.block = 'principal')`.
- [ ] **Step 4:** mismo comando → PASS; `npm run typecheck` limpio.
- [ ] **Step 5:** commit `feat(entreno): series con bloque y segundos`.

### Task 2: Reglas de la sesión y dolor de pierna

**Files:**
- Create: `src/shared/combined-session.ts`, `test/shared/combined-session.test.ts`
- Modify: `src/shared/workout-templates.ts` (tipos, `:432`, `:971`), `src/shared/training-profile.ts:10` y `:25`, `src/shared/readiness.ts:453`, `src/web/screens/CheckIn.tsx:34`, `src/web/components/CheckInRapido.tsx:28`, `src/web/components/QuickLog.tsx:12`, `src/web/screens/SugerenciaEntreno.tsx:142`, `src/worker/ai/quick-log.ts:8`, `:23`, `:69`
- Test: `test/shared/training-profile.test.ts`, `test/shared/readiness.test.ts`, `test/shared/workout-templates.test.ts`

**Interfaces:**
- Produces, en `training-profile.ts`:

```ts
export const COMBINE_OPTIONS = ['cuerda', 'sin_impacto'] as const;
export type Combine = (typeof COMBINE_OPTIONS)[number];
// DayPlanEntry gana: combine?: Combine
```

- Produces, en `workout-templates.ts`:

```ts
export type TimedExercise = { exercise_id: string; name: string; images: string[]; place: string | null; work_s: number; rest_s: number; notes?: string };
export type WarmupBlock = { duration_min: number; exercises: TimedExercise[] };
export type CardioBlock = TimedExercise & { duration_min: number; rounds: number; level: number; impact: boolean; substitution?: 'dolor_pierna' | 'fatiga'; progression_note?: string };
// SuggestPrefs gana: combine?: Combine | 'ninguno'
// SuggestedWorkout gana: combine?: Combine; warmup_block?: WarmupBlock; cardio_block?: CardioBlock
export function isCardioExercise(ex: Pick<CatalogExercise, 'muscle_groups'>): boolean;
```

- Produces, en `combined-session.ts`:

```ts
export type CardioSession = { exercise_id: string; duration_min: number; rpe: number | null; seconds: number[] }; // de la más reciente a la más antigua
export function resolveCombine(a: { requested?: Combine | 'ninguno'; plan: DayPlanEntry | null; targetKind: SuggestPrefs['mode']; coach: boolean }): Combine | undefined;
export function combineBudget(durationMin: number, combine?: Combine): { warmupMin: number; rounds: number; strengthMin: number };
export function needsLowImpact(r: ReadinessSummary, c: DerivedConstraints): 'dolor_pierna' | 'fatiga' | null;
export function nextCardioLevel(a: { sessions: CardioSession[]; holdProgress: boolean }): number;
export function applyCombination(w: SuggestedWorkout, a: { combine?: Combine; durationMin: number; readiness: ReadinessSummary; constraints: DerivedConstraints; catalog: CatalogExercise[]; allowedPlaces?: Set<string>; sessions: CardioSession[]; holdProgress: boolean }): SuggestedWorkout;
```

- [ ] **Step 1: Pruebas que fallan**
  - `combineBudget`: (29,'cuerda') → 0/0/29; (30,'cuerda') → 5/6/19; (45,'cuerda') → 5/8/32; (60,'cuerda') → 7/10/43; (45) → 5/0/40.
  - `resolveCombine`: `'ninguno'` gana al plan; sin petición usa el plan si gym/gimnasio o casa/casa coinciden; natación, caminata, deporte, descanso y entrenador → `undefined`.
  - `nextCardioLevel`: todas las reglas compartidas, incluidas RPE null (mantiene), 7 de 8 rondas (baja), tope 4 y piso 0.
  - `needsLowImpact`: nivel 1 en cada `rodilla_*`, `tobillo_*`, `pantorrilla_*` → `'dolor_pierna'`, aun con fatiga; `solo_recuperacion`, `acwr_alto`, `descarga`, `deuda_sueno`, `recarga_carbs`, `sugerir_descanso`, `volume_factor < 0.85` o `rpe_max <= 6` → `'fatiga'`; `hold_progress` solo → null.
  - `applyCombination`: 29 min devuelve la rutina intacta; el calentamiento no repite ids de las pesas; catálogo vacío no agrega bloques ni falla; casa sin máquinas con dolor usa `fx_Air_Bike` y su nota contiene «no es cardio real»; solo conserva `combine` si hay `cardio_block`.
  - Perfil: natación + `combine`, o gimnasio + entrenador + `combine`, valida y elimina el campo; un valor desconocido también se elimina.
  - Readiness: tobillo o pantorrilla ≥ 4 agrega `sin_impacto_pierna` y no `sin_pecho_patada_fuerte`.
- [ ] **Step 2:** `npx vitest run test/shared` → FAIL.
- [ ] **Step 3: Implementar**
  - **Calentamiento** (toda sesión de pesas o casa de ≥ 30 min, con o sin cardio): pasos de 50 s + 10 s; 5 o 7 pasos.
    Con máquina permitida, los 2 primeros minutos son `fx_Bicycling_Stationary` (un paso de 110 s + 10 s).
    Luego, en orden y según equipo: `fx_Band_Pull_Apart`, `ex_rot_externa`, `fx_Hip_Circles_prone`, `fx_Inchworm`, `fx_Bodyweight_Squat`, `fx_Butt_Lift_Bridge`, `fx_Dead_Bug`, `fx_Glute_Kickback`, `fx_Monster_Walk`.
    Con dolor de pierna se omite la sentadilla; con dolor de hombro, tobillo o pantorrilla, inchworm. Solo ejercicios con fotos. Si faltan, el bloque dura menos.
  - **Cardio**: `cuerda` usa `fx_Rope_Jumping`. `sin_impacto`, o una sustitución, usa el primero permitido: `fx_Bicycling_Stationary`; `fx_Elliptical_Trainer` (no con dolor de pierna); `fx_Rowing_Stationary` (no con dolor de pierna ni espalda baja); `fx_Air_Bike`; con dolor de espalda baja, `fx_Butt_Lift_Bridge`. Los dos últimos llevan la nota «Sin máquinas, esto no es cardio real: mantiene el movimiento sin impacto.»
  - `allowedPlaces` ausente permite todo el catálogo.
  - Recortar pesas desde el final hasta `strengthMin + 5`, con mínimo 3 ejercicios. Recalcular `estimated_duration_min`. Con cuerda, `target_rpe = min(rpe_max, max(actual, 7))`.
  - Agregar `fx_Running_Treadmill`, `fx_Trail_Running_Walking` y `fx_Stairmaster` a `BLOCKED_KNEE_IDS`.
  - Agregar `tobillo_izq/der` y `pantorrilla_izq/der` a los selectores de dolor, etiquetas, registro rápido (`max(11)`) y su prompt.
- [ ] **Step 4:** `npx vitest run test/shared test/web/checkin-rapido.test.tsx` y `npm run typecheck` → PASS.
- [ ] **Step 5:** commit `feat(entreno): reglas de calentamiento y cardio combinado`.

### Task 3: Sugerencias del servidor

**Files:**
- Modify: `src/worker/suggestions/suggest.ts` (`:78`, `:200`, `:210`, `:308`, `:865`, `:1038`, `:1183`, `:1325`, `:1410`)
- Test: `test/worker/suggestions.test.ts`, `test/worker/suggestions-profile.test.ts`

**Interfaces:**
- Consumes: tareas 1 y 2.
- Produces: `POST /api/suggestions/workout` acepta `combine?: 'cuerda' | 'sin_impacto' | 'ninguno'`; `SuggestionContext.cardio_history?: CardioSession[]`.

- [ ] **Step 1: Pruebas que fallan**
  - Gimnasio, 45 min, `combine:'cuerda'`, sin dolor → `cardio_block` con `fx_Rope_Jumping`, 8 rondas, 20/40, y `warmup_block` de 5 min.
  - Dos sesiones completas de cuerda a 20 s con RPE 6 → 25/35.
  - `pantorrilla_izq` nivel 1 → otro ejercicio, `impact:false`, `substitution:'dolor_pierna'`.
  - Plan del día con `combine` y petición sin él → lo aplica; con `'ninguno'` → sin cardio.
  - La IA propone `fx_Rope_Jumping` en `gym_exercises` → no llega a la respuesta como pesas, y el prompt no lo ofrece.
  - Una variante por estancamiento nunca es cardio.
- [ ] **Step 2:** `npx vitest run test/worker/suggestions.test.ts test/worker/suggestions-profile.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Agregar la consulta de cardio de 56 días al final del batch para no mover índices. Pasar `strengthMin` a la selección, la IA y la progresión de pesas; guardar la duración total en `prefs`. Llamar `applyCombination` después de `applyGymProgression`. Agregar a `SYSTEM_GYM`: «La app agrega el calentamiento y el cardio; no los incluyas.» El resumen termina en «+ cuerda» o «+ cardio».
- [ ] **Step 4:** `npx vitest run test/worker` → PASS.
- [ ] **Step 5:** commit `feat(sugerencias): sesión combinada con historial de cardio`.

### Task 4: Modo guiado y registro

**Files:**
- Modify: `src/web/rutina-player.ts`, `src/web/screens/ReproductorRutina.tsx`, `src/web/screens/NuevoEntreno.tsx:40`, `:181`, `:319`, `:617`, `src/web/db/local.ts:224`
- Test: `test/web/reproductor-rutina.test.tsx`, `test/web/entreno.test.tsx`

**Interfaces:**
- Consumes: `WarmupBlock`, `CardioBlock`.
- Produces:

```ts
export type PlayerStep = SuggestedGymExercise & { block?: 'calentamiento' | 'cardio' };
export function playerSteps(w: SuggestedWorkout): PlayerStep[]; // calentamiento, pesas, cardio; reps = work_s
// LoggedEntry gana: block?: 'calentamiento' | 'cardio'; duration_s?: number
```

- [ ] **Step 1: Pruebas que fallan**
  - `playerSteps` sin bloques devuelve los mismos ejercicios; con bloques respeta el orden y `sets = rounds` en cardio.
  - `sessionKeyFor` no cambia sin bloques y cambia con ellos; un estado guardado con la clave vieja no se restaura en una sesión con bloques.
  - Flujo completo: guarda calentamiento y cardio con `block`, `duration_s` y `reps/weight_kg/rir` null; las pesas sin `block`.
  - Terminar un intervalo de 30 s a los 12 s guarda 12; saltarlo a los 0 s no guarda fila.
  - Tras el descanso, el siguiente intervalo arranca solo; el primer paso espera a la persona; pausar y volver atrás conserva el tiempo correcto.
  - Un ejercicio presente en calentamiento y pesas no hereda segundos como repeticiones.
  - «Usar este entreno» conserva los bloques con campo «Segundos». La cuerda agregada a mano sigue guardando `reps: 100`.
- [ ] **Step 2:** `npx vitest run test/web/reproductor-rutina.test.tsx test/web/entreno.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** Comparar siempre `exercise_id` y `block`. En bloques, ocultar Reps, Kg y RIR y mostrar «Calentamiento» o «Intervalo 3 de 8». Reusar `ExerciseImages`, voz y cronómetro actuales. `clearLocalData` también borra `brazada.player_state.*`.
- [ ] **Step 4:** mismo comando → PASS.
- [ ] **Step 5:** commit `feat(entreno): modo guiado con calentamiento e intervalos`.

### Task 5: «Combinar con» en Rutina y Plan

**Files:**
- Modify: `src/web/screens/SugerenciaEntreno.tsx`, `src/web/screens/Plan.tsx:126`, `src/web/components/TrainingProfileForm.tsx:61-140`, `src/web/styles.css`
- Test: `test/web/sugerencia-entreno.test.tsx`, `test/web/plan.test.tsx`, `test/web/perfil-movimiento.test.tsx`

**Interfaces:**
- Consumes: `resolveCombine`, `combineBudget`, `applyCombination`, `saveTrainingProfile`.

- [ ] **Step 1: Pruebas que fallan**
  - Rutina muestra «Combinar con»: «Nada», «Cuerda» y «Cardio sin impacto» solo en gimnasio o casa sin entrenador; con menos de 30 min queda deshabilitado y dice «Desde 30 min».
  - El primer POST no lleva `combine`; tras elegir «Cuerda», sí; tras elegir «Nada», lleva `'ninguno'`.
  - Se ven las tarjetas «Calentamiento» (con fotos) y «Cuerda» («8 × 20 s / 40 s»), y el motivo si hubo sustitución.
  - Sin conexión, con y sin perfil, la sesión trae los mismos bloques; el nivel sale de `gym_set` local con `block='cardio'`. Sin catálogo local, se ve la rutina actual sin error.
  - Plan muestra «Gimnasio + cuerda»; cambiarlo guarda el perfil y dice «Se aplica cada lunes» (según el día); sin conexión queda deshabilitado con aviso.
  - En el perfil, cambiar a natación o descanso, o marcar entrenador, elimina `combine`.
- [ ] **Step 2:** `npx vitest run test/web/sugerencia-entreno.test.tsx test/web/plan.test.tsx test/web/perfil-movimiento.test.tsx` → FAIL.
- [ ] **Step 3: Implementar** con los chips, selectores y tarjetas existentes.
- [ ] **Step 4:** mismo comando → PASS.
- [ ] **Step 5:** commit `feat(entreno): «Combinar con» en Rutina y Plan`.

### Task 6: Verificación

- [ ] **Step 1:** `npm test`, `npm run typecheck` y `npm run build` → sin fallos (base: 1966 pruebas).
- [ ] **Step 2:** En la app local, a 375 px y en claro y oscuro: elegir gimnasio + cuerda, recorrer las tres partes, guardar y ver el entreno en el historial; repetir con dolor de pantorrilla y sin conexión.
- [ ] **Step 3:** Revisión del diff completo y corrección de hallazgos.
- [ ] **Step 4:** Pedir permiso a Luis para publicar. Orden obligatorio: primero la migración remota `0044`, después `npm run deploy`. Al revés, falla la sincronización de series.

## Decisiones mías, corregibles

- El calentamiento aparece en toda sesión de pesas o casa de 30 min o más, aunque no se combine con cardio.
- Sin historial, la cuerda empieza en 20 s de salto y 40 s de descanso.
- La cuerda registrada a mano en repeticiones no cuenta para la progresión.
- Cambiar la combinación en Plan cambia ese día de todas las semanas.
