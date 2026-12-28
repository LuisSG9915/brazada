# Respiración 1: base y cuidado. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Poner el ánimo a la vista, empezar con valores más prudentes, cuidar las retenciones según el perfil y unir Buenas noches a Respiración.

**Architecture:** Las reglas viven en funciones puras de `src/shared/breath/`. Un hook lee el perfil una sola vez y pasa el resultado a la sugerencia y a la pantalla. Buenas noches deja su reloj propio y enlaza a la sesión común.

**Tech Stack:** TypeScript, Preact, Dexie, Vitest y Testing Library, ejecutados con `bun test`.

**Spec:** [Respiración guiada que se adapta](../specs/2026-12-27-respiracion-guiada-adaptativa-design.md), entrega 1. Las entregas 2 a 5 tendrán su propio plan cuando la anterior esté publicada, porque dependen de cómo quede este código.

## Global Constraints

- SOS arranca en un toque, sin preguntar ánimo y sin esperar al perfil.
- El ánimo es opcional y nunca se rellena con el ánimo del día.
- Embarazo e hipertensión activan el cuidado. Lactancia no.
- A quien marcó una condición, la pantalla no se la nombra.
- Datos de condiciones dañados no equivalen a «sin condiciones».
- Sin migraciones, cambios de servidor ni valores nuevos en `PATTERN_IDS`.
- No cambia `rest-guide.ts`, ni las fases de `BREATH_PATTERNS`, ni `breathHref`.
- Objetivos táctiles de 44 px o más; sin desbordes a 320 px.
- Textos en español, sin promesas médicas ni lenguaje de culpa.
- Commits directos en `main`, sin rama ni PR. No se despliega ni se hace push sin que Luis lo pida.
- Cada commit termina con `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. **Perfil lento:** abrir 4-7-8 antes de leer el perfil no debe arrancar una retención. Prueba en la tarea 4.
2. **Condiciones dañadas en la base:** se evita la retención y no se afirma que la persona marcó algo. Pruebas en las tareas 1 y 4.
3. **Ritmo libre modificado después de aceptar:** debe pedir «Lo entiendo» otra vez. Prueba en la tarea 4.
4. **Cambiar la duración de una sesión nocturna:** conserva el origen `night`. Prueba en la tarea 3.
5. **Salir de Buenas noches sin «Cerrar la noche»:** la lista y el ánimo siguen al volver. Prueba en la tarea 5.

## Archivos

| Archivo | Responsabilidad |
|---|---|
| Crear `src/shared/breath/care.ts` | Reglas y textos de retención |
| Crear `src/shared/breath/link.ts` | Leer `p`, `t`, `m` y `go` |
| Crear `src/web/breath/use-care.ts` | Leer el cuidado desde el perfil local |
| Modificar `src/shared/breath/patterns.ts` | Duración inicial por ritmo |
| Modificar `src/shared/breath/recommender.ts` | Exponer la regla de hora nocturna |
| Modificar `src/web/breath/use-suggestion.ts` | Aplicar el cuidado |
| Modificar `src/web/breath/BreathSettingsSheet.tsx` | Quitar el ánimo |
| Modificar `src/web/breath/BreathSessionView.tsx` | Mostrar el aviso durante la cuenta |
| Modificar `src/web/screens/Respiracion.tsx` | Conectar todo |
| Modificar `src/web/screens/BuenasNoches.tsx` | Enlazar a la sesión común |
| Modificar `src/web/styles.css` | Fila de ánimo, avisos y limpieza nocturna |
| Modificar `AvisoSalud.tsx`, `Privacidad.tsx` y `public/privacidad.html` | Textos legales |

---

### Task 1: Reglas puras

**Files:**
- Create: `src/shared/breath/care.ts`, `src/shared/breath/link.ts`
- Modify: `src/shared/breath/patterns.ts`, `src/shared/breath/recommender.ts`
- Test: `test/shared/breath-care.test.ts`, `test/shared/breath-link.test.ts`, `test/shared/breath-patterns.test.ts`

**Interfaces:**
- Produces en `care.ts`:
  - `type HoldCare = 'libre' | 'evitar' | 'sin_dato'`
  - `type BreathCare = { holds: HoldCare; hideActivation: boolean }`
  - `breathCareFrom(rawConditions: unknown): BreathCare`
  - `CARE_UNREADABLE: BreathCare`, igual a `{ holds: 'sin_dato', hideActivation: true }`
  - `hasHolds(phases: readonly Phase[]): boolean`
  - `withoutHolds(phases: readonly Phase[]): Phase[] | null`
  - `holdFreePattern(id: PatternId): PatternId`
  - `careSuggestion<T extends Suggestion>(s: T, care: BreathCare): T`
  - `holdNote(care: HoldCare): string` y `swapNote(care: HoldCare): string`
- Produces en `link.ts`: `parseBreathLink(search: string): BreathLink`, con `type BreathLink = { patternId: PatternId | null; trigger: BreathTrigger; minutes: number | null; autoGo: boolean }`; también `BREATH_DURATIONS = [1, 1.5, 3, 5, 10] as const`.
- Produces en `patterns.ts`: `defaultMinutes(id: PatternId): number`.
- Produces en `recommender.ts`: `isNightHour(hour: number): boolean`, usada también dentro de `recommend`.

- [ ] **Step 1: Escribir `test/shared/breath-care.test.ts`**

```ts
import { expect, it } from 'vitest';
import * as care from '../../src/shared/breath/care';
import { BREATH_PATTERNS, boxPhases } from '../../src/shared/breath/patterns';
import { isNightHour } from '../../src/shared/breath/recommender';

