# Perfil de entrenamiento — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada usuario declare una vez qué actividades hace, su equipo de casa y su semana (con entrenador por día), y que las sugerencias sigan ese horario, respeten el equipo, sugieran caminata y progresen con lo registrado.

**Architecture:** Lógica pura en `src/shared/` (modelo del perfil, progresión, constructores de caminata/entrenador/nota de mañana) probada con Vitest; tabla `training_profiles` + API REST en el worker; `suggest.ts` consulta el plan del día y aplica equipo y progresión después de la IA; en la web, un formulario único reutilizado por `/bienvenida` y Perfil, y cambios en Sugerencia, Hoy y Nuevo entreno.

**Tech Stack:** TypeScript, Preact + preact-iso, Hono, Cloudflare Workers + D1, zod 4, Vitest (`@cloudflare/vitest-pool-workers` para worker, testing-library/preact para web).

**Spec:** `docs/superpowers/specs/2026-12-10-perfil-entrenamiento-design.md`

## Global Constraints

- Textos de interfaz en español de México; mismos estilos/clases existentes (`card`, `chip`, `chip on`, `btn primary`).
- Alberca y gimnasio: **se asume todo el equipo**; nunca se pide llenar esas listas. Casa: sí se pregunta.
- La bienvenida se puede saltar y debe llenarse en menos de un minuto: 3 pasos máximo (actividades, casa si aplica, semana).
- Objetivo = `profiles.goal` existente (`perder | mantener | recomposicion | ganar | rendimiento`); no se crea otro.
- Entrenador se marca **por día**, solo para días de natación o gimnasio.
- Minutos por día: 15–120 en pasos de 15.
- Sin perfil de entrenamiento, la pantalla de sugerencia se comporta exactamente como hoy.
- Progresión nunca sube sin datos ni si la última vez no se completó; con estado malo del día (`constraints.volume_factor < 0.85` o código `solo_recuperacion`/`acwr_alto`) no sube.
- Caminata: tope de subida ≈10 % de minutos por semana. Natación sin entrenador: +5 % de volumen (máx. 10 %).
- Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Semana con un día cuya actividad ya no está marcada (la quitó después) → ese día se trata como `descanso`, no truena. Test en Task 1.
2. "No tengo esto" sobre el último equipo de casa → queda peso corporal y la sugerencia se rehace con ejercicios `casa`. Test en Task 2 y Task 7.
3. Historial con `gym_sets.rir` y `weight_kg` nulos (registro rápido) → progresión no inventa peso; solo sube reps si todas llegaron al tope. Test en Task 3.
4. Sugerencia ya aceptada y después cambia el perfil → no se regenera; si no estaba aceptada, sí. Test en Task 6.
5. Usuario sin natación ni gimnasio (solo caminata y casa) → Hoy, Sugerencia y la bienvenida nunca muestran alberca/gimnasio. Test en Task 5 y Task 7.

---

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `src/shared/training-profile.ts` (nuevo) | Tipos, esquema zod, constantes de equipo, plan del día, quitar equipo |
| `src/shared/progression.ts` (nuevo) | Rangos por objetivo y reglas de progresión (gym/casa, caminata, natación) |
| `src/shared/day-builders.ts` (nuevo) | Sugerencia de caminata, enfoque con entrenador, nota por mañana |
| `src/shared/workout-templates.ts` | Filtro por equipo permitido, duración flexible, tipos `walk`/`coach` |
| `migrations/0011_training_profiles.sql` (nuevo) | Tabla, re-etiquetado de ejercicios de gimnasio |
| `src/worker/training/routes.ts` (nuevo) | `GET/PUT /api/training-profile`, `POST /api/training-profile/remove-equipment` |
| `src/worker/suggestions/suggest.ts` | Contexto con perfil e historial; elección por horario; post-proceso |
| `src/web/components/TrainingProfileForm.tsx` (nuevo) | Formulario por pasos o completo |
| `src/web/training-profile.ts` (nuevo) | Cliente: leer/guardar con copia en `localStorage` |
| `src/web/screens/Bienvenida.tsx` (nuevo) | Asistente de 3 pasos |
| `src/web/screens/{Perfil,Hoy,SugerenciaEntreno,NuevoEntreno}.tsx`, `src/web/app.tsx` | Integración |

---

### Task 1: Modelo compartido del perfil de entrenamiento

