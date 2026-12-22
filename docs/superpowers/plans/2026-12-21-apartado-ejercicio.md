# Apartado Ejercicio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Organizar la pestaña de entreno por deporte, con sesiones, ejercicios e historial.

**Architecture:** `Ejercicio` envuelve a `SugerenciaEntreno` y elige pestaña con `?ver=`. La lógica pura vive en `src/shared/exercise-library.ts`; `src/web/picked-session.ts` une esa lógica con los datos del teléfono.

**Tech Stack:** Preact, preact-iso, Dexie, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-apartado-ejercicio-design.md`

## Global Constraints

- Sin cambios en `src/worker` ni en `migrations`.
- Sin red obligatoria. Textos en español de México.

## Review Focus

- Dolor de hombro: la sesión de empuje no se puede empezar, ni entrando por su enlace directo.
- Catálogo vacío (primer uso sin conexión): mensaje claro, sin pantalla en blanco.
- Alberca de 50 m o en yardas: distancias correctas en resumen y sesión.
- Entrenos borrados: no cuentan en resumen ni historial.
- Id inexistente en la dirección: mensaje y salida.

## Tasks

- [x] **1. Biblioteca** (`src/shared/exercise-library.ts`, `test/shared/exercise-library.test.ts`): `sportOf`, `monthSummary`, `groupByMonth`, `muscleOf`, `filterExercises`, `listSessions`.
- [x] **2. Datos locales** (`src/web/picked-session.ts`; exporta `loadLocalContext` de `SugerenciaEntreno`): `loadSessions(date, minutes)`, `useDraft(date, workout)`.
- [x] **3. Pantallas** (`Ejercicio.tsx`, `SesionEntreno.tsx`, `FichaEjercicio.tsx`, `HistorialEntrenos.tsx`, estilos) y sus pruebas en `test/web/ejercicio.test.tsx`.
- [x] **4. Navegación** (`app.tsx`, `TabBar.tsx`, `back.ts`, `NuevoEntreno.tsx` con `?ejercicio=`), con pruebas de barra y regreso.
- [x] **5. Verificación:** `npm test`, `npm run typecheck`, `npm run build` y revisión en el navegador en claro y oscuro.
