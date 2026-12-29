# Bloque 1B: revisión semanal. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la revisión semanal sirva sin comidas, diga qué se planeó y qué se hizo, y proponga un solo ajuste que se aplica con un toque.

**Architecture:** Dos funciones puras deciden todo: una compara la semana planeada con los entrenos y otra elige el ajuste. El teléfono guarda qué tocaba cada día, porque el perfil no tiene historial. Aplicar el ajuste guarda el perfil de entrenamiento por la ruta que ya existe, después de comprobar que nadie lo cambió.

**Tech Stack:** Preact, Dexie (`meta`), Hono, D1. Sin migraciones ni dependencias nuevas.

**Spec:** [Bloque 1B: tu semana](../specs/2026-12-28-bloque-1b-revision-semanal-design.md)

## Global Constraints

- Rama `feat/bloque-1b-revision`, creada desde `main`, que ya incluye el Bloque 1. Commits por ruta, sin push. Se une a `main` al terminar la tarea 7.
- Código, comentarios, pruebas y commits en español. Sin despliegue hasta que Luis lo autorice.
- Con 0 comidas, ningún texto menciona comida, calorías ni proteína.
- «No se hizo» en color neutro. Nada de rojo, racha perdida ni reproche.
- Esfuerzo ausente (`null` o `undefined`) nunca cuenta como fácil.
- Sin dos semanas con copia completa no hay propuesta de ningún tipo.
- El ajuste solo llama a `refreshLocalReminders()`. Nunca a `saveLocalReminders`.
- Cada tarea termina con `npm run check && npm run lint && npm run fmt:check` sin errores, además de sus pruebas.

## Review Focus

1. El domingo, la sesión de ese día aún no se hace: no cuenta como faltante ni dispara «Bajar» (tareas 2 y 3).
2. La persona aplica el ajuste, sale y vuelve el mismo domingo o el lunes: no se propone otra vez ni cambia lo que «tocaba» (tareas 3 y 4).
3. Dos entrenos el mismo día, o uno del reloj repetido a mano: no cumplen dos sesiones ni salen dos veces como hechos (tarea 2).
4. La persona no abre la app varios días: los días sin abrir conservan lo que tocaba (tarea 4).
5. Dos toques seguidos en «Aplicar», o «Deshacer» sin señal: un solo cambio, y el estado dice la verdad (tareas 5 y 6).

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `src/shared/weekly-review.ts` | Textos sin comidas y texto del aviso |
| `src/shared/week-plan.ts` (nuevo) | Comparar planeado con hecho y elegir el ajuste |
| `src/shared/plan.ts` | Exportar la conversión de actividad del perfil a entreno |
| `src/web/week-review-seen.ts` | Qué semana se revisa cada día |
| `src/web/db/week-plan.ts` (nuevo) | Copia de la semana, lectura local, aplicar y deshacer |
| `src/web/components/PlanVsDone.tsx` (nuevo) | Tarjeta de planeado y hecho, y propuesta |
| `src/web/screens/Revision.tsx`, `Hoy.tsx` | Mostrar todo y decidir cuándo sale la tarjeta |
| `src/worker/push/weekly-review.ts` | Aviso y resumen del coach sin comidas |

---

### Task 1: Revisión sin comidas

**Files:** Modify `src/shared/weekly-review.ts`, `src/worker/push/weekly-review.ts`. Test `test/shared/weekly-review.test.ts`, `test/worker/weekly-review.test.ts`.

**Interfaces — Produces:** `WeekReview` gana `empty: boolean` (sin comidas, entrenos ni sueño). `loggedDays === 0` sigue significando «sin comidas».

- [ ] **Step 1: Pruebas compartidas.** Con 0 comidas:
  - 2 entrenos: `highlights` es `['2 entrenos en 2 días']`; `tip` es «Mantuviste tu entreno. Repite el ritmo la próxima semana.»; `next_week_action` es «Repite tus días de entreno de esta semana.»
  - 0 entrenos y sueño de 7 h: `highlights` es `[]`; `tip`, el de agendar un entreno corto que ya existe; `next_week_action`, el de 2 sesiones de 25 minutos.
  - 2 entrenos y sueño de 6 h: `next_week_action`, el de acostarse 30 minutos antes.
  - En todos los casos, `[...highlights, tip, next_week_action].join(' ')` no coincide con `/comida|registra|proteína|calor|kcal|cena/i`.
  - `empty` es `true` solo sin comidas, entrenos ni `avg_sleep_h`.
  - `weekPushBody` con 0 comidas, 2 entrenos y 1500 m: `'2 entrenos · 1500 m. Toca para ver tu revisión.'`. Con comidas, igual que hoy.
