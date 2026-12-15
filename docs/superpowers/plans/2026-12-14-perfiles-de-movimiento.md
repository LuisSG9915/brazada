# Perfiles de movimiento — Plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan checkbox (`- [ ]`).

**Meta:** que la app sirva a cualquier persona (sedentaria, de gimnasio u otro deporte) con un núcleo común y tres perfiles que solo cambian defaults.

**Arquitectura:** `movement_profile` vive en `profiles` (sincroniza offline como `detail_mode`). Una función pura `movementDefaults()` en `src/shared/movement-profile.ts` decide meta diaria, inicio y vocabulario; las pantallas solo la consumen. `Activity` crece con deportes genéricos (`carrera`, `bici`, `futbol`) que se sugieren con una plantilla determinista, sin LLM.

**Stack:** Preact + Dexie (web), Hono + D1 (Worker), zod compartido en `src/shared`, vitest.

**Spec (acordada en conversación, 2026-12-14):**
- Núcleo común para todos: comida, sueño/energía, movimiento del día, progreso semanal.
- Perfil por una sola pregunta inicial "¿Cómo te mueves hoy?": `sedentario` | `gym` | `deporte`.
- Defaults por perfil: sedentario → meta de pasos/minutos activos, inicio de hábito; gym → sesiones por semana y rutina; deporte → sesiones por semana y próxima sesión.
- Detalle técnico oculto por defecto para todos (visible al tocar con modo detalle). Jerga (Hooper, RPE, SWOLF) solo en modo detalle.
- Perfil no es jaula: si registra otra actividad, se sugiere cambio (nunca automático, nunca baja de nivel).
- "Otro deporte" genérico por plantilla (nombre, minutos, intensidad).
- Fuera de alcance de este plan: catálogo mexicano, rangos de kcal, validación con usuarios.

## Restricciones globales

- Orden de despliegue: migración D1 → worker → web. Un worker con la columna nueva antes de la migración rompe cada push de perfil (`upsertRow`, `src/worker/sync/apply.ts:146`).
- `movement_profile` es nullable. Null = inferir con `inferMovementProfile(activities)`. Sin backfill SQL.
- Valores exactos: `MovementProfile = 'sedentario' | 'gym' | 'deporte'`; nuevas `Activity`: `'carrera' | 'bici' | 'futbol'`; nueva `workouts.activity`: `'futbol'`.
- Metas por defecto: sedentario `steps: 6000`, `active_min: 20` por día; gym y deporte `sessions_week: 3`.
- No se cambia `detail_mode`: sigue apagado por defecto para todos los perfiles (evita reencender a quien lo apagó, `src/web/detail-mode.ts:16`).
- Textos nuevos sin "RPE", "Hooper", "SWOLF", "ACWR" fuera de bloques condicionados por `isDetailMode()`. Intensidad se dice "qué tan pesado, del 1 al 10".
- No forzar onboarding a usuarios existentes: el redirect de `src/web/screens/Hoy.tsx:206` sigue actuando solo con `onboarding_state === 'pending'`.

## Foco de revisión

1. Usuario existente con `movement_profile` null y `activities` vacías → se infiere `sedentario`, ve meta de pasos, nada se rompe. Test en Tarea 2 y Tarea 7.
2. Cliente viejo empuja `profile` sin `movement_profile` → el servidor conserva el valor (`KEEP_IF_NULL`). Test en Tarea 1.
3. Sedentario sin Health Connect (`steps` null) → la tarjeta usa minutos activos de los entrenos del día, no muestra "0 pasos". Test en Tarea 7.
4. Semana con `futbol` en un día y `futbol` fuera de `activities` → `planForDate` devuelve descanso (regla actual). Test en Tarea 3.
5. Día de deporte con estado malo (`constraints.rpe_max` bajo) → la sugerencia respeta el tope. Test en Tarea 4.

---

### Tarea 1: Persistir `movement_profile`

**Archivos:**
- Crear: `migrations/0022_movement_profile.sql`
- Modificar: `src/shared/entities.ts:202` (schema de profile), `src/worker/sync/apply.ts:128`, `src/web/db/preferences.ts`
- Test: `test/shared/entities.test.ts`, crear `test/worker/movement-profile.test.ts`

**Interfaces:**
- Produce: columna `profiles.movement_profile TEXT` nullable; campo `movement_profile?: 'sedentario'|'gym'|'deporte'|null` en el schema `profile`; `getMovementProfile(): MovementProfile | null` y `cacheMovementProfile(mp: MovementProfile | null): void` en `src/web/db/preferences.ts` (caché localStorage `brazada.movement_profile`).