**Files:**
- Create: `src/shared/training-profile.ts`
- Test: `test/shared/training-profile.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Activity = 'natacion' | 'gimnasio' | 'casa' | 'caminata';
  export type DayActivity = Activity | 'descanso';
  export const POOL_EQUIPMENT = ['aletas','paletas','pull_buoy','snorkel','tabla'] as const;
  export const GYM_EQUIPMENT = ['barra','maquinas','poleas','mancuernas','kettlebell','ligas','pelota'] as const;
  export const HOME_EQUIPMENT = ['ligas','mancuernas','kettlebell','pelota','tapete'] as const;
  export type DayPlanEntry = { activity: DayActivity; minutes: number; coach: boolean };
  export type TrainingProfile = {
    activities: Activity[];
    equipment: { natacion: string[]; gimnasio: string[]; casa: string[] };
    week: DayPlanEntry[];            // 7 entradas, índice 0 = lunes
    onboarding_state: 'pending' | 'done' | 'skipped';
    updated_at: string;
  };
  export const trainingProfileInput: z.ZodType<Omit<TrainingProfile,'updated_at'>>;
  export function defaultTrainingProfile(): Omit<TrainingProfile,'updated_at'>;
  export function weekdayIndex(date: string): number;        // 'YYYY-MM-DD' → 0 lun … 6 dom
  export function planForDate(p: TrainingProfile, date: string): DayPlanEntry;
  export function allowedPlaces(p: TrainingProfile, activity: 'gimnasio' | 'casa'): Set<string>;
  export function removeEquipment(p: TrainingProfile, place: 'natacion'|'gimnasio'|'casa', item: string): TrainingProfile;
  ```

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('defaultTrainingProfile asume todo en alberca y gimnasio y nada en casa', () => {
    const d = defaultTrainingProfile();
    expect(d.equipment.natacion).toEqual([...POOL_EQUIPMENT]);
    expect(d.equipment.gimnasio).toEqual([...GYM_EQUIPMENT]);
    expect(d.equipment.casa).toEqual([]);
    expect(d.week).toHaveLength(7);
    expect(d.week.every((w) => w.activity === 'descanso')).toBe(true);
    expect(d.onboarding_state).toBe('pending');
  });
  it('weekdayIndex: 2026-12-07 es lunes (0) y 2026-12-13 domingo (6)', () => {
    expect(weekdayIndex('2026-12-07')).toBe(0);
    expect(weekdayIndex('2026-12-13')).toBe(6);
  });
  it('planForDate trata como descanso un día con actividad ya no marcada', () => {
    const p = { ...defaultTrainingProfile(), activities: ['caminata'], updated_at: 'x',
      week: Array.from({ length: 7 }, () => ({ activity: 'gimnasio', minutes: 60, coach: true })) } as TrainingProfile;
    expect(planForDate(p, '2026-12-07')).toEqual({ activity: 'descanso', minutes: 60, coach: false });
  });
  it('trainingProfileInput rechaza minutos fuera de 15–120 o no múltiplos de 15, y coach en caminata', () => {
    const base = defaultTrainingProfile();
    const bad = (w: object) => ({ ...base, week: [w, ...base.week.slice(1)] });
    expect(trainingProfileInput.safeParse(bad({ activity: 'descanso', minutes: 10, coach: false })).success).toBe(false);
    expect(trainingProfileInput.safeParse(bad({ activity: 'descanso', minutes: 50, coach: false })).success).toBe(false);
    expect(trainingProfileInput.safeParse({ ...bad({ activity: 'caminata', minutes: 30, coach: true }), activities: ['caminata'] }).success).toBe(false);
  });
  it('allowedPlaces(casa) incluye peso corporal y lo marcado; gimnasio incluye casa', () => {
    const p = { ...defaultTrainingProfile(), updated_at: 'x', equipment: { natacion: [], gimnasio: ['barra'], casa: ['ligas'] } } as TrainingProfile;
    expect([...allowedPlaces(p, 'casa')].sort()).toEqual(['casa', 'ligas']);
    expect([...allowedPlaces(p, 'gimnasio')].sort()).toEqual(['barra', 'casa']);
  });
  it('removeEquipment quita solo del lugar indicado', () => {
    const p = { ...defaultTrainingProfile(), updated_at: 'x' } as TrainingProfile;
    const r = removeEquipment(p, 'natacion', 'aletas');
    expect(r.equipment.natacion).not.toContain('aletas');
    expect(r.equipment.gimnasio).toEqual(p.equipment.gimnasio);
  });
  ```

- [ ] **Step 2: Run** `npx vitest run test/shared/training-profile.test.ts` — Expected: FAIL (módulo no existe).
- [ ] **Step 3: Implement** `src/shared/training-profile.ts` con las firmas de arriba. `weekdayIndex` usa `new Date(date + 'T12:00:00Z').getUTCDay()` → `(d + 6) % 7`. El esquema: `activities` sin duplicados; `week` longitud 7; `minutes` entero 15–120 múltiplo de 15; `coach` solo `true` si `activity` es `natacion|gimnasio`; equipos restringidos a sus constantes. `planForDate` fuerza `coach:false` cuando degrada a descanso.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): modelo del perfil de entrenamiento`