it('lee las condiciones sin confundir datos dañados con ninguna condición', () => {
  const libre = { holds: 'libre', hideActivation: false };
  for (const raw of [undefined, null, '', '[]', '["lactancia"]', '["diabetes"]', []])
    expect(care.breathCareFrom(raw)).toEqual(libre);
  expect(care.breathCareFrom('["embarazo"]')).toEqual({ holds: 'evitar', hideActivation: true });
  expect(care.breathCareFrom('["hipertension"]')).toEqual({ holds: 'evitar', hideActivation: false });
  for (const raw of ['{mal', '{}', '"embarazo"', 7]) expect(care.breathCareFrom(raw)).toEqual(care.CARE_UNREADABLE);
});

it('detecta y quita retenciones', () => {
  expect(care.hasHolds(BREATH_PATTERNS['478'].phases)).toBe(true);
  expect(care.hasHolds(BREATH_PATTERNS.suspiro.phases)).toBe(false);
  expect(care.withoutHolds(boxPhases(4))).toEqual([
    { type: 'inhale', ms: 4000 },
    { type: 'exhale', ms: 4000 },
  ]);
  // Sin la retención, 1.5 + 2 s queda por debajo del ciclo mínimo de 4 s.
  expect(
    care.withoutHolds([
      { type: 'inhale', ms: 1500 },
      { type: 'hold', ms: 4000 },
      { type: 'exhale', ms: 2000 },
    ]),
  ).toBeNull();
});

it('cambia la sugerencia solo cuando hace falta', () => {
  const s = { patternId: '478' as const, minutes: 3, trigger: 'night' as const, reason: 'x' };
  expect(care.careSuggestion(s, care.breathCareFrom(null))).toEqual(s);
  expect(care.careSuggestion(s, care.breathCareFrom('["embarazo"]'))).toEqual({ ...s, patternId: 'suave' });
  expect(care.careSuggestion(s, care.CARE_UNREADABLE).patternId).toBe('suave');
  expect(care.holdFreePattern('caja')).toBe('coherente');
  expect(care.holdFreePattern('suspiro')).toBe('suspiro');
});