- [ ] **Paso 1: tests que fallan**
  - `entities.test.ts`: `profile` acepta `movement_profile: 'gym'`, rechaza `'atleta'`, acepta ausencia.
  - `movement-profile.test.ts` (patrón de `test/worker/ola3-datos.test.ts`): push profile con `movement_profile:'deporte'`, luego push sin el campo → la fila conserva `'deporte'`.
- [ ] **Paso 2:** `npx vitest run test/shared/entities.test.ts test/worker/movement-profile.test.ts` → FAIL.
- [ ] **Paso 3:** migración `ALTER TABLE profiles ADD COLUMN movement_profile TEXT;`; en entities `movement_profile: opt(z.enum(['sedentario','gym','deporte']))`; añadir `'movement_profile'` a `KEEP_IF_NULL.profile`; en `hydratePreferences` cachear si es string (sin subir nada local).
- [ ] **Paso 4:** mismos tests → PASS. `npm test` completo → PASS.
- [ ] **Paso 5:** commit `feat: columna movement_profile en perfil con sync offline`.

### Tarea 2: Defaults por perfil (función pura)

**Archivos:**
- Crear: `src/shared/movement-profile.ts`
- Test: crear `test/shared/movement-profile.test.ts`

**Interfaces:**
- Consume: `Activity` de `src/shared/training-profile.ts` (ya ampliado o no; la función trata cualquier string desconocido como deporte).
- Produce:
```ts
export type MovementProfile = 'sedentario' | 'gym' | 'deporte';
export type DailyGoal =
  | { kind: 'steps'; steps: number; active_min: number }
  | { kind: 'sessions_week'; sessions: number };
export type MovementDefaults = { goal: DailyGoal; home: 'habito' | 'plan' };
export const MOVEMENT_PROFILES: readonly MovementProfile[];
export function inferMovementProfile(activities: readonly string[]): MovementProfile;
export function movementDefaults(mp: MovementProfile | null, activities: readonly string[]): MovementDefaults;
export function suggestProfileChange(mp: MovementProfile, recentWorkoutActivities: readonly string[]): MovementProfile | null;
```

- [ ] **Paso 1: tests que fallan**
  - `inferMovementProfile([])` y `(['caminata'])` → `'sedentario'`; `(['gimnasio'])`, `(['casa','caminata'])` → `'gym'`; `(['natacion'])`, `(['gimnasio','carrera'])` → `'deporte'`.
  - `movementDefaults('sedentario', [])` → `{ goal: { kind:'steps', steps:6000, active_min:20 }, home:'habito' }`; `('gym', …)` y `('deporte', …)` → `{ goal:{ kind:'sessions_week', sessions:3 }, home:'plan' }`; `(null, ['natacion'])` igual a `('deporte', …)`.
  - `suggestProfileChange('sedentario', ['fuerza','casa'])` → `'gym'`; `('sedentario', ['carrera','futbol'])` → `'deporte'`; `('sedentario', ['fuerza'])` → `null` (umbral 2 en la ventana dada); `('deporte', ['caminata','caminata'])` → `null` (nunca baja); `('gym', ['carrera','bici'])` → `'deporte'`.
- [ ] **Paso 2:** `npx vitest run test/shared/movement-profile.test.ts` → FAIL.
- [ ] **Paso 3:** implementar. Fuerza = `gimnasio|casa|fuerza`; ligero = `caminata`; todo lo demás = deporte. Orden de nivel `sedentario < gym < deporte`; sugerir solo si sube y hay ≥2 entrenos de esa categoría.
- [ ] **Paso 4:** → PASS.
- [ ] **Paso 5:** commit `feat: defaults por perfil de movimiento`.

### Tarea 3: Deportes genéricos en `Activity`

**Archivos:**
- Modificar: `src/shared/training-profile.ts:3,19`, `src/shared/entities.ts:111`, `src/shared/targets.ts:19-22,145-146`, `src/worker/day/summary.ts:76-80`, `src/web/screens/Hoy.tsx:56-57`, `src/web/screens/CerrarDia.tsx:31`, `src/shared/day-builders.ts:74-76`, `src/web/components/TrainingProfileForm.tsx:11`, `src/web/screens/SugerenciaEntreno.tsx:75,82`, `src/worker/suggestions/suggest.ts:678,686`
- Test: `test/shared/training-profile.test.ts`, `test/shared/targets.test.ts`

**Interfaces:**
- Produce: `Activity = 'natacion'|'gimnasio'|'casa'|'caminata'|'carrera'|'bici'|'futbol'`; `SPORT_ACTIVITIES = ['carrera','bici','futbol'] as const`; `workouts.activity` acepta `'futbol'`. Para los deportes, `PLAN_WORKOUT` es identidad.