---

### Task 2: Migración, re-etiquetado y API del perfil

**Files:**
- Create: `migrations/0011_training_profiles.sql`, `src/worker/training/routes.ts`, `test/worker/training-profile.test.ts`
- Modify: `src/worker/index.ts` (montar ruta), `src/worker/db/scoped.ts` (agregar `training_profiles` si la lista lo exige para `:uid`), `test/worker/helpers.ts` (`USER_TABLES` + `'training_profiles'`), `src/shared/entities.ts:88` (agregar `'casa'` al enum de `activity`), `src/worker/workouts/parse-screenshot.ts:11` (no tocar: las capturas no producen `casa`)

**Interfaces:**
- Consumes: `trainingProfileInput`, `defaultTrainingProfile`, `removeEquipment`, `TrainingProfile` (Task 1).
- Produces: `GET /api/training-profile` → `TrainingProfile` (si no hay fila: `defaultTrainingProfile()` con `updated_at: null`); `PUT /api/training-profile` cuerpo `trainingProfileInput` → `TrainingProfile`; `POST /api/training-profile/remove-equipment` cuerpo `{ place, item }` → `TrainingProfile`. `export async function loadTrainingProfile(db: D1Database, userId: string): Promise<TrainingProfile | null>` en `routes.ts` (null si no hay fila).

- [ ] **Step 1: Write the migration**

  ```sql
  CREATE TABLE training_profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    activities TEXT NOT NULL,
    equipment TEXT NOT NULL,
    week TEXT NOT NULL,
    onboarding_state TEXT NOT NULL CHECK (onboarding_state IN ('pending','done','skipped')),
    updated_at TEXT NOT NULL
  );
  ```
  Re-etiquetado (`UPDATE exercises SET place = ? WHERE id IN (...)`):
  - `barra`: ex_press_banca, ex_press_militar, ex_remo_barra, ex_peso_muerto, ex_peso_muerto_rumano, ex_sentadilla, ex_hip_thrust, ex_curl_biceps
  - `maquinas`: ex_dominadas, ex_fondos, ex_prensa, ex_ext_cuadriceps, ex_curl_femoral, ex_pantorrilla, ex_elev_piernas
  - `poleas`: ex_face_pull, ex_remo_sentado, ex_pullover, ex_ext_triceps, ex_pallof
  - Cierra con `UPDATE exercises SET place = 'maquinas' WHERE place = 'gimnasio';` para cualquier restante.

- [ ] **Step 2: Write the failing tests** (patrón de `test/worker/reminders.test.ts`: `login()` + `SELF.fetch` con cookie)

  ```ts
  it('GET sin fila devuelve el perfil por defecto pendiente', async () => {
    const r = await get('/api/training-profile');
    expect(r.onboarding_state).toBe('pending');
    expect(r.equipment.natacion).toContain('aletas');
  });
  it('PUT guarda y GET lo devuelve; datos inválidos → 400', async () => { /* minutes: 50 → 400 */ });
  it('remove-equipment quita aletas de natación y actualiza updated_at', async () => { /* ... */ });
  it('remove-equipment del último equipo de casa deja casa vacío', async () => {
    // PUT con casa ['ligas'] → POST { place:'casa', item:'ligas' } → equipment.casa === []
  });
  it('ya no queda ningún ejercicio con place = gimnasio', async () => {
    const r = await env.DB.prepare("SELECT COUNT(*) n FROM exercises WHERE place = 'gimnasio'").first<{ n: number }>();
    expect(r!.n).toBe(0);
  });
  ```