- [ ] **Step 2: Pruebas del Worker**, con los ayudantes del archivo: con 1 entreno y 0 comidas, `runWeeklyReview` envía 1; sin nada, 0. `aiWeeklyReview` con 1 entreno y 0 comidas llama una vez al proveedor y su entrada lleva `dias_registrados: null`, `kcal_promedio: null` y `proteina_promedio_g: null`; sin nada, no lo llama.
- [ ] **Step 3:** `npx bun test --isolate test/shared/weekly-review.test.ts` y `npx vitest run test/worker/weekly-review.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implementar. La condición de aviso y coach pasa a `loggedDays === 0 && workouts === 0`; `narrativeData` devuelve también `workouts` y manda `dias_registrados: review.loggedDays || null`.
- [ ] **Step 5:** Repetir. Expected: PASS, sin cambiar las pruebas que ya existían.
- [ ] **Step 6:** Commit `feat(revision): la semana también sirve sin comidas`.

### Task 2: Comparar planeado y hecho

**Files:** Create `src/shared/week-plan.ts`. Modify `src/shared/plan.ts` (exportar `workoutActivityOf(a: Activity): string` en lugar de `PLAN_WORKOUT`). Test `test/shared/week-plan.test.ts`.

**Interfaces — Consumes:** `WeekWorkout`, `countsForWeek` de `training-week.ts`; `DayPlanEntry` de `training-profile.ts`. **Produces:**

```ts
export type PlannedDay = { date: string; entry: DayPlanEntry | null };
export type SessionStatus = 'hecho' | 'movido' | 'otra' | 'falta' | 'pendiente';
export type SessionRow = {
  date: string; entry: DayPlanEntry; status: SessionStatus;
  /** El entreno que la cumplió: otro día si es `movido`, otra actividad si es `otra`. */
  workout: { id: string; date: string; activity: string | null; rpe: number | null } | null;
};
export type PlanVsDone = { rows: SessionRow[]; extras: WeekWorkout[]; done: number; total: number };
export function planVsDone(o: { planned: PlannedDay[]; workouts: WeekWorkout[]; walks: boolean; today: string }): PlanVsDone;
```

- [ ] **Step 1: Pruebas**, semana del 21 al 27 de diciembre de 2026, con gimnasio lunes y viernes, natación miércoles y carrera sábado:
  - Todo en su día: 4 `hecho`, `done: 4`, `total: 4`, sin extras.
  - Natación el jueves: la del miércoles es `movido` con `workout.date` del jueves.
  - Bici el viernes y sin gimnasio: `otra`, y suma a `done`.
  - Gimnasio el martes y nada lunes ni viernes: cumple solo el lunes, el más cercano; el viernes es `falta`.
  - Dos gimnasios el lunes (reloj y a mano): cumplen solo el lunes; el viernes sigue en `falta` y el repetido no sale en `extras`. Dos nataciones el jueves cuentan como una. Al juntar repetidos gana el que tiene esfuerzo.
  - `today` jueves 24: viernes y sábado son `pendiente`. Con `today` igual al sábado y sin carrera: `pendiente`, no `falta`.
  - Caminata del reloj (`source: 'health_connect'`) con `walks: false`: ni cumple ni sale en `extras`. Registrada a mano, sí sale.
  - Entrenos borrados o posteriores a `today`: se ignoran. Días con `entry: null` o descanso: no salen en `rows`.
- [ ] **Step 2:** `npx bun test --isolate test/shared/week-plan.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar. Primero, un solo entreno por día y actividad. Luego, tres pasadas en las que cada uno se usa una vez: misma actividad y día; misma actividad en otro día que no la tenía planeada, primero el más cercano y en empate el anterior; cualquier otra actividad el mismo día.
- [ ] **Step 4:** Repetir, más `test/shared/plan.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(revision): compara lo planeado con lo hecho`.

### Task 3: Elegir el ajuste

**Files:** Modify `src/shared/week-plan.ts`. Test `test/shared/week-plan.test.ts`.

**Interfaces — Produces:**

