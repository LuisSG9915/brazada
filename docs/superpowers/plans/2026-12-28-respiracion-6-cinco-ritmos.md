# Respiración 6: cinco ritmos nuevos. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agregar cinco ritmos suaves a Respiración, con su indicación, su cuidado y un aviso de respirar suave.

**Architecture:** Los ritmos entran al catálogo que ya existe, así que el motor, los enlaces, el guardado y el historial los reciben sin cambios. La pantalla separa la cuadrícula según tengan retención o no, calculado de sus fases.

**Tech Stack:** TypeScript, Preact, Zod, Bun test, Testing Library.

**Spec:** [Cinco ritmos nuevos y prácticas intensas](../specs/2026-12-28-respiracion-ritmos-e-intensas-design.md), entrega 1 (sección 5).

## Global Constraints

- Sin migración, dependencias ni clips de voz nuevos.
- Los límites de `src/shared/breath/phases.ts` no cambian.
- Los cinco: `minorAllowed: true`, 3 minutos iniciales, sin entrada ni cierre.
- No entran en `recommender.ts`, en `DAY`/`NIGHT` de `learning.ts` ni en `GROWS` de `progress.ts`.
- Ningún texto habla de «falta de aire», trata una condición ni promete más eficacia.
- Un archivo de prueba: `npx bun test --isolate <archivo>`.
- Commits directos en `main`, terminados con `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Un enlace a un ritmo nuevo con retención, con hipertensión en el perfil: abre su equivalente y lo explica (tarea 2).
2. Muchas sesiones buenas de un ritmo nuevo: la sugerencia no cambia (tarea 1).
3. «Más rápido» repetido en Labios fruncidos: se detiene en un ciclo de 4 s (tarea 1).
4. Guía de vía aérea apagada: tampoco salen las indicaciones nuevas (tarea 2).
5. Menor o perfil sin fecha de nacimiento: ve los cinco ritmos y sigue sin ver Activación (tarea 2).

## Archivos

| Archivo | Cambio |
|---|---|
| `src/shared/breath/patterns.ts` | Ids, catálogo e indicaciones propias |
| `src/shared/breath/care.ts` | Equivalentes sin retención |
| `src/web/screens/Respiracion.tsx` | Grupos y aviso |
| `src/web/styles.css` | Título de grupo, si hace falta |
| `test/shared/breath-patterns.test.ts`, `breath-care.test.ts`, `breath-learning.test.ts` | Reglas |
| `test/web/respiracion.test.tsx`, `respiracion-cuidado.test.tsx` | Pantalla |

### Task 1: Catálogo y cuidado

**Files:**
- Modify: `src/shared/breath/patterns.ts`, `src/shared/breath/care.ts`
- Test: `test/shared/breath-patterns.test.ts`, `test/shared/breath-care.test.ts`, `test/shared/breath-learning.test.ts`

**Interfaces:**
- Produces: `CatalogPatternId` y `PATTERN_IDS` con `abdominal`, `labios`, `pausa_breve`, `descanso_exhalar`, `oceanica`; `BreathPattern.hints?: Partial<Record<PhaseType, string>>`; `airwayHint` conserva su firma.

- [x] **Step 1: Escribir las pruebas que fallan**

En `breath-patterns.test.ts`, agregar los cinco ids a la lista esperada de `PATTERN_IDS`, y `3` para cada uno en la prueba de `defaultMinutes`. Además:

```ts
it('los cinco ritmos nuevos tienen los tiempos del diseño', () => {
  const secs = (id: CatalogPatternId) => BREATH_PATTERNS[id].phases.map((p) => [p.type, p.ms / 1000]);
  expect(secs('abdominal')).toEqual([['inhale', 3], ['exhale', 4]]);
  expect(secs('labios')).toEqual([['inhale', 2], ['exhale', 4]]);
  expect(secs('pausa_breve')).toEqual([['inhale', 4], ['hold', 2], ['exhale', 6]]);
  expect(secs('descanso_exhalar')).toEqual([['inhale', 5], ['exhale', 5], ['hold', 2]]);
  expect(secs('oceanica')).toEqual([['inhale', 5], ['exhale', 5]]);
});