- [ ] **Step 3: Run** `npx vitest run test/worker/training-profile.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement** rutas con Hono + zod (mismo estilo que `src/worker/suggestions/routes.ts`); `PUT` hace `INSERT ... ON CONFLICT(user_id) DO UPDATE`; JSON en columnas TEXT.
- [ ] **Step 5: Run** la suite del archivo y `npx vitest run test/worker` — Expected: PASS (incluye tests existentes de ejercicios).
- [ ] **Step 6: Commit** `feat(worker): tabla y API del perfil de entrenamiento`

---

### Task 3: Progresión con datos reales

**Files:**
- Create: `src/shared/progression.ts`, `test/shared/progression.test.ts`

**Interfaces:**
- Consumes: nada de tareas previas (solo tipos de `profiles.goal`).
- Produces:
  ```ts
  export type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
  export type RepRange = { min: number; max: number; sets: number; rir: number; rest_s: number };
  export const GOAL_RANGES: Record<Goal, RepRange>;
  // perder        { min:12, max:15, sets:3, rir:2, rest_s:45 }
  // mantener      { min:8,  max:12, sets:3, rir:2, rest_s:75 }
  // recomposicion { min:6,  max:10, sets:4, rir:2, rest_s:90 }
  // ganar         { min:6,  max:12, sets:4, rir:1, rest_s:90 }
  // rendimiento   { min:6,  max:10, sets:3, rir:2, rest_s:90 }
  export type LoggedSet = { reps: number | null; weight_kg: number | null; rir: number | null };
  export type GymPrescription = { sets: number; reps: number; rir: number; rest_s: number; weight_kg: number | null; progression_note: string | null };
  export function nextGymPrescription(args: { goal: Goal; place: string; last: LoggedSet[] | null; holdProgress: boolean }): GymPrescription;
  export function nextWalkMinutes(args: { goal: Goal; dayMinutes: number; lastWalks: { duration_min: number; rpe: number | null }[]; holdProgress: boolean }): { minutes: number; pace: 'suave' | 'ligero' | 'rapido'; note: string | null };
  export function swimVolumeFactor(args: { last: { distance_m: number; rpe: number | null; target_rpe: number } | null; holdProgress: boolean }): number; // 1, 1.05
  ```

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('sin historial: inicio del rango, sin peso, sin nota', () => {
    expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last: null, holdProgress: false }))
      .toMatchObject({ reps: 8, weight_kg: null, progression_note: null });
  });
  it('todas las series en 10 reps con RIR 3 (mantener 8–12, RIR objetivo 2) sube a 11 con mismo peso', () => {
    const last = Array(3).fill({ reps: 10, weight_kg: 8, rir: 3 });
    expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false }))
      .toMatchObject({ reps: 11, weight_kg: 8 });
  });
  it('en el tope (12) con margen sube peso: mancuernas +2 kg, barra +2.5 kg, y vuelve a 8', () => {
    const last = Array(3).fill({ reps: 12, weight_kg: 8, rir: 3 });
    const r = nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false });
    expect(r).toMatchObject({ reps: 8, weight_kg: 10 });
    expect(r.progression_note).toBe('La vez pasada 3×12 con 8 kg y te sobraron 3 → 10 kg');
    expect(nextGymPrescription({ goal: 'mantener', place: 'barra', last: Array(3).fill({ reps: 12, weight_kg: 40, rir: 3 }), holdProgress: false }).weight_kg).toBe(42.5);
  });
  it('una serie incompleta: repite reps y peso', () => {
    const last = [{ reps: 10, weight_kg: 8, rir: 2 }, { reps: 10, weight_kg: 8, rir: 2 }, { reps: 7, weight_kg: 8, rir: 0 }];
    expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: false })).toMatchObject({ reps: 10, weight_kg: 8 });
  });
  it('RIR y peso nulos: solo sube reps si todas llegaron al tope; nunca inventa peso', () => {
    const r1 = nextGymPrescription({ goal: 'mantener', place: 'casa', last: Array(3).fill({ reps: 10, weight_kg: null, rir: null }), holdProgress: false });
    expect(r1).toMatchObject({ reps: 10, weight_kg: null });
    const r2 = nextGymPrescription({ goal: 'mantener', place: 'casa', last: Array(3).fill({ reps: 12, weight_kg: null, rir: null }), holdProgress: false });
    expect(r2).toMatchObject({ reps: 13, weight_kg: null }); // peso corporal: sigue subiendo reps
  });
  it('holdProgress repite lo último', () => {
    const last = Array(3).fill({ reps: 12, weight_kg: 8, rir: 3 });
    expect(nextGymPrescription({ goal: 'mantener', place: 'mancuernas', last, holdProgress: true })).toMatchObject({ reps: 12, weight_kg: 8 });
  });
  it('caminata: +10 % sobre el promedio de las últimas, tope en minutos del día, redondeo a 5', () => {
    expect(nextWalkMinutes({ goal: 'perder', dayMinutes: 60, lastWalks: [{ duration_min: 40, rpe: 4 }, { duration_min: 40, rpe: null }], holdProgress: false }).minutes).toBe(45);
    expect(nextWalkMinutes({ goal: 'perder', dayMinutes: 45, lastWalks: [{ duration_min: 45, rpe: 4 }], holdProgress: false }).minutes).toBe(45);
  });
  it('natación: 1.05 si la última se completó con RPE ≤ objetivo; 1 si no hay datos o RPE alto', () => {
    expect(swimVolumeFactor({ last: { distance_m: 1500, rpe: 5, target_rpe: 6 }, holdProgress: false })).toBe(1.05);
    expect(swimVolumeFactor({ last: { distance_m: 1500, rpe: 8, target_rpe: 6 }, holdProgress: false })).toBe(1);
    expect(swimVolumeFactor({ last: null, holdProgress: false })).toBe(1);
  });
  ```
