# Reorganización: lo vital en Hoy, Descubre gráfico — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fila de anillos «Tu cuerpo hoy» en Hoy, Progreso solo con avances, y Descubre como mosaico de iconos de color.

**Architecture:** Un módulo puro `vitals.ts` decide qué anillos se muestran y con qué valores; un componente `VitalRing` dibuja un anillo SVG; `VitalsStrip` carga los datos locales (Dexie) y compone la fila, que se inserta en `Hoy.tsx`. Progreso pierde cuatro enlaces y Descubre se reescribe como mosaico. Sin cambios de servidor ni de datos.

**Tech Stack:** Preact 11 + preact-iso, Dexie (IndexedDB), Vitest + @testing-library/preact + fake-indexeddb, CSS global en `src/web/styles.css`.

**Spec:** `docs/superpowers/specs/2026-12-19-reorganizacion-hoy-descubre-design.md`

## Global Constraints

- CSP en bloqueo: **ningún atributo `style`** ni script en línea. Anillos con SVG (`<circle stroke-dasharray=…>` como atributo), nunca `conic-gradient` en línea.
- Offline primero: datos solo de lo guardado en el teléfono; ninguna llamada nueva a la red.
- Objetivos táctiles ≥44 px; contraste ≥4.5:1 en texto y ≥3:1 en iconos/anillos, tema claro y oscuro; respetar `prefers-reduced-motion`; foco visible.
- Cada anillo y cada tile es un `<a>` con nombre accesible completo.
- Sin lenguaje de diagnóstico: nada de «normal/anormal», semáforos ni alarmas con FC o sueño; sin metas ni rachas en respiración y medicinas.
- Medicinas: oculto en perfil de menor (`isMinorProfile` de `src/web/consent-gate.ts`). Medidas del cuerpo: oculto en modo suave (`isGentleMode` de `src/web/gentle-mode.ts`).
- Textos en español; commits en español, conventional commits, terminando con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Commit directo en `main`, sin ramas. **Nunca desplegar ni hacer push sin que el usuario lo autorice en ese momento.**

## Review Focus

1. Hoy sin datos de reloj (sin FC ni sueño): los anillos muestran «—» y vacío, sin errores ni «NaN».
2. Perfil de menor de edad: el anillo de Medicinas no aparece aunque haya medicamentos.
3. Fecha pasada en Hoy (navegación día anterior): los anillos usan esa fecha, no la de hoy.
4. Ciclo con registros pero sin estimación de día: muestra «+» (registrar), no «D0» ni «Dnull».
5. Descubre en modo suave: sin «Medidas del cuerpo»; y sin ninguna de las secciones o enlaces retirados.

## File Structure

- Create `src/web/vitals.ts` — reglas puras de qué anillos y qué valores.
- Create `src/web/components/VitalRing.tsx` — un anillo SVG enlazado.
- Create `src/web/components/VitalsStrip.tsx` — carga datos y compone la fila.
- Modify `src/web/screens/Hoy.tsx` — insertar la fila.
- Modify `src/web/screens/Progreso.tsx` — quitar 4 enlaces.
- Rewrite `src/web/screens/Descubre.tsx` — mosaico.
- Modify `src/web/styles.css` — estilos de anillos y mosaico; quitar los `.discover-*` y `.progress-links` que dejen de usarse.
- Tests: `test/web/vitals.test.ts`, `test/web/vital-ring.test.tsx`, `test/web/vitals-strip.test.tsx`, `test/web/descubre.test.tsx` (reescribir), `test/web/progreso.test.tsx` (ajustar).

### Task 1: Reglas puras de los anillos

**Files:** Create `src/web/vitals.ts`; Test `test/web/vitals.test.ts`