it('no nombra la condición a quien la marcó ni inventa que marcó algo', () => {
  expect(care.holdNote('evitar')).not.toMatch(/embarazo|hipertensi/i);
  expect(care.swapNote('evitar')).toContain('por lo que marcaste en tu perfil');
  expect(care.swapNote('sin_dato')).not.toContain('perfil');
  expect(care.holdNote('sin_dato')).toBe(care.holdNote('libre'));
});

it('la noche va de 21:00 a 4:59', () => {
  expect([20, 21, 0, 4, 5].map(isNightHour)).toEqual([false, true, true, true, false]);
});
```

- [ ] **Step 2: Escribir las pruebas de enlace y duración**

`test/shared/breath-link.test.ts`:

```ts
import { expect, it } from 'vitest';
import { parseBreathLink } from '../../src/shared/breath/link';

it('lee un enlace completo', () => {
  expect(parseBreathLink('?p=478&t=night&m=3&go=1')).toEqual({
    patternId: '478',
    trigger: 'night',
    minutes: 3,
    autoGo: true,
  });
});

it('descarta valores desconocidos', () => {
  const none = { patternId: null, trigger: 'manual', minutes: null, autoGo: false };
  expect(parseBreathLink('')).toEqual(none);
  expect(parseBreathLink('?p=libre&t=x&m=7&go=1')).toEqual(none);
});

it('go=1 solo vale con SOS y noche', () => {
  expect(parseBreathLink('?p=suspiro&t=sos&go=1').autoGo).toBe(true);
  expect(parseBreathLink('?p=bajar&t=post_workout&go=1').autoGo).toBe(false);
  expect(parseBreathLink('?t=night&go=1').autoGo).toBe(false); // sin ritmo no hay qué iniciar
});
```

Agregar a `test/shared/breath-patterns.test.ts`:

```ts
it('duración inicial de cada ritmo', () => {
  expect(Object.fromEntries(PATTERN_IDS.map((id) => [id, defaultMinutes(id)]))).toEqual({
    caja: 3, '478': 3, suave: 3, suspiro: 1.5, coherente: 5, bajar: 3, activacion: 1, libre: 3,
  });
});
```

- [ ] **Step 3: Comprobar que fallan**

Run: `npx bun test --isolate test/shared/breath-care.test.ts test/shared/breath-link.test.ts test/shared/breath-patterns.test.ts`
Expected: FAIL, porque faltan los módulos y `defaultMinutes`.

- [ ] **Step 4: Implementar las firmas anteriores**

- `breathCareFrom` valida que el valor sea una lista o un JSON que contenga una lista; después usa `parseConditions`. `null`, `undefined` y texto vacío significan que no hay condiciones.
- `withoutHolds` valida con `isValidPhases`.
- Copiar estos textos sin cambios:

```ts
const HOLD_NOTE =
  'Lleva retención. Si tienes asma, problemas del corazón o respiratorios, o estás en embarazo, consulta antes.';
const HOLD_NOTE_PROFILE = 'Lleva retención. Por lo que marcaste en tu perfil, consulta antes de usarlo.';
const SWAP_NOTE = 'Elegimos un ritmo sin retener el aire.';
const SWAP_NOTE_PROFILE = 'Elegimos un ritmo sin retener el aire por lo que marcaste en tu perfil.';
```

- [ ] **Step 5: Comprobar que pasan**

Run: `npx bun test --isolate test/shared/breath-care.test.ts test/shared/breath-link.test.ts test/shared/breath-patterns.test.ts test/shared/breath-recommender.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/shared/breath test/shared/breath-care.test.ts test/shared/breath-link.test.ts test/shared/breath-patterns.test.ts docs/superpowers/specs/2026-12-27-respiracion-guiada-adaptativa-design.md docs/superpowers/plans/2026-12-27-respiracion-1-base-y-cuidado.md
git commit -m "feat(respiracion): reglas de cuidado, enlaces y duración inicial" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2: Cuidado en la sugerencia

