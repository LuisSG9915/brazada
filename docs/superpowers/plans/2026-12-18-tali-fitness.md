# Tali Fitness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Renombrar la app a Tali Fitness, sustituir la mascota y rediseñar Hoy con un diorama y los datos reales del día.

**Architecture:** Se cambia por capas sobre el código actual: marca, tokens CSS, mascota y Hoy. Las decisiones (niveles, zonas, escena, banda) son funciones puras en `src/shared`; los componentes solo las dibujan. `Hoy.tsx` conserva la carga de datos.

**Tech Stack:** Preact, preact-iso, Dexie, Vite PWA, Cloudflare Worker (Hono), Capacitor Android, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-tali-fitness-design.md`

## Global Constraints

- Nombre visible: `Tali Fitness`; `short_name: 'Tali'`. Mascota predeterminada: `Tali`.
- No cambian `app.brazada`, el dominio, WebAuthn, los recursos de Cloudflare, las claves `brazada.*`, cachés, tags, eventos ni `__brazadaBack`.
- Paleta: papel `#F7F3EB`, crema `#FFFDF9`, `#EFECE3`, borde `#E5DEC9`, texto `#2D2A26`, secundario `#666057`, terracota `#C85A32` (solo rellenos), terracota de texto `#A3441F`, olivo `#4F6F52`, tinta `#3D405B`.
- Fraunces 600 en títulos; Atkinson Hyperlegible en texto y cifras. Sin CDN. Etiquetas ≥ 12 px, contenido ≥ 14 px, toque ≥ 44 px, contraste AA.
- Sin emojis en piezas nuevas. Respetar `prefers-reduced-motion`. Todo funciona sin conexión.
- Ningún dato inventado. Cada tarea termina con `npm run typecheck`, `npm test` y `npm run build` en verde.

## Review Focus

1. Cambiar de cuenta en el mismo teléfono: la siguiente persona no hereda accesorios ni XP máximo (Tarea 3).
2. `brazada.tali_gear` corrupto o con un accesorio aún bloqueado: se ignora, sin romper Hoy (Tarea 3).
3. Día pasado: escena de tarde, sin hallazgo y con la fecha en todos los enlaces (Tareas 4 y 5).
4. Cambiar rápido de fecha: banda y brotes no muestran la energía del día anterior (Tarea 4).
5. Recargar tras `?captura=foto`: la cámara no se reabre (Tarea 5).

---

### Task 1: Nombre visible

**Files:**
- Create: `src/shared/brand.ts`, `test/shared/brand.test.ts`
- Modify: `index.html`, `public/privacidad.html`, `capacitor.config.ts`, `wrangler.jsonc` (solo `MAIL_FROM`), `src/web/pwa-manifest.ts`, `src/web/mascot-name.ts`, textos visibles de `src/web` y `src/worker`, `android/app/src/main/res/values/strings.xml`, `android/app/src/main/res/layout/widget_brazada.xml`

**Interfaces:**
- Produces: `APP_NAME = 'Tali Fitness'`, `APP_SHORT_NAME = 'Tali'`; `normalizeMascotName(name: string | null | undefined): string` en `mascot-name.ts`.

- [ ] **Step 1:** Prueba de marca: recorre los archivos del spec, elimina comentarios e identificadores permitidos y espera `[]` para `/\bBrazada\b|\bBraza\b/`.
- [ ] **Step 2:** Prueba de nombre: `normalizeMascotName('Braza') === 'Tali'`, `('') === 'Tali'`, `('Nutri') === 'Nutri'`; `cacheMascotName('Braza')` no escribe la clave.
- [ ] **Step 3:** `npx vitest run test/shared/brand.test.ts`. Esperado: FAIL.
- [ ] **Step 4:** Sustituir los textos; ajustar las pruebas que fijan la marca anterior.
- [ ] **Step 5:** Verificación completa y commit `feat: la app se llama Tali Fitness`.

### Task 2: Paleta y tipografía

**Files:**
- Modify: `package.json`, `src/web/styles.css`, `src/web/screens/Progreso.tsx`, `index.html`, `src/web/pwa-manifest.ts`
- Test: `test/web/palette.test.ts`

**Interfaces:**
- Produces: tokens existentes con valores nuevos, más `--display`, `--terra` (`#C85A32`), `--terra-ink` (`#A3441F`), `--olive`, `--night`. `--num` pasa a Atkinson.

- [ ] **Step 1:** Prueba que lee `styles.css` y calcula contraste ≥ 4.5 de `--ink`, `--muted`, `--lane`, `--float-deep`, `--alert` y `--ok` sobre `--tile`, `--foam` y `--foam-soft`.
- [ ] **Step 2:** Ejecutarla y verla fallar con los valores nuevos aún ausentes (`--terra-ink`).
- [ ] **Step 3:** Instalar `@fontsource/fraunces`, quitar `@fontsource/barlow-condensed` y cambiar tokens y colores fijos.
- [ ] **Step 4:** Verificación completa y commit `feat: paleta papel, terracota y olivo`.

### Task 3: Tali, niveles y vestidor

