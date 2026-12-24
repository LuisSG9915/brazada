# Peso inicial estimado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Proponer un peso inicial estimado en los ejercicios con carga que hoy salen sin peso.

**Architecture:** Un paso compartido, `withStartingWeights`, corre al final de cada ruta que arma una sesión. Escribe
`est_weight_kg` y deja `weight_kg` en `null`, para que una estimación nunca se lea como progreso. `nextGymPrescription`
no cambia de comportamiento.

**Tech Stack:** TypeScript, Preact, Worker con D1, Dexie, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-peso-inicial-estimado-design.md`

## Global Constraints

- Si `weight_kg` ya tiene valor, manda la progresión actual.
- Texto: «Empieza con ~12 kg · estimado. Si te sobran más de 4 repeticiones, sube». Mancuernas: «cada una». Barra: «total con barra».
- Redondeo siempre hacia abajo. Barra por debajo de 20 kg o resultado 0: sin número.
- Sin peso corporal ni historial útil: sin número.
- La IA no propone pesos.
- Sin migración. Sin commits hasta que Luis los pida.

## Review Focus

- Mancuernas registradas como total y no «cada una»: no debe salir el doble (tarea 1).
- Serie antigua de muchas repeticiones: la estimación no supera el último peso usado (tarea 1).
- Molestia anotada después de generar: el número baja al volver a abrir (tarea 2).
- Libras: el texto y el campo muestran el mismo número (tarea 4).
- Registro manual: una estimación sin confirmar no se guarda (tarea 4).

---

### Task 1: Cálculo

**Files:**
- Create: `src/shared/starting-weight.ts`
- Modify: `src/shared/workout-templates.ts` (`SuggestedGymExercise.est_weight_kg?: number`), `src/shared/progression.ts` (exportar `WEIGHT_STEP`)
- Test: `test/shared/starting-weight.test.ts`

**Interfaces (Produces):**

```ts
export type LoadUnit = 'cada_una' | 'una' | 'total_barra' | 'maquina';
export type LiftLog = { exercise_id: string; date: string; sets: LoggedSet[] }; // última sesión por ejercicio
export type StartingContext = {
  date: string; lifts: LiftLog[]; bodyKg: number | null; sex: 'M' | 'F' | null; beginner: boolean;
  reduce: { hold: boolean; pain: boolean; shortSleep: boolean; deload: boolean };
};
export const LOAD: Record<string, { family: string; ratio: number; equip: string; load: LoadUnit }>;
export function withStartingWeights(w: SuggestedWorkout, ctx: StartingContext): SuggestedWorkout;
```

**Cálculo.** `ratio` = 1RM estimado ÷ peso corporal de un hombre principiante, en la unidad que se muestra. Primera fuente que aplique:

1. Mismo ejercicio con peso: su 1RM (`e1rmWithRir`), × 0.85 si tiene más de 56 días. Nunca supera el último peso registrado.
   Si su último registro no tiene peso: sin número.
2. Misma `family`: 1RM × `ratio` nuevo ÷ `ratio` de referencia × 0.8, con el registro más reciente. Tope: 1.5 × la fuente 3.
   Sin peso corporal no se convierte desde mancuernas o kettlebell a otro equipo.
3. `bodyKg × ratio`. Mujer o sexo sin dato: × 0.6 tren superior, × 0.75 tren inferior. No principiante: × 1.15.

Después: dividir entre `1 + (reps + rir) / 30`, multiplicar por 0.9 por cada reducción activa (piso conjunto 0.7) y
redondear hacia abajo con `WEIGHT_STEP[equip]`.

**Proporciones iniciales** (guía propia, sin validar; un id fuera de la tabla queda sin número):

| Familia | Ejercicio de referencia y proporción |
|---|---|
| empuje pecho | press banca 0.60 · mancuerna plano 0.22 c/u · inclinado 0.20 c/u · máquina 0.55 · polea 0.40 |
| empuje hombro | militar 0.38 · mancuerna 0.15 c/u · máquina 0.35 |
| jalón | remo barra 0.50 · remo mancuerna 0.30 una · jalón 0.60 · remo sentado 0.55 |
| rodilla | sentadilla 0.75 · goblet 0.30 · mancuernas 0.22 c/u · zancada y búlgara 0.14 c/u · prensa 1.30 |
| cadera | peso muerto 0.90 · rumano 0.70 · hip thrust 0.90 · rumano mancuernas 0.28 c/u · swing 0.25 |
| bíceps | barra 0.28 · mancuerna y martillo 0.13 c/u · polea y máquina 0.28 |
| tríceps | polea 0.30 · máquina 0.35 · mancuerna 0.10 una |
| hombro aislado | laterales, frontales y pájaros 0.07 c/u · face pull 0.20 |
| pecho aislado | aperturas 0.11 c/u · mariposa 0.45 |
| pierna aislada | extensión 0.50 · curl femoral 0.40 · abductor y aductor 0.50 · pantorrilla máquina 0.80 |

Las variantes del catálogo del mismo movimiento y equipo usan la proporción de su referencia. Fuera: Smith, hack, barra T,
kettlebell técnicos (turco, molino, ocho, renegado, thruster), rotaciones externas, peso corporal y cardio.

- [ ] **Step 1:** Pruebas que fallan:
  - `ex_press_banca`, hombre principiante de 80 kg, 10 reps, RIR 2 → `est_weight_kg` 32.5 y `weight_kg` `null`.
  - Mujer de 55 kg, mismo caso → sin número (barra < 20 kg).
  - Sin `bodyKg` ni historial → sin número.
  - Mismo ejercicio, 40 kg × 15 hace 90 días, a 6 reps → ≤ 40.
  - Registro propio de hace 7 días con peso → hay número, sin el factor 0.85.
  - Último registro propio sin peso → sin número.
  - De press banca a press inclinado → usa la familia y respeta el tope de 1.5×.
  - Mancuernas a barra sin `bodyKg` → sin número.
  - Cuatro reducciones activas → factor 0.7.
  - `weight_kg` ya puesto, `ex_plancha`, `ex_dominadas` → sin cambios.
  - Todo id de `LOAD` existe en el catálogo de `migrations/`.
- [ ] **Step 2:** `npx vitest run test/shared/starting-weight.test.ts` → falla por módulo inexistente.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → pasa.
- [ ] **Step 5:** Imprimir todos los ids de `LOAD` para mujer de 55 kg y hombre de 80 kg, principiantes, a 6 y 15 reps.
  Revisar la lista y quitar cualquier id cuyo número no se pueda justificar. Resolver con nombre e imagen si
  `ex_press_frances`, `fx_Tricep_Dumbbell_Kickback` y `fx_Standing_Dumbbell_Triceps_Extension` son «cada una» o «una».

### Task 2: Servidor

**Files:**
- Modify: `src/worker/suggestions/suggest.ts`
- Test: `test/worker/suggestions-profile.test.ts`, `test/worker/suggestions.test.ts`

**Interfaces:** Consumes `withStartingWeights`, `StartingContext`.

- `sex` entra en el SELECT existente de `profiles`. Peso corporal (`body_metrics`, último hasta `date`) y `lifts` (última
  sesión por ejercicio, sin límite de 56 días, bloque nulo o `principal`) van en un `db.batch` propio dentro del `Promise.all`,
  también sin perfil de entrenamiento.
- Se aplica tras `applyCombination`, fuera de `if (training)`.
- En GET se recalcula sobre la respuesta, sin guardar, para sugerencias ya creadas.
- Una nota de la IA con cifra en kg o lb se descarta.

- [ ] **Step 1:** Pruebas que fallan: con perfil y sin perfil hay `est_weight_kg`; variante por estancamiento con número;
  GET de una sugerencia vieja con número y sin UPDATE; dolor anotado después → número menor; nota «usa 20 kg» → sin nota.
- [ ] **Step 2:** `npx vitest run test/worker/suggestions-profile.test.ts test/worker/suggestions.test.ts` → fallan solo las nuevas.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → pasa, con las pruebas anteriores sin editar.

### Task 3: Sin conexión y sesiones elegidas

**Files:**
- Modify: `src/web/local-context.ts`, `src/web/screens/SugerenciaEntreno.tsx` (`combined`, `refreshCached`), `src/web/picked-session.ts` (`loadLibrary`)
- Test: `test/web/sugerencia-entreno.test.tsx`, `test/web/ejercicio.test.tsx`

**Interfaces (Produces):** `loadStartingContext(date: string, constraints: DerivedConstraints, beginner: boolean): Promise<StartingContext>`
en `local-context.ts`; lee `body_metric`, `profile`, `workout` y `gym_set` locales con los mismos filtros del servidor.

- [ ] **Step 1:** Pruebas que fallan: sugerencia sin conexión y sesión elegida en Pesas llevan `est_weight_kg`; registros borrados no cuentan.
- [ ] **Step 2:** `npx vitest run test/web/sugerencia-entreno.test.tsx test/web/ejercicio.test.tsx` → fallan las nuevas.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → pasa.

### Task 4: Pantallas

**Files:**
- Create: `src/web/starting-weight-text.ts`
- Modify: `src/web/screens/SugerenciaEntreno.tsx`, `SesionEntreno.tsx`, `ReproductorRutina.tsx`, `NuevoEntreno.tsx`
- Test: `test/web/reproductor-rutina.test.tsx`, `test/web/entreno.test.tsx`, `test/web/sugerencia-entreno.test.tsx`

**Interfaces (Produces):** `startingWeight(ex: { exercise_id: string; est_weight_kg?: number }, s?: UnitSystem): { input: string; short: string; text: string } | null`.
En libras redondea hacia abajo a 5 lb; la barra de 20 kg equivale a 45 lb.

- Sugerencia y sesión: `text` en una línea aparte.
- Reproductor: campo con `input` si no hay serie previa; con serie previa manda lo escrito, aunque esté vacío. Encabezado y «sigue»: `short` («~12 kg · estimado»).
- Registro manual: solo como texto de ayuda dentro del campo, con el valor vacío.

- [ ] **Step 1:** Pruebas que fallan: texto exacto en la sugerencia; campo precargado y editable; serie 2 conserva lo escrito en la serie 1;
  mismo número en texto y campo en libras; guardar el registro manual sin escribir peso deja `weight_kg` en `null`.
- [ ] **Step 2:** `npx vitest run test/web` → fallan las nuevas.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → pasa.
- [ ] **Step 5:** `npm test && npm run typecheck && npm run build` → todo pasa. Revisar sugerencia y reproductor en 375 px.