**Files:**
- Create: `src/web/breath/use-care.ts`
- Modify: `src/web/breath/use-suggestion.ts`, `src/web/screens/Respiracion.tsx` (solo la llamada al hook)
- Test: `test/web/breath-care.test.tsx`

**Interfaces:**
- Consumes: `BreathCare`, `breathCareFrom`, `CARE_UNREADABLE`, `careSuggestion`.
- Produces: `loadBreathCare(): Promise<BreathCare>`, `useBreathCare(): BreathCare | null` (`null` mientras carga) y `useSuggestion(care: BreathCare | null): Recommendation | null`.

- [ ] **Step 1: Escribir las pruebas**

Usar `fake-indexeddb/auto` y limpiar `profile` antes de cada una.

```tsx
it('sin perfil no hay restricciones; un error de lectura sí es prudente', async () => {
  expect(await loadBreathCare()).toEqual({ holds: 'libre', hideActivation: false });
  await localDb.table('profile').put({ id: 'profile', conditions: '["embarazo"]' });
  expect(await loadBreathCare()).toEqual({ holds: 'evitar', hideActivation: true });
  const get = vi.spyOn(localDb.table('profile'), 'get').mockRejectedValueOnce(new Error('x'));
  expect(await loadBreathCare()).toEqual(CARE_UNREADABLE);
  get.mockRestore();
});

it('la sugerencia espera al cuidado y de noche evita la retención', async () => {
  const { result, rerender } = renderHook(({ care }) => useSuggestion(care), {
    initialProps: { care: null as BreathCare | null },
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(result.current).toBeNull();
  rerender({ care: { holds: 'evitar', hideActivation: true } });
  await waitFor(() => expect(result.current).toMatchObject({ patternId: 'suave', trigger: 'night', minutes: 3 }));
});
```

Usar relojes reales y simular `hourInTz` de `src/web/today` para que devuelva `22`; el resto del módulo queda igual.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/breath-care.test.tsx`
Expected: FAIL, porque no existe `use-care`.

- [ ] **Step 3: Implementar los hooks**

`useSuggestion` devuelve `null` si `care` es `null`; si no, pasa el resultado de `recommend` por `careSuggestion`. En `Respiracion`, llamar `const care = useBreathCare()` y `useSuggestion(care)`.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx bun test --isolate test/web/breath-care.test.tsx test/web/use-suggestion.test.ts test/web/respiracion.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/web/breath/use-care.ts src/web/breath/use-suggestion.ts src/web/screens/Respiracion.tsx test/web/breath-care.test.tsx
git commit -m "feat(respiracion): la sugerencia evita retenciones según el perfil" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3: Ánimo a la vista, duración y noche

**Files:**
- Modify: `src/web/screens/Respiracion.tsx`, `src/web/breath/BreathSettingsSheet.tsx`, `src/web/styles.css`
- Test: `test/web/respiracion.test.tsx`

**Interfaces:**
- Consumes: `parseBreathLink`, `BREATH_DURATIONS`, `defaultMinutes`, `isNightHour`, `useBreathCare`.
- Produces: región «Cómo llegas»; botón «Ajustar» en la sugerencia; botón y hoja «Ajustes». `BreathSettingsSheet` pierde `moodBefore` y `onMoodBefore`.

- [ ] **Step 1: Adaptar las pruebas actuales**

- Simular `../../src/web/breath/use-care` con un valor `vi.hoisted` que por defecto sea `{ holds: 'libre', hideActivation: false }` y se restablezca antes de cada prueba. Exportar también `loadBreathCare`.
- Agregar `const renderCaja = () => { const r = render(<Respiracion />); click(/Caja 4-4-4-4/); click('1 min'); return r; };`. Usarlo donde la prueba depende de Caja y 1 minuto.
- Cambiar «Ajustes y ánimo» por «Ajustes» y «Usar esta sugerencia» por «Ajustar».
- Elegir el ánimo desde la región «Cómo llegas», sin abrir la hoja. La línea de apoyo se busca en esa región.
- Las dos pruebas de Activación bloqueada esperan Coherente 5.5 y «5 min», no Caja.

- [ ] **Step 2: Escribir las pruebas nuevas**

```tsx
it('abre en Coherente 5.5 con 5 minutos y cada ritmo trae su duración', () => {
  render(<Respiracion />);
  const on = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
  expect(on(/Coherente 5\.5/)).toBe('true');
  expect(on('5 min')).toBe('true');
  click(/Suspiro fisiológico/);
  expect(on('90 s')).toBe('true');
  click(/Suave 4-6/);
  expect(on('3 min')).toBe('true');
  click('10 min');
  click(/Caja 4-4-4-4/);
  expect(on('10 min')).toBe('true'); // una duración elegida se respeta
});

