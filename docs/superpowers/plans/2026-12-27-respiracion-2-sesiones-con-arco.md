# Respiración 2: sesiones con arco. Plan de implementación

**Goal:** Que las sesiones de 3 minutos o más de cinco ritmos tengan entrada, parte principal y cierre.

**Architecture:** La sesión es una lista de tramos (ritmo × ciclos) calculada antes de empezar. Un solo reloj la recorre. Cambiar el ritmo o sumar 2 minutos edita solo los tramos que faltan, siempre desde el final del ciclo en curso.

**Tech Stack:** TypeScript, Preact, Vitest y Testing Library con `bun test`.

**Spec:** [Respiración guiada que se adapta](../specs/2026-12-27-respiracion-guiada-adaptativa-design.md), entrega 2.

## Global Constraints

- SOS, Suspiro, Activación, modo libre y sesiones de menos de 3 minutos no llevan arco.
- El ritmo cambia solo entre ciclos.
- `stateAt`, `rest-guide.ts` y las fases de `BREATH_PATTERNS` no cambian.
- Sin cambios en lo que se guarda: ritmo principal, duración real, ciclos totales y ritmo promedio.
- Commits por ruta en `main`, sin push.

## Review Focus

1. Cambiar el ritmo en el último ciclo de un tramo: entra en el primer ciclo del siguiente.
2. +2 min después de cambiar el ritmo: los ciclos nuevos usan el ritmo ajustado.
3. Varios cambios de ritmo en el mismo ciclo: no duplican ni pierden ciclos.
4. Pausa larga justo en un cambio de tramo.
5. Sesión con arco terminada antes: guarda solo los ciclos completos.

## Task 1: Reparto y reloj

**Files:** crear `src/shared/breath/arc.ts` y `src/shared/breath/session.ts`; quitar `createSession` de `engine.ts`; probar en `test/shared/breath-arc.test.ts` y `test/shared/breath-session.test.ts`.

**Interfaces:**
- `type ArcPart = 'entrada' | 'principal' | 'cierre'`
- `type Segment = { part: ArcPart | null; base: Phase[]; phases: Phase[]; cycles: number }`
- `buildArc(id: PatternId, phases: Phase[], totalMs: number): Segment[]`
- `createSession({ segments, now? }): Session`, con `start`, `pause`, `resume`, `extend(ms)`, `canTempo(offset)`, `setTempo(offset)`, `state()` y `plannedMs`
- `state()` agrega a `EngineState`: `part`, `partCycle`, `partCycles`, `phases`, `doneCycles` y `doneMs`

- [x] Probar las 15 celdas de la tabla del diseño, los ritmos sin arco y la Caja de 3 a 6 s.
- [x] Pasar las pruebas actuales de reloj, pausa y extensión al nuevo módulo.
- [x] Probar ritmo y extensión en las tres partes, más los casos 1 a 4 de Review Focus.
- [x] Ver que fallan, implementar, ver que pasan y hacer commit.

## Task 2: Pantalla

**Files:** `src/web/breath/use-run.ts`, `BreathSessionView.tsx`, `src/web/screens/Respiracion.tsx`; probar en `test/web/respiracion-arco.test.tsx`.

**Interfaces:** `run.start(segments: Segment[])`; `RunView` agrega `part: ArcPart | null`, y sus ciclos son los de la parte.

- [x] Probar «Entrada · Ciclo 1 de 5», el paso a «Principal» y «Cierre», el tiempo total y la fila guardada.
- [x] Probar que SOS y 1 minuto muestran solo «Ciclo 1 de N».
- [x] El lector de pantalla anuncia el cambio de parte.
- [x] El total de ciclos se recalcula al cambiar el ritmo, así que se quita la marca «~».
- [x] Ver que fallan, implementar, ver que pasan y hacer commit.

## Task 3: Comprobación

- [x] `npm test`, `npm run check`, `npm run lint`, `npm run fmt:check` y `npm run build`.
- [x] Revisar a 320 px y pedir una revisión nueva del conjunto.