```ts
export type WeekAdjustment =
  | { kind: 'mover'; from: number; to: number; entry: DayPlanEntry }
  | { kind: 'bajar'; day: number; entry: DayPlanEntry; before: number; after: number }
  | { kind: 'subir'; day: number; entry: DayPlanEntry; minutes: number }
  | { kind: 'nada' };
/** null: no hay nada que decir (faltan semanas reales, no es domingo ni lunes, o la semana ya cambió). Días: 0 = lunes. */
export function weekAdjustment(o: {
  current: PlanVsDone | null; previous: PlanVsDone | null; // null sin copia completa
  week: DayPlanEntry[]; today: string; canRaise: boolean;
}): WeekAdjustment | null;
/** La semana con el ajuste puesto; no modifica la que recibe. */
export function withAdjustment(week: DayPlanEntry[], a: WeekAdjustment): DayPlanEntry[];
```

- [ ] **Step 1: Pruebas:**
  - **Sin historial:** `current` o `previous` en `null` da `null`, aunque los datos cumplan «Mover», «Bajar» o «Subir».
  - De martes a sábado: `null`.
  - **Mover:** natación del miércoles hecha el jueves en las dos semanas: `{ kind: 'mover', from: 2, to: 3 }`. Solo una semana, o jueves una vez y viernes otra: no. Si el jueves ya no es descanso en `week`: no.
  - **Bajar:** 5 planeadas y 2 `falta` en cada semana: elige el día que faltó en ambas; en empate, el último de la semana. `before: 5`, `after: 4`. Con 1 falta en una de las dos: no. Con 2 planeadas: no.
  - Domingo con la sesión de ese día `pendiente`: no suma como falta. Si el día elegido es el propio domingo: `null`; el lunes sí sale.
  - **Subir:** dos semanas completas de 3 sesiones, esfuerzo 5 y `canRaise: true`: la sesión más corta, con 10 minutos más. Con 85 min queda en 90; con todas en 90: `nada`. Los días con coach no se tocan.
  - **Esfuerzo:** todo en `null`: `nada`. Tres sesiones con esfuerzos `[5, null, null]` en una semana: `nada`. `[5, 6, null]` en ambas: `subir`. `[6, 7, null]` en ambas: `nada`. Un `null` nunca baja el promedio.
  - `canRaise: false`: `nada`.
  - Mover gana a bajar, y bajar a subir.
  - **Semana ya cambiada:** si en `week` la actividad o los minutos del día no son los de `current`, `null`.
  - `withAdjustment`: mover intercambia los dos días; bajar deja `{ activity: 'descanso', minutes, coach: false }`; subir solo cambia `minutes`; `nada` devuelve una semana igual.
- [ ] **Step 2:** `npx bun test --isolate test/shared/week-plan.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar. «Esfuerzo suficiente»: en cada semana, `con_rpe >= 2 && con_rpe * 2 >= cumplidas`. El promedio junta las dos semanas y solo usa los que tienen dato.
- [ ] **Step 4:** Repetir. Expected: PASS.
- [ ] **Step 5:** Commit `feat(revision): propone un solo ajuste para la semana`.

### Task 4: Recordar qué tocaba

**Files:** Create `src/web/db/week-plan.ts`. Modify `src/web/week-review-seen.ts`, `src/web/screens/Hoy.tsx`. Test `test/web/week-plan.test.ts`, `test/web/hoy.test.tsx`.

**Interfaces — Produces:**

```ts
// week-review-seen.ts
/** Último día de la semana que se revisa: el lunes, el domingo anterior; los demás días, `today`. */
export function reviewEnd(today: string): string;
// db/week-plan.ts
export const WEEK_PLANS_KEY = 'training_week_plans'; // Record<fecha, DayPlanEntry | null>
export async function rememberWeekPlans(today: string): Promise<void>; // nunca lanza
export type WeekCheck = {
  monday: string; sunday: string; view: PlanVsDone | null; // null sin semana configurada
  exact: boolean; // copia completa de los 7 días
  adjustment: WeekAdjustment | null;
};
export async function loadWeekCheck(today: string): Promise<WeekCheck>;
export async function weekHasActivity(today: string): Promise<boolean>;
```

- [ ] **Step 1: Pruebas**, con `fake-indexeddb` y el perfil en `localStorage`:
  - `reviewEnd`: domingo 27, el 27; lunes 28, el 27; martes 29, el 29.
  - `rememberWeekPlans` el lunes guarda 14 días. Cambiar el perfil el miércoles y repetir: lunes y martes no cambian; de miércoles en adelante, sí.
  - **Sin abrir la app** de martes a sábado, cambiar el perfil y abrir el domingo: de martes a sábado conservan lo guardado el lunes.
  - Primer uso un miércoles: `exact: false`, la vista usa la semana actual para lunes y martes, y `adjustment` es `null`.
  - Dos semanas completas con natación movida: el domingo 17 de enero de 2027 propone «mover». La misma situación el domingo 10, sin la semana anterior completa: `null`.
  - Sin perfil guardado no escribe nada. Se borran las fechas de hace más de 28 días.
  - Con plan o programa activo: hay `view` y `adjustment` es `null`.
  - `canRaise` es falso en modo suave, con dolor reciente o con `volume_factor < 1` de `loadLocalContext`.
  - `weekHasActivity`: verdadero con solo una comida, un entreno o una noche con `sleep_h`; falso sin nada o con todo borrado. El lunes mira la semana que terminó.
- [ ] **Step 2: Prueba de Hoy:** un domingo con `avg7.kcal: 0` y un entreno local, «Tu resumen semanal está listo» aparece; sin nada, no.
- [ ] **Step 3:** `npx bun test --isolate test/web/week-plan.test.ts test/web/hoy.test.tsx`. Expected: FAIL.
- [ ] **Step 4:** Implementar. Lo que toca cada día sale de `dayEntryOf(trainingForDate(...))`. `Hoy` llama a `rememberWeekPlans(todayLocal())` al montar y cuando termina de leer el perfil; `loadWeekCheck` también la llama antes de leer.
- [ ] **Step 5:** Repetir, más `test/web/training-week.test.tsx`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(revision): recuerda qué tocaba cada día`.