it('el ánimo de arriba se guarda desde SOS sin ser obligatorio', async () => {
  render(<Respiracion />);
  fireEvent.click(within(screen.getByRole('region', { name: 'Cómo llegas' })).getByRole('button', { name: 'Regular' }));
  click('SOS · 90 s');
  tick(3100);
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'sos', mood_before: 3 });
});

it('cambiar la duración conserva el origen; cambiar el ritmo no', async () => {
  window.history.pushState({}, '', '/respiracion?p=suave&t=night&m=3');
  render(<Respiracion />);
  click('5 min');
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'night' });
  click('Listo');
  click(/Coherente 5\.5/);
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[1][1]).toMatchObject({ trigger_context: 'manual' });
});

it.each([
  [21, true],
  [4, true],
  [12, false],
])('a las %i h, el tema ámbar es %s y no cambia a media sesión', (hour, night) => {
  hourMock.mockReturnValue(hour);
  render(<Respiracion />);
  click('SOS · 90 s');
  tick(3200);
  hourMock.mockReturnValue(night ? 12 : 22);
  tick(5000);
  expect(!!document.querySelector('.breath-run.breath-night')).toBe(night);
});
```

`hourMock` reemplaza `hourInTz` de `src/web/today`; devuelve `12` por defecto.

- [ ] **Step 3: Comprobar que fallan**

Run: `npx bun test --isolate test/web/respiracion.test.tsx`
Expected: FAIL en las cuatro pruebas nuevas y en los textos cambiados.

- [ ] **Step 4: Implementar la pantalla**

- Orden: encabezado, ánimo, sugerencia, ritmos, duración, historial.
- La fila usa `MoodRow`, el título «¿Cómo llegas?» y la palabra «opcional». Con 1 o 2 muestra `CRISIS_RESOURCES_LINE`, salvo que la sugerencia ya la muestre.
- Guardar por separado `chosenMinutes: number | null`. La duración visible es `chosenMinutes`, la del enlace para su ritmo o `defaultMinutes`, en ese orden, con el tope del ritmo. Así, pasar por Activación no pierde una elección de 10 minutos.
- «Ajustar» carga la duración sugerida sin marcarla como elegida por la persona.
- Al empezar, guardar en estado si es noche: `catalog.night`, ritmo sustituido desde 4-7-8 o `isNightHour(hourInTz())`.
- Si Activación no está disponible, usar Coherente. Incluir `care.hideActivation` en esa condición y en la cuadrícula.
- Quitar de la hoja la sección de ánimo y sus propiedades.

- [ ] **Step 5: Comprobar pruebas y tipos**

Run: `npx bun test --isolate test/web/respiracion.test.tsx && npm run check`
Expected: PASS y sin errores.

- [ ] **Step 6: Commit**

```bash
git add src/web/screens/Respiracion.tsx src/web/breath/BreathSettingsSheet.tsx src/web/styles.css test/web/respiracion.test.tsx
git commit -m "feat(respiracion): ánimo a la vista, duración por ritmo y tema según la hora" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 4: Retenciones y enlaces

**Files:**
- Modify: `src/web/screens/Respiracion.tsx`, `src/web/breath/BreathSessionView.tsx`, `src/web/styles.css`
- Test: `test/web/respiracion-cuidado.test.tsx`