it('la indicación propia sustituye a la general solo en su fase', () => {
  expect(airwayHint('abdominal', 'inhale')).toBe('Por la nariz, hacia el abdomen');
  expect(airwayHint('abdominal', 'exhale')).toBe('Por la nariz');
  expect(airwayHint('labios', 'inhale')).toBe('Por la nariz');
  expect(airwayHint('labios', 'exhale')).toBe('Como si soplaras una vela sin apagarla');
  expect(airwayHint('oceanica', 'inhale')).toBe('Con un roce suave en la garganta');
  expect(airwayHint('oceanica', 'exhale')).toBe('Con un roce suave en la garganta');
  expect(airwayHint('pausa_breve', 'hold')).toBeNull();
});

it('Labios fruncidos no se acelera por debajo de 4 s', () => {
  expect(applyTempo(BREATH_PATTERNS.labios.phases, -1000)).not.toBeNull();
  expect(applyTempo(BREATH_PATTERNS.labios.phases, -1500)).toBeNull();
});
```

En `breath-care.test.ts`:

```ts
it('los ritmos nuevos con retención tienen equivalente', () => {
  expect(holdFreePattern('pausa_breve')).toBe('suave');
  expect(holdFreePattern('descanso_exhalar')).toBe('coherente');
});
```

En `breath-learning.test.ts`, con los ayudantes del archivo: tres sesiones de `abdominal` con ánimo 2 a 5 y tres de `coherente` con 3 a 3. `withLearning` devuelve el mismo `patternId` y `reason` que la regla.

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/shared/breath-patterns.test.ts test/shared/breath-care.test.ts test/shared/breath-learning.test.ts`
Expected: FAIL en los ids, tiempos, indicaciones y equivalentes. La de aprendizaje puede pasar ya: fija que siga así.

- [x] **Step 3: Implementar el catálogo**

En `PATTERN_IDS`, los ids nuevos van antes de `libre`. Entradas de `BREATH_PATTERNS`:

| Id | `label` | `intent` | `airway` | `description` |
|---|---|---|---|---|
| `abdominal` | Para empezar 3-4 | `calmar` | nariz / nariz | Lleva el aire al abdomen, sin esfuerzo ni pausas. Un buen primer ritmo. |
| `labios` | Labios fruncidos 2-4 | `recuperar` | nariz / boca | Inhala por la nariz y suelta el aire despacio, con los labios casi cerrados. |
| `pausa_breve` | Pausa breve 4-2-6 | `calmar` | nariz / nariz | Una pausa corta y cómoda antes de una exhalación larga. |
| `descanso_exhalar` | Descanso al exhalar 5-5-2 | `equilibrio` | nariz / nariz | Respiración pareja con un descanso corto después de soltar el aire. |
| `oceanica` | Oceánica 5-5 | `enfoque` | nariz / nariz | Respiración pareja con un sonido muy suave en la garganta, que solo oyes tú. |

`airwayHint` devuelve `null` en `hold`, luego `hints[type]` si existe y, si no, el texto actual. Agregar los dos equivalentes a `HOLD_FREE` en `care.ts`.

- [x] **Step 4: Comprobar que pasan, también el esquema y los enlaces**

Run: `npx bun test --isolate test/shared && npm run check`
Expected: PASS y sin errores de tipos. Si otra prueba fija la lista de `patternsByIntent`, agregar ahí los ids nuevos.

- [x] **Step 5: Commit**

```bash
git add src/shared/breath/patterns.ts src/shared/breath/care.ts test/shared
git commit -m "feat(respiracion): cinco ritmos suaves nuevos en el catálogo"
```

### Task 2: Pantalla

**Files:**
- Modify: `src/web/screens/Respiracion.tsx`, `src/web/styles.css`
- Test: `test/web/respiracion.test.tsx`, `test/web/respiracion-cuidado.test.tsx`

**Interfaces:**
- Consumes: ids y `airwayHint` de la tarea 1; `hasHolds(phases)` de `care.ts`.

- [x] **Step 1: Escribir las pruebas que fallan**

En `respiracion.test.tsx`:

```ts
it('separa los ritmos según tengan retención', () => {
  render(<Respiracion />);
  const names = (group: string) =>
    [...screen.getByRole('group', { name: group }).querySelectorAll('.breath-pattern-name')].map((n) => n.textContent);
  expect(names('Sin retener el aire')).toEqual([
    'Para empezar 3-4', 'Suave 4-6', 'Suspiro fisiológico', 'Labios fruncidos 2-4',
    'Coherente 5.5', 'Oceánica 5-5', 'Bajar tras entrenar',
  ]);
  expect(names('Con retención')).toEqual([
    'Pausa breve 4-2-6', 'Descanso al exhalar 5-5-2', 'Caja 4-4-4-4', '4-7-8',
  ]);
  expect(names('A tu medida')).toEqual(['Modo libre']);
});
```

Esa prueba usa un perfil sin fecha de nacimiento: cubre que Activación siga oculta. En la prueba actual del adulto confirmado, comprobar que Activación es la última de «Sin retener el aire».

Más pruebas en el mismo archivo:

- `'avisa de respirar suave antes de empezar'`: existe «Respira suave, sin llenar al máximo. Si te mareas, vuelve a tu ritmo normal.»; con `?p=suspiro&t=sos&go=1` la sesión arranca igual que hoy.
- `'Labios fruncidos muestra su indicación al exhalar'`: tras la cuenta y 2 s, `.breath-hint` dice «Como si soplaras una vela sin apagarla». Con la guía apagada en Ajustes, `.breath-hint` no existe.
- `'guarda un ritmo nuevo'`: Oceánica durante 1 min guarda `pattern: 'oceanica'`, `cycles: 6`, `rate_guided: 6`, sin `custom_phases`; al volver, el historial muestra «Oceánica 5-5».

En `respiracion-cuidado.test.tsx`, con `holds: 'evitar'`:

- `?p=descanso_exhalar&m=3` abre con Coherente 5.5 elegido, 3 min y «Elegimos un ritmo sin retener el aire por lo que marcaste en tu perfil.»
- Elegir Pausa breve deja «Empezar» desactivado hasta marcar «Lo entiendo»; «Usar un ritmo sin retención» elige Suave 4-6.

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/respiracion.test.tsx test/web/respiracion-cuidado.test.tsx`
Expected: FAIL en los grupos, el aviso y los ritmos que aún no están en la cuadrícula.

- [x] **Step 3: Implementar**

- `CATALOG_ORDER`: `abdominal, suave, suspiro, labios, coherente, oceanica, bajar, activacion, pausa_breve, descanso_exhalar, caja, 478`.
- Tres grupos con `<h3>` visible, cada uno con su `.breath-grid` y `role="group"` nombrado por el título. Los dos primeros salen de filtrar `visibleCatalog` con `hasHolds`; Modo libre va en el tercero. Sustituyen al grupo «Protocolos de respiración».
- El aviso va entre «¿Cómo llegas?» y «Sugerido ahora», para que se lea antes de cualquier botón de empezar. Usa `role="note"` y la clase `breath-care-note`; sin casilla.

- [x] **Step 4: Comprobar que pasan**

Run: `npx bun test --isolate test/web/respiracion.test.tsx test/web/respiracion-cuidado.test.tsx`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add src/web/screens/Respiracion.tsx src/web/styles.css test/web
git commit -m "feat(respiracion): ritmos en grupos y aviso de respirar suave"
```

### Task 3: Verificación de la entrega

- [x] **Step 1: Suite completa**

Run: `npm test && npm run check && npm run lint && npm run fmt:check && npm run build`
Expected: todo pasa.

- [x] **Step 2: Revisar en el navegador a 320 px y en tema claro y oscuro**

Los títulos y nombres largos no se cortan ni desbordan; una sesión de Labios fruncidos y otra de Descanso al exhalar muestran bien fases, indicación y diagrama.

- [x] **Step 3: Marcar las tareas de este plan y hacer commit**

```bash
git add docs/superpowers/plans/2026-12-28-respiracion-6-cinco-ritmos.md
git commit -m "docs(respiracion): cierra el plan de los cinco ritmos"
```