### Task 5: Aplicar y deshacer

**Files:** Modify `src/web/db/week-plan.ts`. Test `test/web/week-adjust.test.ts`.

**Interfaces — Produces:**

```ts
export type ApplyResult = { ok: true; undo: () => Promise<UndoResult> } | { ok: false; reason: 'cambio' | 'sin_red' };
export type UndoResult = 'ok' | 'cambio' | 'sin_red';
export async function applyAdjustment(base: DayPlanEntry[], a: WeekAdjustment, today: string): Promise<ApplyResult>;
export function dismissAdjustment(monday: string): void; // brazada.week_adjust_dismissed
export function adjustmentDismissed(monday: string): boolean;
```

- [ ] **Step 1: Pruebas**, con `/api/training-profile` simulado:
  - Aplicar «mover» manda un solo `PUT` con los dos días cambiados y el resto del perfil del servidor intacto, incluidas las actividades y el equipo.
  - Si el servidor trae distinto alguno de los días del ajuste: `{ ok: false, reason: 'cambio' }` y ningún `PUT`. Si cambió otro día, se aplica y ese otro se conserva.
  - Sin red al leer o al guardar: `'sin_red'`.
  - `undo` restaura solo los días del ajuste. Si otro teléfono los cambió después: `'cambio'` y ningún `PUT`. Sin red: `'sin_red'`, y se puede reintentar.
  - **Recordatorios:** con `brazada.local_reminders` guardado como `{ on: true, desayuno: '11:00', entreno: '18:00', revision: '20:00', futura: 'x' }`, el texto en `localStorage` es idéntico, byte por byte, después de aplicar y después de deshacer. `refreshLocalReminders` se llama una vez en cada caso.
  - Aplicar un domingo no cambia lo guardado en `training_week_plans` de lunes a sábado, y `loadWeekCheck` del mismo día y del lunes ya no propone nada.
  - `dismissAdjustment` oculta solo esa semana.