**Interfaces:**
- Consumes: todo lo producido por las tareas 1 a 3.
- Produces: `BreathSessionView` acepta `notice: string | null` y lo muestra solo durante la cuenta. `/respiracion?p=478&t=night&m=3&go=1` arranca al conocer el cuidado.

- [ ] **Step 1: Escribir las pruebas**

Usar los mismos mocks que `respiracion.test.tsx`. `careMock.value` puede ser `null`. Definir `const evitar = { holds: 'evitar', hideActivation: true } as const` y `const empezar = () => screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement`.

```tsx
it('sin condición: muestra la nota y deja empezar', () => {
  render(<Respiracion />);
  click(/Caja 4-4-4-4/);
  expect(screen.getByText(holdNote('libre'))).toBeTruthy();
  expect(empezar().disabled).toBe(false);
});

it('con condición: pide aceptar, no la nombra y ofrece otro ritmo', () => {
  careMock.value = evitar;
  render(<Respiracion />);
  click(/Caja 4-4-4-4/);
  expect(document.body.textContent).not.toMatch(/embarazo|hipertensi/i);
  expect(empezar().disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Lo entiendo' }));
  expect(empezar().disabled).toBe(false);
  click('Usar un ritmo sin retención');
  expect(screen.getByRole('button', { name: /Coherente 5\.5/ }).getAttribute('aria-pressed')).toBe('true');
  click(/Caja 4-4-4-4/);
  expect(empezar().disabled).toBe(true); // la aceptación no se hereda
});

it('modo libre: cambiar el ritmo borra la aceptación y el botón quita las retenciones', () => {
  careMock.value = evitar;
  render(<Respiracion />);
  click(/Modo libre/);
  const hold = screen.getByRole('slider', { name: 'Sostén lleno' });
  fireEvent.input(hold, { target: { value: '4' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Lo entiendo' }));
  fireEvent.input(hold, { target: { value: '8' } });
  expect(empezar().disabled).toBe(true);
  click('Usar un ritmo sin retención');
  expect((hold as HTMLInputElement).value).toBe('0');
  expect(empezar().disabled).toBe(false);
});

it.each([
  ['478', /Suave 4-6/],
  ['caja', /Coherente 5\.5/],
])('un enlace a %s abre su equivalente', (id, name) => {
  careMock.value = evitar;
  window.history.pushState({}, '', `/respiracion?p=${id}&t=manual&m=3`);
  render(<Respiracion />);
  expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: '3 min' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(swapNote('evitar'))).toBeTruthy();
});

it('perfil lento: el enlace nocturno espera y luego arranca sin retención, en ámbar y con aviso', async () => {
  careMock.value = null;
  window.history.pushState({}, '', '/respiracion?p=478&t=night&m=3&go=1');
  const r = render(<Respiracion />);
  tick(5000);
  expect(document.querySelector('.breath-run')).toBeNull();
  expect(empezar().disabled).toBe(true);
  careMock.value = evitar;
  r.rerender(<Respiracion />);
  await flush();
  expect(phaseText()).toBe('Prepárate');
  expect(screen.getByText(swapNote('evitar'))).toBeTruthy();
  expect(document.querySelector('.breath-night')).toBeTruthy();
  tick(3200);
  expect(screen.queryByText(swapNote('evitar'))).toBeNull();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'suave', trigger_context: 'night' });
});

it('SOS no espera al perfil', () => {
  careMock.value = null;
  render(<Respiracion />);
  click('SOS · 90 s');
  expect(phaseText()).toBe('Prepárate');
});

it('condiciones ilegibles: cambia el ritmo sin afirmar que marcó algo', () => {
  careMock.value = { holds: 'sin_dato', hideActivation: true };
  window.history.pushState({}, '', '/respiracion?p=478&t=night&m=3');
  render(<Respiracion />);
  expect(screen.getByText(swapNote('sin_dato'))).toBeTruthy();
  expect(document.body.textContent).not.toContain('marcaste en tu perfil');
});

it('Activación no aparece si el cuidado la oculta', async () => {
  vi.useRealTimers();
  careMock.value = evitar;
  await localDb.table('profile').put({ id: 'profile', birth_date: '1990-01-01' });
  render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 80));
  expect(screen.queryByRole('button', { name: /Activación suave/ })).toBeNull();
});
```