**Files:**
- Modify: `src/shared/mascot.ts`, `src/shared/widget.ts`, `src/web/components/Mascot.tsx`, `src/web/screens/Progreso.tsx`, `src/web/db/local.ts`
- Create: `src/web/tali.ts`, `src/web/components/Vestidor.tsx`
- Test: `test/shared/mascot.test.ts`, `test/web/tali.test.tsx`

**Interfaces:**
- Produces:
  - `type MascotGear = 'goggles' | 'coffee' | 'headband' | 'dumbbell' | 'chef' | 'mask' | 'crown'`
  - `type GearZone = 'cabeza' | 'frente' | 'mano'`; `type GearChoice = Partial<Record<GearZone, MascotGear | null>>`
  - `MASCOT_LEVELS` con XP `[0, 150, 400, 800, 1500, 3000]`; `MASCOT_GEAR: { gear, level, zone, label }[]`
  - `mascotFromXp(xp: number): MascotState`; `mascotFor(totals)` la usa; `nextGear: MascotGear[]`
  - `wornGear(level: number, choice: GearChoice): MascotGear[]`
  - En `tali.ts`: `useTali(): { state: MascotState | null; worn: MascotGear[]; choice: GearChoice; equip(zone, gear | null): void }`, `rememberTotals(totals): Promise<MascotState>`, `TALI_EVENT`
  - `Vestidor({ open, onClose })`

- [ ] **Step 1:** Pruebas puras: nombres y umbrales; XP 1500 es nivel 5 "Sólido"; `wornGear(6, {})` da `['crown', 'mask', 'dumbbell']` o el más reciente por zona; `null` deja la zona vacía; un accesorio bloqueado se ignora; el widget acepta 6.
- [ ] **Step 2:** Pruebas de `tali.ts`: tras 900 XP y luego 700, el nivel sigue en 4; sin datos `state` es `null`; JSON corrupto equivale a `{}`; `clearLocalData` borra elección y máximo.
- [ ] **Step 3:** Verlas fallar, implementar y dibujar Tali según el anexo del spec.
- [ ] **Step 4:** Prueba del vestidor: accesorio bloqueado deshabilitado con su nivel, equipar y quitar, cerrar con Escape.
- [ ] **Step 5:** Verificación completa y commit `feat: Tali, seis niveles y vestidor`.

### Task 4: Hoy

**Files:**
- Create: `src/shared/scene.ts`, `src/web/use-energy.ts`, `src/web/components/{Diorama,DayBand,NutritionCard,TrainingCard,RestCard,FindingCard}.tsx`
- Modify: `src/web/screens/Hoy.tsx`, `src/web/components/EnergyCard.tsx`, `src/web/styles.css`
- Test: `test/shared/scene.test.ts`, `test/web/hoy.test.tsx`, `test/web/hoy-tali.test.tsx`

**Interfaces:**
- Consumes: `useTali`, `Vestidor`, tokens.
- Produces: `sceneTime(hour: number, isToday: boolean): 'dawn' | 'afternoon' | 'night'`; `sceneProps(day): { food: boolean; workout: boolean; recovery: boolean }`; `useEnergy(date: string): EnergyResult | null`, que emite `ENERGY_EVENT`.

- [ ] **Step 1:** Pruebas de escena: horas 4, 5, 11, 12, 18 y 19; día pasado; sueño del reloj sin autorreporte no da brotes.
- [ ] **Step 2:** Pruebas de Hoy: banda con y sin metas, "Cerca" con la meta dentro del rango, "+120 sobre la meta", hallazgo ausente si la lista está vacía, en día pasado no se pide, brotes al guardar el ánimo, resumen de sueño intacto.
- [ ] **Step 3:** Verlas fallar, implementar y componer Hoy en el orden del spec.
- [ ] **Step 4:** Verificación completa y commit `feat: nuevo Hoy con diorama y datos del día`.

### Task 5: Captura directa, iconos y repaso

**Files:**
- Modify: `src/web/components/TabBar.tsx`, `src/web/screens/NuevaComida.tsx`, `public/icons/*`, `public/apple-touch-icon.png`, `store-assets/icon-512.png`, recursos gráficos de Android, pantallas con estilo anterior
- Create: `store-assets/tali-icon.svg`, `scripts/build-icons.ts`
- Test: `test/web/captura-directa.test.tsx`

**Interfaces:**
- Produces: `/comida/nueva?captura=foto|voz`, combinable con `&date=YYYY-MM-DD`.

- [ ] **Step 1:** Pruebas: `captura=foto` abre la cámara y desaparece de la URL conservando `date`; `captura=voz` muestra el dictado sin grabar; la hoja "+" ofrece "Foto de comida" y "Dictar comida".
- [ ] **Step 2:** Verlas fallar e implementar.
- [ ] **Step 3:** Generar los iconos desde el SVG.
- [ ] **Step 4:** Revisar en navegador a 360, 390 y 768 px los casos del spec y corregir lo que aparezca.
- [ ] **Step 5:** Verificación completa y commit `feat: captura directa e imagen de Tali`.