**Interfaces:**
- Produces:
```ts
export type VitalId = 'sueno' | 'fc' | 'respiracion' | 'medicinas' | 'ciclo';
export interface VitalSpec { id: VitalId; label: string; value: string; pct: number; href: string; aria: string }
export interface VitalsInput {
  sleepScore: number | null; restingHr: number | null; breathMinutes: number;
  medsActive: number; medsTaken: number; minor: boolean;
  cycleHasLogs: boolean; cycleDay: number | null;
}
export function buildVitals(i: VitalsInput): VitalSpec[]; // orden: sueno, fc, respiracion, medicinas, ciclo
```

- [ ] **Step 1: Escribir las pruebas que fallan** en `test/web/vitals.test.ts` (base `{sleepScore:90,restingHr:58,breathMinutes:2,medsActive:2,medsTaken:1,minor:false,cycleHasLogs:true,cycleDay:12}`):
  - base → ids en orden `['sueno','fc','respiracion','medicinas','ciclo']`.
  - sueño: `value:'90'`, `pct:90`, `href:'/sueno'`, `aria:'Sueño, puntuación 90, ver detalle'`; con `sleepScore:null` → `value:'—'`, `pct:0`, `aria:'Sueño, sin datos de anoche, ver detalle'`.
  - fc: `value:'58'`, `pct:100`, `href:'/sueno'`, `aria:'Frecuencia cardiaca en reposo, 58 latidos por minuto, ver detalle'`; `restingHr:null` → `value:'—'`, `pct:0`, `aria:'Frecuencia cardiaca en reposo, sin datos, ver detalle'`.
  - respiración: `value:'2 min'`, `pct:100`, `href:'/respiracion'`, `aria:'Respiración, 2 minutos hoy, empezar una sesión'`; `breathMinutes:0` → `value:'0 min'`, `pct:0`.
  - medicinas: `value:'1/2'`, `pct:50`, `href:'/medicamentos'`, `aria:'Medicinas, 1 de 2 tomadas hoy'`; ausente si `medsActive:0` y ausente si `minor:true` (aunque `medsActive:2`).
  - ciclo: `value:'D12'`, `pct:100`, `href:'/ciclo'`, `aria:'Ciclo, día 12, ver detalle'`; con `cycleDay:null` → `value:'+'`, `aria:'Ciclo, registrar'`, `pct:0`; ausente con `cycleHasLogs:false`.
- [ ] **Step 2:** `npx vitest run test/web/vitals.test.ts` → FALLA (módulo no existe).
- [ ] **Step 3: Implementar `buildVitals`** en `src/web/vitals.ts` según las pruebas (`label`: «Sueño», «FC reposo», «Respirar», «Medicinas», «Ciclo»).
- [ ] **Step 4:** mismo comando → PASA.
- [ ] **Step 5: Commit** `feat(hoy): reglas puras de los anillos de «Tu cuerpo hoy»`.

### Task 2: Componente `VitalRing`

**Files:** Create `src/web/components/VitalRing.tsx`; Modify `src/web/styles.css`; Test `test/web/vital-ring.test.tsx`

**Interfaces:**
- Consumes: `VitalSpec` de la Task 1.
- Produces: `export function VitalRing({ spec }: { spec: VitalSpec }): JSX.Element`

- [ ] **Step 1: Pruebas que fallan:** con `spec` de sueño (`pct:90`) → existe `getByRole('link', { name: 'Sueño, puntuación 90, ver detalle' })` con `href="/sueno"`; el texto visible incluye `90` y `Sueño`; hay un `<circle>` con atributo `stroke-dasharray` cuyo primer número es ≈90 % de la circunferencia (radio 24, tolerancia 0.5); `container.querySelector('[style]')` es `null`; con `pct:0` el primer número de `stroke-dasharray` es `0`.
- [ ] **Step 2:** correr el archivo → FALLA.
- [ ] **Step 3: Implementar `VitalRing`:** `<a class="vital-ring vital-ring--{id}" aria-label={spec.aria}>` con SVG de 64 px (pista y arco, `transform="rotate(-90 32 32)"` como atributo), valor centrado y `label` debajo. Clases `.vital-ring*` en `styles.css` con colores de tokens del tema existentes (sueño verde, FC rojo suave, respiración azul, medicinas ámbar, ciclo violeta) que cumplan 3:1 contra `--foam` en claro y oscuro (añadir los pares a `test/web/palette.test.ts` si ese test valida pares de tokens), objetivo táctil ≥44 px, `:focus-visible` visible, transición del arco anulada con `prefers-reduced-motion`.
- [ ] **Step 4:** correr el archivo → PASA.
- [ ] **Step 5: Commit** `feat(hoy): componente VitalRing (anillo SVG accesible, sin estilos en línea)`.