Agregar otra prueba con un ritmo guardado `4-2-6`: tras cargarlo, `holdNote('evitar')` está visible y «Empezar» está deshabilitado.

- [ ] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/respiracion-cuidado.test.tsx`
Expected: FAIL porque faltan nota, aceptación y sustitución.

- [ ] **Step 3: Implementar el cuidado**

- Con retención: `care === null` bloquea; `libre` solo informa; `evitar` y `sin_dato` piden aceptar. Activación conserva su aviso propio.
- La aceptación se borra al cambiar ritmo, segundos de Caja, un control libre o un ritmo guardado.
- El botón de sustitución usa `holdFreePattern`. En modo libre usa `withoutHolds`; si devuelve `null`, elige Suave. Conserva el origen.
- El enlace se resuelve una sola vez, al conocer el cuidado. La sustitución ocurre antes de permitir el arranque automático. SOS no espera.
- El aviso de sustitución se borra al elegir otro ritmo.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx bun test --isolate test/web/respiracion-cuidado.test.tsx test/web/respiracion.test.tsx test/web/breath-links.test.tsx && npm run check`
Expected: PASS y sin errores.

- [ ] **Step 5: Commit**

```bash
git add src/web/screens/Respiracion.tsx src/web/breath/BreathSessionView.tsx src/web/styles.css test/web/respiracion-cuidado.test.tsx
git commit -m "feat(respiracion): avisa y ofrece alternativa en los ritmos con retención" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5: Buenas noches

**Files:**
- Modify: `src/web/screens/BuenasNoches.tsx`, `src/web/styles.css`
- Test: `test/web/buenas-noches.test.tsx`

**Interfaces:**
- Consumes: `useBreathCare`, `holdFreePattern`, `RhythmDiagram`, `loadPrefs`, `getContext`, `ensureResumed`.
- Produces: enlace «Empezar» hacia `/respiracion?p=478&t=night&m=3&go=1`.

- [ ] **Step 1: Reemplazar la prueba del reloj**

Simular `useBreathCare` igual que en la tarea 3 y conservar la prueba de «Cerrar la noche».

```tsx
it('Empezar lleva a la sesión nocturna y guarda el ritual antes de salir', () => {
  render(<LocationProvider><BuenasNoches /></LocationProvider>);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Bajé la luz del cuarto' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mente inquieta' }));
  const link = screen.getByRole('link', { name: 'Empezar' });
  expect(link.getAttribute('href')).toBe('/respiracion?p=478&t=night&m=3&go=1');
  fireEvent.click(link);
  cleanup();
  render(<LocationProvider><BuenasNoches /></LocationProvider>);
  expect(screen.getByRole('checkbox', { name: 'Bajé la luz del cuarto' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('button', { name: 'Mente inquieta' }).getAttribute('aria-pressed')).toBe('true');
});