- [ ] **Paso 1: tests que fallan**
  - `trainingProfileInput` acepta `activities:['futbol']` y día `{activity:'futbol', minutes:60, coach:false}`; rechaza `coach:true` en `futbol`.
  - `planForDate` con día `'carrera'` y `activities` sin `'carrera'` → `descanso`.
  - `otherMet(5, 'futbol')` → `7.0`; `otherMet(8,'futbol')` → `10.0`; `otherMet(3,'futbol')` → `5.0`.
  - En `targets.test.ts`: plan `{activity:'carrera', minutes:30}` proyecta kcal con `activity:'carrera'` (mayor que el mismo plan como caminata).
- [ ] **Paso 2:** `npx vitest run test/shared/training-profile.test.ts test/shared/targets.test.ts` → FAIL.
- [ ] **Paso 3:** ampliar enums; `otherMet` rama `futbol` (5.0/7.0/10.0 con los mismos cortes de RPE); en `targets.ts:145` usar `activity: plan.activity`; añadir etiquetas (`carrera` "correr", `bici` "bici", `futbol` "fútbol") en cada mapa listado; `npx tsc --noEmit` debe quedar limpio.
- [ ] **Paso 4:** tests → PASS; `npm test` → PASS.
- [ ] **Paso 5:** commit `feat: correr, bici y fútbol como actividades del perfil`.

### Tarea 4: Sugerencia para deporte genérico

**Archivos:**
- Modificar: `src/shared/day-builders.ts` (junto a `buildWalk`, l.20-34), `src/worker/suggestions/suggest.ts:676,1014-1020`
- Test: `test/shared/day-builders.test.ts`

**Interfaces:**
- Consume: `SPORT_ACTIVITIES` (Tarea 3).
- Produce: `buildSport(activity: 'carrera'|'bici'|'futbol', minutes: number, rpeMax: number | null): SportSuggestion` con `SportSuggestion = { kind: 'sport'; activity: string; minutes: number; intensity: 'suave'|'media'|'fuerte'; rpe: number; text: string }`; `TargetKind` incluye `'sport'`.

- [ ] **Paso 1: tests que fallan**
  - `buildSport('carrera', 45, null)` → `minutes:45`, `rpe:6`, `intensity:'media'`.
  - `buildSport('futbol', 60, 4)` → `rpe:4`, `intensity:'suave'`.
  - `text` no contiene `'RPE'`.
- [ ] **Paso 2:** `npx vitest run test/shared/day-builders.test.ts` → FAIL.
- [ ] **Paso 3:** implementar (rpe base 6, tope `rpeMax`; ≤4 suave, 5–6 media, ≥7 fuerte). En `suggest.ts`, día de plan con actividad en `SPORT_ACTIVITIES` → `TargetKind 'sport'` → `buildSport`, sin llamar al LLM.
- [ ] **Paso 4:** → PASS; `npm test` → PASS.
- [ ] **Paso 5:** commit `feat: sugerencia determinista para deportes`.

### Tarea 5: Pasos y minutos activos en el resumen del día

**Archivos:**
- Modificar: `src/worker/day/summary.ts:10` (tipo) y `:95` (consulta)
- Test: `test/worker/day-summary.test.ts`

**Interfaces:**
- Produce: `DaySummary.steps: number | null` (de `daily_steps`); `DaySummary.active_min: number` (suma de `duration_min` de workouts no borrados del día); `DaySummary.sessions_week: number` (workouts lunes–domingo de la semana de `date`).

- [ ] **Paso 1: tests que fallan:** con fila `daily_steps` 7200 → `steps:7200`; sin fila → `null`; dos workouts 20 y 15 min → `active_min:35`; tres workouts en la semana, uno la semana anterior → `sessions_week:3`.
- [ ] **Paso 2:** `npx vitest run test/worker/day-summary.test.ts` → FAIL.
- [ ] **Paso 3:** implementar con consultas acotadas por `user_id` (usar `src/worker/db/scoped.ts`).
- [ ] **Paso 4:** → PASS.
- [ ] **Paso 5:** commit `feat: pasos, minutos activos y sesiones de la semana en el resumen del día`.

### Tarea 6: Pregunta "¿Cómo te mueves hoy?" en bienvenida

**Archivos:**
- Modificar: `src/web/screens/Bienvenida.tsx` (paso nuevo antes del objetivo, l.57-58; barra a 4 pasos, l.97-98; `save('profile')` l.70), `src/web/screens/BienvenidaSemana.tsx`
- Test: `test/web/bienvenida.test.tsx`