### Task 3: `VitalsStrip` e inserción en Hoy

**Files:** Create `src/web/components/VitalsStrip.tsx`; Modify `src/web/screens/Hoy.tsx`, `src/web/styles.css`; Test `test/web/vitals-strip.test.tsx`

**Interfaces:**
- Consumes: `buildVitals`, `VitalRing`; `activeMeds`, `takenIds` (`src/web/meds.ts`); `isMinorProfile` (`src/web/consent-gate.ts`); `cycleSummary` (`src/shared/cycle.ts`, devuelve `dayOfCycle: number | null`); `NightSummary` (`src/web/sleep-night.ts`, `{ score: number | null }`); `Day['wellness']` (`src/web/day-local.ts`, con `resting_hr`); Dexie `localDb.table('practice_log')` (filas `{ kind:'respiracion', local_date, minutes, deleted_at? }`) y `localDb.table('cycle_log')`.
- Produces: `export function VitalsStrip(p: { date: string; night: NightSummary | null | undefined; wellness: Day['wellness'] }): JSX.Element` — `<section aria-label="Tu cuerpo hoy">` con `<h2>Tu cuerpo hoy</h2>` y los anillos en fila con desplazamiento horizontal y `scroll-snap`.

- [ ] **Step 1: Pruebas que fallan** (patrón de `test/web/descubre.test.tsx`: `fake-indexeddb/auto`, limpiar tablas en `beforeEach`):
  - sin datos (`night:null`, `wellness:null`): se ven los enlaces `Sueño, sin datos de anoche, ver detalle`, el de Frecuencia cardiaca con «—» y `Respiración, 0 minutos hoy, empezar una sesión`; no hay enlaces de Medicinas ni de Ciclo.
  - con `night:{score:90,segments:[]}`, `wellness:{resting_hr:58,…}`, una fila `practice_log` de hoy con `minutes:2` → `Respiración, 2 minutos hoy, empezar una sesión`.
  - con un medicamento activo guardado y una toma de hoy → `Medicinas, 1 de 1 tomadas hoy`; **con perfil de menor** (mismo mecanismo que usa `test/web/hoy.test.tsx` para `isMinorProfile`) no aparece.
  - con una fila `cycle_log` → aparece el enlace de Ciclo (`+` si no hay estimación).
  - con `date` de ayer, solo cuentan las sesiones y tomas de ayer.
- [ ] **Step 2:** correr → FALLA.
- [ ] **Step 3: Implementar `VitalsStrip`** cargando en un `useEffect` dependiente de `date` los cuatro datos locales y pasando todo a `buildVitals`; errores de Dexie se ignoran (fila sin ese anillo opcional). En `Hoy.tsx` insertar `<VitalsStrip date={date} night={day.sleep_night} wellness={day.wellness} />` justo antes de `<MoodPicker …/>` (después del bloque `checkinMsg`).
- [ ] **Step 4:** correr el archivo y `npx vitest run test/web/hoy.test.tsx test/web/hoy-tali.test.tsx` → PASAN.
- [ ] **Step 5: Commit** `feat(hoy): fila «Tu cuerpo hoy» con anillos de sueño, FC, respiración, medicinas y ciclo`.

### Task 4: Progreso solo con avances

**Files:** Modify `src/web/screens/Progreso.tsx`; Test `test/web/progreso.test.tsx`