- [ ] **Step 2: Run** `npx vitest run test/shared/progression.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Incrementos: `barra` 2.5 kg; `mancuernas`/`kettlebell` 2 kg; otros lugares sin peso. Peso corporal (`casa`, `ligas`, `pelota`) sube reps sin tope del rango (máx. 25). Sin historial de caminata: `perder` 40, `mantener`/`recomposicion` 30, `ganar`/`rendimiento` 20, siempre ≤ `dayMinutes`. Paso: `perder` ligero, `ganar`/`rendimiento` suave, resto ligero; `rapido` solo si las dos últimas tuvieron RPE ≤ 4.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): reglas de progresión por objetivo`

---

### Task 4: Plantillas con filtro por equipo y duración flexible

**Files:**
- Modify: `src/shared/workout-templates.ts` (`SuggestPrefs`, `SuggestedWorkout`, `SuggestedGymExercise`, `isExerciseAllowed`, `resolveGymTemplate`, `filterGymTemplates`)
- Test: `test/shared/workout-templates.test.ts` (ampliar y ajustar los tests existentes de `place`)

**Interfaces:**
- Consumes: `allowedPlaces` (Task 1) — el llamador pasa el `Set`.
- Produces:
  - `SuggestPrefs.duration_min: number` (15–120); nuevo `SuggestPrefs.allowedPlaces?: Set<string>`. Si `allowedPlaces` viene, manda sobre `place`.
  - `SuggestedWorkout.kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach'`; nuevos campos opcionales `walk?: { minutes: number; distance_km: number; pace: 'suave'|'ligero'|'rapido' }`, `coach?: { activity: 'natacion'|'gimnasio'; focus_es: string }`, `tomorrow_note?: string`, `activity?: 'natacion'|'gimnasio'|'casa'|'caminata'`.
  - `SuggestedGymExercise` suma `weight_kg?: number | null`, `progression_note?: string | null`, `place?: string | null`.
  - `isExerciseAllowed(ex, constraints, place, allowCasaFallback, allowed?: Set<string>)`: con `allowed`, permitido solo si `allowed.has(ex.place ?? 'casa')`.

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('con allowedPlaces {casa, ligas} no aparece ningún ejercicio de mancuernas ni barra', () => {
    const opts = filterGymTemplates(noConstraints, { mode: 'gym', duration_min: 45, allowedPlaces: new Set(['casa', 'ligas']) }, catalog);
    const places = opts.flatMap((o) => o.resolved.gym_exercises!.map((e) => catalogById.get(e.exercise_id)!.place));
    expect(places.every((p) => p === 'casa' || p === 'ligas')).toBe(true);
  });
  it('duración 90 suma una serie y 15 deja mínimo 2 series', () => { /* resolveGymTemplate con durationMin 90 y 15 */ });
  it('scaleSwimTemplate con equipo sin aletas no deja aletas en ningún bloque', () => {
    const s = scaleSwimTemplate(SWIM_TEMPLATES[0], { poolLengthM: 25, durationMin: 45, constraints: noConstraints, medianSwimM: 1500, equipment: ['paletas', 'pull_buoy', 'snorkel', 'tabla'] });
    expect(s.swim_blocks!.some((b) => b.equipment.includes('aletas'))).toBe(false);
  });
  ```
  `catalog` sale de un arreglo fijo en el test con `place` de la migración 0011.
- [ ] **Step 2: Run** `npx vitest run test/shared/workout-templates.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Escalado de series por duración: `≤30` → −1 (mín. 2), `≥60` → +1 (máx. 5), `≥90` → +1 y un ejercicio más del catálogo permitido si la plantilla tiene huecos. Agregar `'tabla'` a la lista de equipo de natación del worker (`SWIM_EQUIPMENT` en `suggest.ts`) y al esquema de la IA.
- [ ] **Step 4: Run** `npx vitest run test/shared` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): filtro por equipo permitido y duración flexible`

---

### Task 5: Caminata, enfoque con entrenador y nota de mañana

**Files:**
- Create: `src/shared/day-builders.ts`, `test/shared/day-builders.test.ts`

**Interfaces:**
- Consumes: `DayPlanEntry`, `Activity` (Task 1); `nextWalkMinutes`, `Goal` (Task 3); `SuggestedWorkout` (Task 4); `ReadinessSummary`, `DerivedConstraints` (`src/shared/readiness.ts`).
- Produces:
  ```ts
  export function buildWalkSuggestion(args: { goal: Goal; dayMinutes: number; lastWalks: { duration_min: number; rpe: number | null }[]; constraints: DerivedConstraints }): SuggestedWorkout; // kind 'walk', template_id 'walk_auto'
  export function buildCoachFocus(args: { activity: 'natacion' | 'gimnasio'; minutes: number; readiness: ReadinessSummary; constraints: DerivedConstraints }): SuggestedWorkout; // kind 'coach', template_id 'coach_focus'
  export function tomorrowNote(tomorrow: DayPlanEntry, todayActivity: DayActivity): string | null;
  export function availableModes(activities: Activity[]): ('natacion'|'gimnasio'|'casa'|'caminata'|'descanso')[];
  ```

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('caminata: distancia = minutos × 5 km/h ligero (4 suave, 6 rápido), 1 decimal', () => {
    const w = buildWalkSuggestion({ goal: 'perder', dayMinutes: 60, lastWalks: [], constraints: none });
    expect(w).toMatchObject({ kind: 'walk', walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' } });
  });
  it('enfoque con entrenador según estado', () => {
    expect(buildCoachFocus({ activity: 'natacion', minutes: 60, readiness: ok, constraints: { ...none, codes: ['sin_paletas'] } }).coach!.focus_es).toBe('Hoy cuida el hombro: avísale a tu entrenador.');
    expect(buildCoachFocus({ activity: 'natacion', minutes: 60, readiness: ok, constraints: { ...none, codes: ['solo_recuperacion'] } }).coach!.focus_es).toBe('Hoy suave: pide una sesión ligera.');
    expect(buildCoachFocus({ activity: 'gimnasio', minutes: 60, readiness: ok, constraints: none }).coach!.focus_es).toBe('Hoy puedes apretar.');
  });
  it('mañana natación y hoy casa/gimnasio → nota de cuidar hombro y espalda', () => {
    expect(tomorrowNote({ activity: 'natacion', minutes: 60, coach: true }, 'casa')).toBe('Mañana nadas: hoy mejor piernas y core.');
    expect(tomorrowNote({ activity: 'descanso', minutes: 30, coach: false }, 'casa')).toBeNull();
  });
  it('availableModes solo ofrece lo marcado más descanso', () => {
    expect(availableModes(['caminata', 'casa'])).toEqual(['casa', 'caminata', 'descanso']);
  });
  ```