**Interfaces:**
- Consume: `MovementProfile`, `MOVEMENT_PROFILES` (Tarea 2); `cacheMovementProfile` (Tarea 1).
- Produce: `profile.movement_profile` guardado offline en el mismo `save('profile')`.

Opciones (copy fijo): `sedentario` "Me muevo poco (caminar, casa, oficina)"; `gym` "Voy al gimnasio o entreno en casa"; `deporte` "Hago un deporte (nadar, correr, bici, fútbol…)".

- [ ] **Paso 1: tests que fallan:** el paso 1 muestra las 3 opciones; sin elegir, "Siguiente" muestra "Elige una opción."; al terminar, el perfil local tiene `movement_profile` elegido; `BienvenidaSemana` con `gym` precarga lun/mié/vie `gimnasio` 60 min; con `sedentario` precarga lun–vie `caminata` 30 min.
- [ ] **Paso 2:** `npx vitest run test/web/bienvenida.test.tsx` → FAIL.
- [ ] **Paso 3:** implementar. Con `deporte`, `BienvenidaSemana` no precarga días: muestra los chips de actividad incluyendo los deportes nuevos.
- [ ] **Paso 4:** → PASS.
- [ ] **Paso 5:** commit `feat: bienvenida pregunta cómo se mueve la persona`.

### Tarea 7: Meta de movimiento en Hoy

**Archivos:**
- Crear: `src/web/components/MovementGoalCard.tsx`
- Modificar: `src/web/screens/Hoy.tsx` (insertar arriba de `NextStepCard`, l.432; mensaje por defecto de la mascota en l.290 no debe hablar de nadar para `sedentario`)
- Test: `test/web/hoy.test.tsx`

**Interfaces:**
- Consume: `movementDefaults` (Tarea 2), `getMovementProfile` (Tarea 1), `DaySummary.steps/active_min/sessions_week` (Tarea 5).
- Produce: `MovementGoalCard({ goal, steps, activeMin, sessionsWeek }: { goal: DailyGoal; steps: number | null; activeMin: number; sessionsWeek: number })`.

Copy: pasos → "`7 200` de `6 000` pasos"; sin pasos → "`15` de `20` min activos"; sesiones → "`2` de `3` entrenos esta semana".

- [ ] **Paso 1: tests que fallan:** usuario sin `movement_profile` ni actividades → ve tarjeta de pasos; `steps:null` y `active_min:15` → "15 de 20 min activos" y no aparece "0 pasos"; perfil `gym` con `sessions_week:2` → "2 de 3 entrenos esta semana"; la línea de plan existente sigue apareciendo para perfiles con actividades.
- [ ] **Paso 2:** `npx vitest run test/web/hoy.test.tsx` → FAIL.
- [ ] **Paso 3:** implementar con `movementDefaults(getMovementProfile(), tp?.activities ?? [])`.
- [ ] **Paso 4:** → PASS.
- [ ] **Paso 5:** commit `feat: meta de movimiento por perfil en Hoy`.

### Tarea 8: Cambiar perfil y sugerencia de cambio en Perfil

**Archivos:**
- Modificar: `src/web/screens/Perfil.tsx` (sección Entrenamiento, ~l.273)
- Test: crear `test/web/perfil-movimiento.test.tsx`

**Interfaces:**
- Consume: `suggestProfileChange` (Tarea 2), `patchProfile` y `cacheMovementProfile` (Tarea 1). Ventana de entrenos: últimos 14 días desde Dexie `workouts` (`activity`, no borrados).

Copy del aviso: "Últimamente entrenas más. ¿Cambiamos tu perfil a «Gimnasio» / «Deporte»?" con botones "Sí, cambiar" y "Ahora no" (descartar guarda `brazada.movement_profile_hint_dismissed=<perfil sugerido>` y no vuelve a mostrar esa sugerencia).

- [ ] **Paso 1: tests que fallan:** selector de 3 opciones guarda con `patchProfile({ movement_profile })`; `sedentario` con 2 workouts `fuerza` en 14 días muestra el aviso a `gym`; "Ahora no" lo oculta y no reaparece al recargar; perfil `deporte` nunca muestra aviso.
- [ ] **Paso 2:** `npx vitest run test/web/perfil-movimiento.test.tsx` → FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** → PASS; `npm test` y `npx tsc --noEmit` → limpios.
- [ ] **Paso 5:** commit `feat: elegir perfil de movimiento y sugerencia de cambio`.

---

## Dependencias

Tarea 1 → 6, 7, 8 · Tarea 2 → 6, 7, 8 · Tarea 3 → 4, 6 · Tarea 5 → 7. Tareas 1, 2, 3 y 5 son independientes entre sí.