it('muestra el ritmo que de verdad empezará', () => {
  const r = render(<LocationProvider><BuenasNoches /></LocationProvider>);
  expect(screen.getByText('4-7-8 · 3 min')).toBeTruthy();
  careMock.value = { holds: 'evitar', hideActivation: true };
  r.rerender(<LocationProvider><BuenasNoches /></LocationProvider>);
  expect(screen.getByText('Suave 4-6 · 3 min')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Respirar' })).toBeNull();
});

it('lee un ritual antiguo con cyclesDone', () => {
  localStorage.setItem(
    'brazada.night_ritual',
    JSON.stringify({ date: '2026-12-26', checks: ['phone'], mood: null, cyclesDone: 4 }),
  );
  render(<LocationProvider><BuenasNoches /></LocationProvider>);
  expect(screen.getByRole('checkbox', { name: 'Dejé el celular en silencio' }).getAttribute('aria-checked')).toBe('true');
});
```

- [ ] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/buenas-noches.test.tsx`
Expected: FAIL porque no existe el enlace «Empezar».

- [ ] **Step 3: Sustituir el reloj**

- La tarjeta se titula «Respirar antes de dormir». Mientras se lee el perfil no muestra nombre ni diagrama, pero el enlace sí funciona.
- El toque guarda la lista y el ánimo. Si el sonido elegido no es `silencio`, también llama `ensureResumed(getContext())` cuando hay contexto. No impide la navegación.
- Quitar el estado y los estilos que solo usaba el reloj: `night-orb*`, `night-sec`, `night-phase-label` y `night-actions`. Conservar `night-btn`.
- Quitar el enlace «Respirar» del encabezado y dejar de escribir `cyclesDone`.

- [ ] **Step 4: Comprobar que pasan**

Run: `npx bun test --isolate test/web/buenas-noches.test.tsx test/web/back-navigation.test.tsx test/web/coach.test.tsx && npm run check`
Expected: PASS y sin errores.

- [ ] **Step 5: Commit**

```bash
git add src/web/screens/BuenasNoches.tsx src/web/styles.css test/web/buenas-noches.test.tsx
git commit -m "feat(buenas-noches): usa la sesión de Respiración y conserva el ritual" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 6: Textos legales y comprobación final

**Files:**
- Modify: `src/web/screens/AvisoSalud.tsx`, `src/web/screens/Privacidad.tsx`, `public/privacidad.html`
- Test: `test/web/legal-respiracion.test.tsx`

**Interfaces:**
- Consumes: el comportamiento terminado en las tareas 1 a 5.
- Produces: textos legales iguales en la app y en la página pública.

- [ ] **Step 1: Escribir las pruebas**

Agregar a `PRIVACY_PHRASES`:

```ts
/con tu sueño, ánimo, estrés, energía, entrenos de hoy y las condiciones de salud de tu perfil/,
```

Agregar a la prueba de Aviso de salud:

```ts
expect(text).toContain(
  'Si marcaste embarazo o hipertensión en tu perfil, sugerimos ritmos sin retener el aire. Es una regla prudente de la app, no una indicación médica.',
);
```

- [ ] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/legal-respiracion.test.tsx`
Expected: FAIL en las tres comprobaciones de texto.

- [ ] **Step 3: Actualizar los tres textos**

Usar las frases exactas de las pruebas. No cambiar `CONSENT_VERSION`: las condiciones ya se guardan para avisos de seguridad y este cálculo ocurre en el teléfono.

- [ ] **Step 4: Ejecutar todas las comprobaciones**

Run: `npm test && npm run check && npm run lint && npm run fmt:check && npm run build`
Expected: todo pasa. Si el formato falla, ejecutar `npm run fmt`, revisar el diff y repetir.

- [ ] **Step 5: Revisar en pantalla**

Con el servidor local, a 320 px y 375 px, comprobar:

1. La fila de ánimo y los avisos no se desbordan.
2. SOS empieza en un toque.
3. Caja muestra la nota correcta sin condición y con hipertensión.
4. Buenas noches empieza en un toque, en ámbar y con sonido si estaba elegido.
5. Atrás desde la sesión vuelve sin perder el ritual.
6. La consola no muestra errores.

TalkBack, vibración y audio en un teléfono Android real quedan anotados como pendientes si no hay equipo disponible.

- [ ] **Step 6: Commit**

```bash
git add src/web/screens/AvisoSalud.tsx src/web/screens/Privacidad.tsx public/privacidad.html test/web/legal-respiracion.test.tsx
git commit -m "docs(legal): explica el cuidado en los ritmos con retención" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```