- [ ] **Step 2: Run** `npx vitest run test/shared/day-builders.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** `buildWalkSuggestion` usa `nextWalkMinutes` con `holdProgress = constraints.volume_factor < 0.85 || codes.includes('solo_recuperacion')`; con `sin_impacto_pierna` fuerza `pace: 'suave'`. Orden de `availableModes`: natacion, gimnasio, casa, caminata, descanso.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): caminata, enfoque con entrenador y nota de mañana`

---

### Task 6: Sugerencias guiadas por el perfil (worker)

**Files:**
- Modify: `src/worker/suggestions/suggest.ts`, `src/worker/suggestions/routes.ts`
- Test: `test/worker/suggestions-profile.test.ts` (nuevo)

**Interfaces:**
- Consumes: `loadTrainingProfile` (Task 2); `planForDate`, `allowedPlaces`, `TrainingProfile` (Task 1); `nextGymPrescription`, `swimVolumeFactor`, `GOAL_RANGES` (Task 3); `allowedPlaces` en prefs y tipos nuevos (Task 4); `buildWalkSuggestion`, `buildCoachFocus`, `tomorrowNote` (Task 5).
- Produces:
  - `suggestWorkoutInput`: `mode: z.enum(['auto','swim','gym','casa','walk','rest'])`; `duration_min: z.number().int().min(15).max(120).multipleOf(15).optional()` (sin valor → minutos del día o 45).
  - `SuggestionContext` suma `training: TrainingProfile | null`, `today_plan: DayPlanEntry | null`, `tomorrow_plan: DayPlanEntry | null`, `gym_history: Map<string, LoggedSet[]>` (últimas series por ejercicio, del último entreno donde apareció), `walk_history`, `last_swim`.
  - Respuestas de `GET/POST /api/suggestions/workout` suman `today_plan` y `training_configured: boolean`.

- [ ] **Step 1: Write the failing tests** (llaman `generateWorkoutSuggestion` con un `provider` falso que lanza error, para forzar el camino determinista; fecha `2026-12-07` = lunes)

  ```ts
  it('lunes de natación con entrenador → kind coach, sin bloques', async () => { /* week[0] = natacion/60/coach:true */ });
  it('lunes de caminata → kind walk con minutos ≤ minutos del día', async () => {});
  it('lunes de casa con solo ligas → todos los ejercicios con place casa o ligas, y tomorrow_note si martes es natación', async () => {});
  it('lunes de natación sin entrenador y sin aletas en el perfil → ningún bloque con aletas', async () => {});
  it('gimnasio con historial 3×12 @ 8 kg RIR 3 en ex_press_inclinado → weight_kg 10 y progression_note', async () => {
    // si el ejercicio no sale en la plantilla elegida, el test fija exclude/plantilla para que salga
  });
  it('sin perfil de entrenamiento se comporta como antes (mode auto → swim/gym/rest por chooseAutoKind)', async () => {});
  it('GET regenera si la sugerencia del día no está aceptada y el perfil es más nuevo; no si está aceptada', async () => {});
  ```