- [ ] **Step 1: Prueba que falla** en `progreso.test.tsx`: dentro de `nav[aria-label="Explora tu progreso"]` existen exactamente los enlaces a `/revision`, `/hallazgos` y `/plan`, y **no** existen enlaces a `/sueno`, `/coach`, `/ciclo` ni `/respiracion`.
- [ ] **Step 2:** correr `npx vitest run test/web/progreso.test.tsx` → FALLA.
- [ ] **Step 3:** quitar de `Progreso.tsx` los cuatro `<a class="card week-link">` de Sueño, Preguntar a Tali, Ciclo menstrual y Respiración y descanso.
- [ ] **Step 4:** correr → PASA.
- [ ] **Step 5: Commit** `refactor(progreso): solo avances; sueño, ciclo, respiración y coach salen de su cuadrícula`.

### Task 5: Descubre como mosaico

**Files:** Rewrite `src/web/screens/Descubre.tsx`; Modify `src/web/styles.css`, `src/web/components/Icons.tsx` (solo si falta un icono); Test `test/web/descubre.test.tsx`

**Interfaces:**
- Produces: `export function Descubre(): JSX.Element` (misma ruta `/descubre`, sin props).

- [ ] **Step 1: Reescribir las pruebas (fallan):**
  - `h1` «Descubre»; tres `h2`: «Registra más rápido», «Pregunta y entrena», «Tu salud».
  - Enlaces por nombre → `href`: «Foto de comida» `/comida/nueva?captura=foto`, «Dictar comida» `/comida/nueva?captura=voz`, «Check-in» `/checkin`, «Cierra tu día» `/cerrar-dia`, «Preguntar a Tali» `/coach`, «Prueba de ritmo en alberca» `/prueba-css`, «Ciclo menstrual» `/ciclo`, «Medicamentos y suplementos» `/medicamentos`, «Medidas del cuerpo» `/medidas`.
  - No existe ningún `h2` «En progreso» ni «Ajustes útiles», ni enlaces a `/revision`, `/hallazgos`, `/plan`, `/sueno`, `/respiracion` ni a `/perfil#…`.
  - Cada tile tiene `aria-describedby` que apunta a un elemento con su descripción de una línea (conservar los textos actuales de cada función), y ese elemento no es visible en pantalla (clase `sr`).
  - Con `localStorage.setItem('brazada.gentle_mode','1')` desaparece «Medidas del cuerpo».
  - Ningún elemento tiene atributo `style`.
- [ ] **Step 2:** correr `npx vitest run test/web/descubre.test.tsx` → FALLA.
- [ ] **Step 3: Reescribir `Descubre.tsx`:** tres grupos con rejilla de tres columnas; cada tile es `<a>` con icono de `Icons.tsx` en un cuadrado de color por grupo (clases `.discover-tile--registrar|--entender|--salud`), título corto debajo (≥12 px) y descripción en `<span class="sr" id=…>`. Quitar la sección «En progreso», «Ajustes útiles» y el código que solo ellos usaban (`ProgressLink`, `useTali`, `localDb`, etc.). En `styles.css` sustituir los estilos `.discover-*` por los del mosaico y borrar `.progress-links`/`.week-link` solo si ya nadie los usa (`grep` antes).
- [ ] **Step 4:** correr el archivo → PASA. Luego `npm run typecheck` sin errores (sin imports ni variables sin usar).
- [ ] **Step 5: Commit** `feat(descubre): mosaico de iconos de color por grupo; sin avances ni ajustes`.

### Task 6: Verificación completa

- [ ] **Step 1:** `npm run typecheck` → sin errores; `npx vitest run` → todo pasa (los «Unhandled Errors» de miniflare que ya existían no cuentan); `npm run build` → correcto.
- [ ] **Step 2:** Pedir al usuario permiso para desplegar. Solo con su sí: `npm run deploy` y `git push origin main`.
- [ ] **Step 3:** En el teléfono (adb, tocar «Actualizar» si sale el banner): comprobar la fila en Hoy con y sin medicinas/ciclo, que cada anillo abre su pantalla, Progreso con tres accesos y Descubre en mosaico en tema oscuro y claro. Informar lo no verificado.