- [ ] **Step 2:** `npx bun test --isolate test/web/week-adjust.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar con `fetchFreshTrainingProfile` y `saveTrainingProfile`, como `PlanDays.tsx`. Los días se comparan por actividad, minutos, coach y combinación. Después de guardar: `rememberWeekPlans(today)` y `refreshLocalReminders()`.
- [ ] **Step 4:** Repetir, más `test/web/local-reminders.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(revision): aplica y deshace el ajuste sin pisar otros cambios`.

### Task 6: Pantalla

**Files:** Create `src/web/components/PlanVsDone.tsx`. Modify `src/web/screens/Revision.tsx`, `src/web/styles.css`. Test `test/web/revision.test.tsx`, `test/web/plan-vs-done.test.tsx`.

**Interfaces — Consumes:** `loadWeekCheck`, `applyAdjustment`, `dismissAdjustment`, `adjustmentDismissed`, `reviewEnd`. **Produces:** `PlanVsDone({ check, today, onChanged }: { check: WeekCheck; today: string; onChanged: () => void })`.

- [ ] **Step 1: Pruebas de la revisión:**
  - **Subtítulos:** martes 29 de diciembre: «Los números» dice «Últimos 7 días · 23 dic – 29 dic» y «Planeado y hecho», «Lunes a domingo · 28 dic – 3 ene · en curso». Domingo 27: «Semana · 21 dic – 27 dic» y «Lunes a domingo · 21 dic – 27 dic». Lunes 28: igual que el domingo.
  - El lunes pide `/api/progress/2026-12-27` y no guarda esa respuesta en `PROGRESS_CACHE_KEY`. Sin conexión, usa la guardada sin el último día.
  - Con 0 comidas y 2 entrenos, el texto de la pantalla, sin contar el editor de metas, no coincide con `/comida|proteína|calorías|kcal/i`. No aparece «Calibración de calorías».
  - Semana vacía: «Todavía no hay nada de esta semana. Tus metas y tu reflexión siguen aquí.», con metas y reflexión visibles.
- [ ] **Step 2: Pruebas de la tarjeta:**
  - «3 de 4» y los textos «Hecho», «La hiciste el jueves», «Hiciste bici», «No se hizo», «Hoy» y «Falta». «También: caminata el domingo».
  - `exact: false`: «Según tu semana de ahora». Sin semana: «Elige tus días y aquí verás cómo te fue», con enlace a `/perfil/entrenamiento`.
  - Textos de cada propuesta: «Pasar natación del miércoles al jueves», «Pasar de 5 a 4 días: descansar el viernes», «10 minutos más el sábado» y «Tu semana te está funcionando. Sin cambios.» Con `adjustment: null` no hay bloque de propuesta.
  - Un toque en «Aplicar a mi semana»: botón desactivado mientras guarda; dos toques seguidos hacen un solo cambio. Después, «Listo, desde mañana» el domingo o «Listo, desde esta semana» el lunes, y «Deshacer».
  - Tras aplicar bien, la tarjeta de planeado y hecho no cambia, **no se llama a `onChanged`**, y el mensaje y «Deshacer» siguen visibles aunque el padre vuelva a renderizar con `adjustment: null`. `onChanged` queda solo para `'cambio'`.
  - `'cambio'`: «Tu semana cambió en otro teléfono. La volvimos a revisar.» y llama a `onChanged`. `'sin_red'`: «Necesitas conexión para cambiar tu semana.», y se puede reintentar. Lo mismo al deshacer.
  - Sin conexión al abrir, el botón sale desactivado con ese texto. «Ahora no» la oculta y sigue oculta al volver.
  - Los estados se anuncian con `role="status"`, y ninguna fila usa la clase de alerta.
- [ ] **Step 3:** `npx bun test --isolate test/web/revision.test.tsx test/web/plan-vs-done.test.tsx`. Expected: FAIL.
- [ ] **Step 4:** Implementar. Orden en pantalla: resumen, planeado y hecho con su propuesta, coach, números, calibración, próxima semana. Con `date === reviewEnd(today)` distinto de hoy, sueño y natación salen de lo local si el servidor no los trae.
- [ ] **Step 5:** Repetir. Expected: PASS.
- [ ] **Step 6:** Commit `feat(revision): planeado y hecho, con un ajuste de un toque`.

### Task 7: Cierre

- [ ] **Step 1:** `npm run check`, `npm run lint`, `npm run fmt:check`, `npm test` y `npm run build`. Expected: todo sin fallos.
- [ ] **Step 2:** En el navegador, a 365 × 770 y con datos locales de dos semanas: tarjeta, aplicar, deshacer y semana sin comidas. Nada se desborda.
- [ ] **Step 3:** Revisión de la rama por alguien que no la escribió. Corregir lo importante con una prueba que falle antes.
- [ ] **Step 4:** Unir a `main` en local. Pedir permiso para subir y desplegar.
- [ ] **Step 5:** Comprobar en el teléfono de Luis que la tarjeta aparece y que sus recordatorios siguen como estaban.

## Orden

1 no depende de nada. 2 → 3 → 4 → 5 → 6. La 6 también necesita la 1.