- [ ] **Step 2: Run** `npx vitest run test/worker/suggestions-profile.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** en este orden dentro de `generateWorkoutSuggestion`:
  1. Cargar contexto; si `training` y `mode === 'auto'`: tipo = `chooseAutoKind` si devuelve `'rest'` por estado; si no, `today_plan.activity` (`natacion→swim`, `gimnasio→gym`, `casa→casa`, `caminata→walk`, `descanso→rest`).
  2. `today_plan.coach` y tipo swim/gym → `buildCoachFocus` (sin IA).
  3. `walk` → `buildWalkSuggestion` (sin IA).
  4. swim: `equipment = training.equipment.natacion`; volumen escalado por `swimVolumeFactor` (multiplicar `medianSwimM`).
  5. gym/casa: `allowedPlaces(training, 'gimnasio'|'casa')`; la IA sigue igual pero `allowed_exercises` ya filtrado; después de la IA o del determinista, cada ejercicio pasa por `nextGymPrescription` (sobrescribe sets/reps/rir/rest/weight/nota) con `holdProgress` igual que Task 5.
  6. `tomorrow_note = tomorrowNote(tomorrow_plan, today_plan.activity)` si hay perfil.
  7. Guardar `activity` en el `SuggestedWorkout`.
  - En `getTodayWorkoutSuggestion`: si hay perfil, la última sugerencia del día tiene `accepted !== 1` y `training.updated_at > created_at`, llama `generateWorkoutSuggestion` y devuelve esa.
  - `historial gym`: `SELECT gs.exercise_id, gs.reps, gs.weight_kg, gs.rir, w.local_date FROM gym_sets gs JOIN workouts w … WHERE w.local_date < ? ORDER BY w.local_date DESC` agrupado en memoria tomando solo la fecha más reciente por ejercicio (ventana 56 días).
- [ ] **Step 4: Run** `npx vitest run test/worker` — Expected: PASS (incluye las pruebas previas de sugerencias y screenshots).
- [ ] **Step 5: Commit** `feat(worker): sugerencias según horario, equipo y progresión`

---

### Task 7: Formulario, bienvenida y sección en Perfil (web)

**Files:**
- Create: `src/web/training-profile.ts`, `src/web/components/TrainingProfileForm.tsx`, `src/web/screens/Bienvenida.tsx`, `test/web/bienvenida.test.tsx`
- Modify: `src/web/app.tsx` (ruta `/bienvenida`), `src/web/screens/Perfil.tsx` (sección "Entrenamiento"), `src/web/screens/Hoy.tsx` (redirección), `test/web/perfil.test.tsx`

**Interfaces:**
- Consumes: API de Task 2; `TrainingProfile`, `POOL_EQUIPMENT`, `GYM_EQUIPMENT`, `HOME_EQUIPMENT`, `defaultTrainingProfile` (Task 1); `availableModes` (Task 5).
- Produces:
  ```ts
  // src/web/training-profile.ts
  export const TP_CACHE_KEY = 'brazada.training_profile';
  export async function fetchTrainingProfile(): Promise<TrainingProfile | null>; // red → guarda en caché; sin red → caché
  export function cachedTrainingProfile(): TrainingProfile | null;
  export async function saveTrainingProfile(p: Omit<TrainingProfile,'updated_at'>): Promise<TrainingProfile>;
  export async function removeEquipmentRemote(place: 'natacion'|'gimnasio'|'casa', item: string): Promise<TrainingProfile>;
  // TrainingProfileForm.tsx
  export function TrainingProfileForm(props: { value: Omit<TrainingProfile,'updated_at'>; onChange: (v: Omit<TrainingProfile,'updated_at'>) => void; step?: 1 | 2 | 3 }): JSX.Element; // sin step = completo
  export function Bienvenida(props: { onDone: () => void }): JSX.Element;
  ```

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('paso 1 → marcar Caminata y En casa; paso 2 pregunta equipo de casa; paso 3 semana; Guardar envía PUT con onboarding_state done', async () => {
    // chips con etiquetas: 'Natación', 'Gimnasio', 'En casa', 'Caminata'
    // paso 2 chips: 'Ligas', 'Mancuernas', 'Kettlebell', 'Pelota', 'Tapete', 'Nada, solo mi cuerpo'
    // paso 3: por día un select con solo 'En casa', 'Caminata', 'Descanso' y un select de minutos 15…120
    // espera apiJson('/api/training-profile', { method: 'PUT', body: … onboarding_state:'done' … })
  });
  it('sin casa marcada, se salta el paso 2', async () => {});
  it('con natación marcada aparece "Suponemos que tu alberca tiene aletas, paletas, pull buoy, snorkel y tabla. ¿Falta algo?" y al tocarlo muestra chips marcados', async () => {});
  it('el toggle "Con entrenador" solo aparece en días de natación o gimnasio', async () => {});
  it('"Saltar por ahora" envía onboarding_state skipped y llama onDone', async () => {});
  it('Perfil muestra la sección Entrenamiento y avisa "Tu semana no tiene ningún día de descanso" cuando no hay descanso', async () => {});
  it('Hoy redirige a /bienvenida cuando el perfil está pending', async () => {});
  ```
- [ ] **Step 2: Run** `npx vitest run test/web/bienvenida.test.tsx test/web/perfil.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** "Nada, solo mi cuerpo" deja `casa: []` y desmarca los demás. Bienvenida: encabezado "Paso N de M" (M = 2 si no hay casa), botones "Siguiente", "Atrás", "Guardar" y enlace "Saltar por ahora" visible en todos los pasos. Hoy: redirige solo si `fetchTrainingProfile()` responde `onboarding_state === 'pending'` (sin red no redirige).
- [ ] **Step 4: Run** `npx vitest run test/web` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): bienvenida y sección de entrenamiento en Perfil`

---

### Task 8: Pantalla de sugerencia con el perfil (web)

**Files:**
- Modify: `src/web/screens/SugerenciaEntreno.tsx`
- Test: `test/web/sugerencia-entreno.test.tsx`

**Interfaces:**
- Consumes: respuesta ampliada de Task 6 (`training_configured`, `today_plan`, `workout.kind` `walk|coach`, `walk`, `coach`, `tomorrow_note`, `weight_kg`, `progression_note`, `place`); `removeEquipmentRemote`, `cachedTrainingProfile` (Task 7); `availableModes` (Task 5).

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('con training_configured oculta los chips de equipo y lugar y ofrece solo las actividades del perfil', async () => {});
  it('kind walk muestra "40 min · ≈3.3 km · paso ligero"', async () => {});
  it('kind coach muestra el enfoque y un botón "Registrar entreno" a /entreno/nuevo', async () => {});
  it('ejercicio con weight_kg y progression_note muestra "10 kg" y la nota', async () => {});
  it('"No tengo esto" en el bloque con aletas llama removeEquipmentRemote(natacion, aletas) y pide una sugerencia nueva', async () => {});
  it('muestra tomorrow_note cuando viene', async () => {});
  it('sin training_configured se ve igual que antes (chips visibles)', async () => {});
  ```
- [ ] **Step 2: Run** `npx vitest run test/web/sugerencia-entreno.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** Selector de duración: chips 15–120 en pasos de 15, preseleccionado con `today_plan.minutes`. "No tengo esto" se muestra por cada equipo de un bloque de natación (lugar `natacion`) y por ejercicio con `place` distinto de `casa` (lugar = actividad de la sugerencia, `gimnasio` o `casa`); tras quitarlo, `POST /api/suggestions/workout` con los mismos prefs.
- [ ] **Step 4: Run** `npx vitest run test/web` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): sugerencia según perfil, caminata, entrenador y "No tengo esto"`

---

### Task 9: Plan del día en Hoy y actividad "En casa" en Nuevo entreno

**Files:**
- Modify: `src/web/screens/Hoy.tsx`, `src/web/screens/NuevoEntreno.tsx:17,28`, `src/shared/workout-metrics.ts:28` (etiqueta `casa: 'En casa'`)
- Test: `test/web/hoy.test.tsx`, `test/web/entreno.test.tsx`

**Interfaces:**
- Consumes: `cachedTrainingProfile`, `fetchTrainingProfile` (Task 7); `planForDate` (Task 1).

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('Hoy muestra "Hoy: natación · con entrenador · 60 min" según el horario', async () => {});
  it('Hoy muestra "Hoy: descanso" y nada de alberca para un usuario solo de caminata y casa en día de descanso', async () => {});
  it('Hoy marca el plan como hecho si hay un entreno de esa actividad en el día', async () => {});
  it('Nuevo entreno permite elegir "En casa" y guarda activity casa con kind gym', async () => {});
  ```
- [ ] **Step 2: Run** `npx vitest run test/web/hoy.test.tsx test/web/entreno.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** Hecho = existe un workout del día con `activity` igual (`natacion`↔`natacion`, `gimnasio`↔`fuerza`, `casa`↔`casa`, `caminata`↔`caminata`). En Nuevo entreno, "En casa" usa el mismo formulario de ejercicios que gimnasio (`kind: 'gym'`, `activity: 'casa'`); "Ejercicios" sigue guardando `activity: 'fuerza'`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS completo.
- [ ] **Step 5: Commit** `feat(web): plan del día en Hoy y entreno en casa`
