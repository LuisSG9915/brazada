# Respiración 7: prácticas intensas. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ofrecer cuatro prácticas intensas a personas adultas, con riesgos y confirmación cada vez, y con salida inmediata de cualquier retención.

**Architecture:** Una lista de ids aparte, un reloj por pasos puro y una pantalla propia en `/respiracion/intensas`. Los ritmos suaves no conocen las intensas; solo el esquema de guardado y los títulos del historial aceptan ambas listas.

**Tech Stack:** TypeScript, Preact, Zod, Dexie, Bun test, Vitest (worker), Testing Library.

**Spec:** [Cinco ritmos nuevos y prácticas intensas](../specs/2026-12-28-respiracion-ritmos-e-intensas-design.md), entrega 2 (secciones 6 a 8).

## Global Constraints

- Sin migración, dependencias ni clips de voz nuevos.
- `PATTERN_IDS`, `BREATH_PATTERNS` y los límites de `phases.ts` no cambian.
- Retención: 30, 45, 60 o 90 s. Empieza en 30 en cada visita; no se recuerda ni se guarda.
- Sin pausa, «+2 min», cambio de ritmo, voz, fondo sonoro, récords ni «Otra vez».
- Ningún texto usa «Wim Hof» ni «Holotrópica», ni presenta una práctica como segura o como tratamiento.
- A quien marcó una condición no se le nombra en pantalla.
- Un archivo de prueba: `npx bun test --isolate <archivo>`.
- Commits directos en `main`, terminados con `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Decisiones de este plan

- **Toma de aire en Apnea:** los últimos 4 s de cada descanso dicen «Inhala cómodo, sin llenar al máximo». Así no cambian los totales del diseño.
- **Retención de recuperación:** «Respirar ya» también aparece en los 15 s con aire de Rondas y pasa al descanso.
- **Atrás** durante una práctica equivale a «Parar».
- **Sin campana ni vibración:** si las dos están apagadas, se avisa antes de empezar: «Con sonido y vibración apagados, no cierres los ojos: no sabrás cuándo termina cada paso.»
- **Cuenta 3-2-1:** se conserva y no cuenta en el total. Si la app pasa al fondo durante la cuenta, se cancela y no se guarda.
- **Ánimo:** solo se pregunta al terminar.

## Review Focus

1. Doble toque en «Respirar ya»: termina esa retención y no se salta el paso siguiente (tarea 2).
2. Hora del teléfono atrasada o dato dañado: Apnea no se desbloquea antes de tiempo ni queda bloqueada para siempre (tarea 3).
3. Teléfono bloqueado a media retención: al volver, la práctica terminó y se guardó solo el tiempo hasta el bloqueo (tarea 4).
4. Atrás a media retención: termina y muestra el resumen, sin salir de la app (tarea 5).
5. Perfil que tarda en leerse: no se ve ni se puede empezar nada antes de conocerlo (tarea 5).

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `src/shared/breath/intense.ts` (nuevo) | Ids, textos, opciones y pasos |
| `src/shared/breath/intense-session.ts` (nuevo) | Reloj por pasos |
| `src/shared/breath/intense-guard.ts` (nuevo) | Quién puede entrar y espera de Apnea |
| `src/web/breath/intense-store.ts` (nuevo) | Hora de la última práctica, en el teléfono |
| `src/web/breath/use-intense-run.ts` (nuevo) | Cuenta, bucle, campana, vibración y paso al fondo |
| `src/web/breath/IntenseSessionView.tsx` (nuevo) | Pantalla durante la práctica |
| `src/web/screens/RespiracionIntensa.tsx` (nuevo) | Lista, aviso, arranque, guardado y resumen |
| `src/shared/entities.ts`, `src/web/breath/BreathHistoryCard.tsx` | Aceptar y nombrar las intensas |
| `src/web/screens/Respiracion.tsx`, `src/web/app.tsx`, `src/web/back.ts` | Fila de entrada, ruta y regreso |
| `src/web/screens/AvisoSalud.tsx`, `src/web/screens/Privacidad.tsx`, `src/web/styles.css` | Textos legales y estilos |

### Task 1: Ids, guardado e historial

**Files:**
- Create: `src/shared/breath/intense.ts`
- Modify: `src/shared/entities.ts`, `src/web/breath/BreathHistoryCard.tsx`, y los usos de `savedRow.pattern` en `src/web/screens/Respiracion.tsx`
- Test: `test/shared/practice-log-schema.test.ts`, `test/shared/breath-link.test.ts`, `test/web/respiracion.test.tsx`, `test/worker/sync.test.ts`

**Interfaces:**
- Produces: `INTENSE_IDS = ['rondas', 'apnea', 'kapalabhati', 'conectada'] as const`; `type IntenseId`; `INTENSE: Record<IntenseId, { label: string; description: string; risk: string; hasHold: boolean }>`.

- [x] **Step 1: Escribir las pruebas que fallan**

- Esquema: acepta cada id de `INTENSE_IDS` y sigue rechazando `'otro'`.
- Esquema: `PATTERN_IDS` no contiene ningún id de `INTENSE_IDS`.
- Enlace: `parseBreathLink('?p=rondas&t=sos&go=1')` da `patternId: null` y `autoGo: false`, igual con los otros tres.
- Historial: una fila `kapalabhati` se muestra como «Kapalabhati», y una `rondas`, como «Rondas con retención».
- Worker: una fila `practice_log` con `pattern: 'apnea'` se sincroniza y vuelve igual, con `practiceMut`, que ya está en ese archivo.

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/shared/practice-log-schema.test.ts test/shared/breath-link.test.ts test/web/respiracion.test.tsx; npx vitest run test/worker/sync.test.ts`
Expected: FAIL por el módulo que falta y el id rechazado.

- [x] **Step 3: Implementar**

`pattern: z.enum([...PATTERN_IDS, ...INTENSE_IDS])`. `patternTitle` busca en `BREATH_PATTERNS` y luego en `INTENSE`. Donde la pantalla de Respiración pasa `savedRow.pattern` a funciones de `PatternId`, usa su `patternId`, que es el mismo ritmo.

| Id | `label` | `description` | `risk` |
|---|---|---|---|
| `rondas` | Rondas con retención | Tres rondas de respiración rápida y pausa sin aire. | Puede hacerte perder el conocimiento, incluso sin sentir antes que te falta el aire. También puede causar mareo, hormigueo o calambres. |
| `apnea` | Apnea en seco | Seis retenciones iguales con descansos cada vez más cortos. | Aguantar la respiración puede hacerte perder el conocimiento sin aviso. Nunca la practiques en el agua ni después de respirar rápido. |
| `kapalabhati` | Kapalabhati | Tres rondas de exhalaciones cortas y firmes con el abdomen. | Puede causar mareo, subir la presión y, en casos raros, lesionar un pulmón. No la hagas con hernia. |
| `conectada` | Respiración conectada | Cinco minutos de respiración continua, sin pausas. | Puede causar mareo, hormigueo, calambres o emociones intensas. Si algo te asusta, para. |

`hasHold` es `true` en `rondas` y `apnea`.

- [x] **Step 4: Comprobar que pasan**

Run: el comando del paso 2 y `npm run check`
Expected: PASS y sin errores de tipos.

- [x] **Step 5: Commit** — `feat(respiracion): guarda y nombra las prácticas intensas`

### Task 2: Pasos y reloj

**Files:**
- Modify: `src/shared/breath/intense.ts`
- Create: `src/shared/breath/intense-session.ts`
- Test: `test/shared/breath-intense.test.ts`

**Interfaces:**
- Consumes: `IntenseId`; `Phase` de `phases.ts`; `stateAt` y `cycleMs` de `engine.ts`.
- Produces:

```ts
export const HOLD_OPTIONS = [30, 45, 60, 90] as const;
export type HoldSec = (typeof HOLD_OPTIONS)[number];
export type Step = {
  kind: 'respirar' | 'retener' | 'recuperar' | 'normal';
  round: number; // desde 1; 0 en la preparación de Apnea y en el cierre
  rounds: number;
  ms: number;
  phases: Phase[] | null; // null: sin ritmo guiado
  lungs: 'vacio' | 'lleno' | null; // solo en 'retener'
};
export function buildSteps(id: IntenseId, holdSec: HoldSec): Step[];
export function stepsMs(steps: readonly Step[]): number;

export type IntenseState = {
  stepIdx: number; step: Step; stepRemainingMs: number;
  phase: Phase | null; phaseRemainingMs: number; level: number;
  breath: number; // respiración en curso del paso, desde 1; 0 sin ritmo
  canRelease: boolean;
  elapsedMs: number; remainingMs: number; done: boolean;
  breaths: number; // completas en pasos 'respirar'
  holds: number; // pasos 'retener' iniciados
};
export type IntenseSession = { start(): void; release(): void; state(): IntenseState };
export function createIntenseSession(o: { steps: Step[]; now?: () => number }): IntenseSession;
```

- [x] **Step 1: Escribir las pruebas que fallan**

```ts
it.each([
  ['rondas', 30, 516], ['rondas', 90, 696],
  ['apnea', 30, 660], ['apnea', 90, 1020],
  ['kapalabhati', 30, 240], ['conectada', 30, 360],
] as const)('%s con %i s dura %i s', (id, hold, total) => {
  expect(stepsMs(buildSteps(id, hold))).toBe(total * 1000);
});

it('los descansos de Apnea son cada vez más cortos', () => {
  const normal = buildSteps('apnea', 30).filter((s) => s.kind === 'normal').map((s) => s.ms / 1000);
  expect(normal).toEqual([120, 90, 75, 60, 45, 30, 60]);
});

it('ninguna retención pasa de 90 s y todas terminan con 60 s normales', () => {
  for (const id of INTENSE_IDS)
    for (const h of HOLD_OPTIONS) {
      const steps = buildSteps(id, h);
      expect(Math.max(0, ...steps.filter((s) => s.kind === 'retener').map((s) => s.ms))).toBeLessThanOrEqual(90_000);
      expect(steps.at(-1)).toMatchObject({ kind: 'normal', ms: 60_000 });
    }
  expect(() => buildSteps('apnea', 120 as HoldSec)).toThrow(RangeError);
});
```

Reloj, con `now` controlado y Rondas de 30 s:

- A los 89.9 s: `respirar`, `breath: 30`, `canRelease: false`. A los 90 s: `retener`, `lungs: 'vacio'`, `canRelease: true`, `breaths: 30`, `holds: 1`.
- `release()` a los 100 s pasa a `recuperar`; `remainingMs` baja exactamente 20 s; `elapsedMs` sigue en 100 s.
- Doble `release()` seguido: sigue en `recuperar`, fase `inhale`.
- En la fase `hold` de `recuperar`, `canRelease: true`; `release()` pasa a `normal`.
- `release()` en `respirar`, `normal` o tras terminar no hace nada.
- Sin `release()`, la retención termina sola a los 30 s.
- Un salto de reloj de 200 s cae en el paso correcto. Uno mayor que el total da `done: true`, `elapsedMs` igual al total y `breaths: 90`.
- Conectada completa: `breaths: 75`, `holds: 0`. Kapalabhati: `breaths: 90`. Apnea: `breaths: 0`, `holds: 6`.

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/shared/breath-intense.test.ts`
Expected: FAIL por módulos o funciones que faltan.

- [x] **Step 3: Implementar**

Fases en ms:

| Paso | Fases |
|---|---|
| Rondas, respirar × 30 | inhala 1500, exhala 1500 |
| Rondas, recuperar × 1 | inhala 3000, sostén 15000, exhala 4000 |
| Kapalabhati, respirar × 30 | exhala 300, inhala 700 |
| Conectada, respirar × 75 | inhala 2000, exhala 2000 |

Descansos entre rondas: 15 s en Rondas y 45 s en Kapalabhati; ninguno después de la última, solo el cierre de 60 s. `release()` guarda como duración del paso el tiempo ya transcurrido en él, y todo lo demás sale de sumar duraciones. `stateAt` no valida límites, así que sirve para estas fases sin tocar `phases.ts`.

- [x] **Step 4: Comprobar que pasan**

Run: el mismo comando.
Expected: PASS.

- [x] **Step 5: Commit** — `feat(respiracion): reloj por pasos para las prácticas intensas`

### Task 3: Quién puede entrar y espera de Apnea

**Files:**
- Create: `src/shared/breath/intense-guard.ts`, `src/web/breath/intense-store.ts`
- Test: `test/shared/breath-intense-guard.test.ts`, `test/web/intense-store.test.ts`

**Interfaces:**
- Consumes: `BreathCare` de `care.ts`; `IntenseId`.
- Produces:

```ts
export type IntenseAccess = 'cargando' | 'no_adulto' | 'perfil' | 'sin_dato' | 'ok';
export function intenseAccess(adult: boolean | null | 'loading', care: BreathCare | null): IntenseAccess;
export const APNEA_WAIT_MS = 1_800_000;
export function apneaWaitMs(lastFastAt: number | null, now: number): number; // 0 = libre
// intense-store.ts
export function noteIntenseStart(id: IntenseId, now?: number): void; // Apnea no se anota
export function lastFastAt(now?: number): number | null;
```

- [x] **Step 1: Escribir las pruebas que fallan**

- `intenseAccess`: `loading` o `care` nulo da `cargando`; `false` o `null` da `no_adulto`, aunque `care` siga cargando; `evitar` da `perfil`; `sin_dato` da `sin_dato`; adulto con `libre` da `ok`.
- `apneaWaitMs(null, t)` es 0; justo al iniciar, 1 800 000; a los 29:59, 1000; a los 30:00, 0; con una hora futura, nunca más de 1 800 000.
- Almacén: sin dato devuelve `null`; anota Rondas, Kapalabhati y Conectada, no Apnea.
- Almacén: con texto dañado, lectura que falla u hora futura devuelve `now` y lo guarda como nueva hora. Una segunda lectura 10 min después devuelve la misma hora, así que la espera termina.
- Almacén: si `setItem` falla, la hora se conserva en memoria mientras la app siga abierta.

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/shared/breath-intense-guard.test.ts test/web/intense-store.test.ts`
Expected: FAIL por módulos que faltan.

- [x] **Step 3: Implementar** con la clave `breath-intense-last` y milisegundos desde 1970.

- [x] **Step 4: Comprobar que pasan** con el mismo comando. Expected: PASS.

- [x] **Step 5: Commit** — `feat(respiracion): límites de acceso a las prácticas intensas`

### Task 4: La práctica en marcha

**Files:**
- Create: `src/web/breath/use-intense-run.ts`, `src/web/breath/IntenseSessionView.tsx`
- Modify: `src/web/styles.css`
- Test: `test/web/intense-run.test.tsx`

**Interfaces:**
- Consumes: `createIntenseSession`, `buildSteps`, `createBreathSound`, `playHaptic`, `useWakeLock`, `useBackHandler`.
- Produces:

```ts
export type IntenseSummary = { activeMs: number; breaths: number; holds: number; completed: boolean };
export function useIntenseRun(o: {
  bell: boolean; haptics: boolean;
  onFinish: (s: IntenseSummary) => void;
}): {
  stage: 'idle' | 'countdown' | 'running' | 'done';
  count: number; state: IntenseState | null;
  start(steps: Step[]): void; release(): void; stop(): void; reset(): void;
  audioBlocked: boolean; retryAudio(): void;
  circleRef: RefObject<HTMLDivElement>;
};
export function IntenseSessionView(p: { run: ReturnType<typeof useIntenseRun>; id: IntenseId }): JSX.Element;
```

- [x] **Step 1: Escribir las pruebas que fallan**

Con los mismos dobles de audio y relojes falsos de `test/web/respiracion.test.tsx`:

- La cuenta dura 3 s y luego empieza el primer paso.
- «Respirar ya» solo existe durante una retención; un toque muestra «Inhala» sin confirmación.
- «Parar» existe en la cuenta y en todos los pasos, y llama `onFinish` una sola vez con `completed: false`.
- Al ocultarse la app a los 100 s de Rondas: `onFinish` con `activeMs` cercano a 100 000 y `holds: 1`. Al volver no continúa.
- Al ocultarse durante la cuenta: vuelve a `idle` y no llama `onFinish`.
- Campana y vibración al cambiar de paso; ninguna si están apagadas. Nunca se inicia oleaje ni acorde.
- Audio bloqueado: aparece «Audio bloqueado — toca para activar» y el reloj sigue.
- No existen «Pausa», «+2 min», «Más rápido» ni controles de voz.
- El lector anuncia cada cambio de paso una vez; no lee segundos ni respiraciones.
- Con movimiento reducido, el círculo no se escala y se lee «Respiración 5 de 30».

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/intense-run.test.tsx`
Expected: FAIL por módulos que faltan.

- [x] **Step 3: Implementar**

Audio: `prepare()` dentro del toque, `start('campana')`, `bell('start')` al cambiar de paso y `bell('end')` al completar. Vibración al cambiar de paso: `hold` en retención, `inhale` en respirar y recuperar, `exhale` en normal.

Texto principal y ayuda de cada paso:

| Paso | Texto | Ayuda |
|---|---|---|
| Rondas, respirar | Inhala / Exhala | Respiración N de 30 |
| Retener en vacío | Sin aire | Respira en cuanto lo necesites |
| Recuperar | Inhala / Sostén / Exhala | Un respiro completo |
| Apnea, retener | Sostén | Respira en cuanto lo necesites |
| Apnea, normal | Respira normal | No respires de más para aguantar |
| Apnea, últimos 4 s antes de retener | Inhala cómodo | Sin llenar al máximo |
| Kapalabhati, respirar | Exhala corto | N de 30 |
| Conectada, respirar | Inhala / Exhala | Respiración N de 75 |
| Otro descanso | Respira normal | Deja que el aire vaya solo |
| Cierre | Respira normal | Quédate donde estás |

La cabecera muestra «Ronda 2 de 3» o «Retención 2 de 6». «Respirar ya» ocupa todo el ancho abajo, con al menos 5 rem de alto; «Parar» queda arriba y separado, para no confundirlos con los ojos cerrados. A 320 px deben caber ambos sin desplazarse.

- [x] **Step 4: Comprobar que pasan** con el mismo comando. Expected: PASS.

- [x] **Step 5: Commit** — `feat(respiracion): sesión guiada para prácticas intensas`

### Task 5: Pantalla, aviso y guardado

**Files:**
- Create: `src/web/screens/RespiracionIntensa.tsx`
- Modify: `src/web/screens/Respiracion.tsx`, `src/web/app.tsx`, `src/web/back.ts`, `src/web/styles.css`
- Test: `test/web/respiracion-intensa.test.tsx`, `test/web/respiracion.test.tsx`, `test/web/back-navigation.test.tsx`

**Interfaces:**
- Consumes: todo lo anterior; `isConfirmedAdultProfile`, `useBreathCare`, `loadPrefs`, `hapticsSupported`, `save`, `syncNow`, `MoodRow`, `CRISIS_RESOURCES_LINE`.

- [x] **Step 1: Escribir las pruebas que fallan**

Acceso:

- Cargando: no hay prácticas ni «Empezar».
- Sin fecha de nacimiento o menor: «Solo para mayores de 18 años».
- Embarazo o hipertensión: «No disponible por lo que marcaste en tu perfil», sin nombrar la condición ni ofrecer continuar.
- Perfil ilegible: «No pudimos leer tu perfil, así que no podemos abrir estas prácticas».

Aviso:

- «Empezar» se activa solo con las dos casillas. Cambiar de práctica las borra; tras terminar y tocar «Listo», también.
- Cada práctica muestra su riesgo y «En el agua o manejando puede ser mortal».
- La retención aparece solo en Rondas y Apnea, con 30 s elegido. Elegir 90 s muestra 11:36 y 17:00. Al cambiar de práctica vuelve a 30 s.
- Con sonido «Silencio» y vibración apagada aparece el aviso de no cerrar los ojos.
- Tras empezar y parar Conectada a los 5 s, Apnea muestra «Espera un rato: no conviene aguantar la respiración después de respirar rápido» y no empieza. A los 30 min, con la pantalla abierta, se libera.

Guardado y final:

- Conectada completa guarda `{ kind: 'respiracion', pattern: 'conectada', duration_sec: 360, minutes: 6, cycles: 75, rate_guided: 15, trigger_context: 'manual' }`.
- Rondas guarda `cycles: 90`, sin `rate_guided`. Apnea, `cycles: 6`, sin `rate_guided`. Kapalabhati, `cycles: 90`, sin `rate_guided`.
- Ninguna fila lleva `custom_phases` ni un campo con la retención.
- Menos de 30 s no guarda y lo dice.
- El final muestra «Quédate sentado/a un momento antes de levantarte» y la pregunta de ánimo, sin ciclos, tiempos ni «Otra vez». Ánimo 1 o 2 muestra la línea de apoyo y actualiza la misma fila.
- Atrás a media retención muestra ese final y no cambia de ruta.

Entrada:

- En Respiración, un adulto sin condiciones ve el enlace «Prácticas intensas · Solo adultos, con riesgos» a `/respiracion/intensas`. Menor, sin fecha o cargando: no aparece. Con condición o perfil ilegible sí aparece y la pantalla explica el motivo.
- `/respiracion?p=rondas&t=sos&go=1` abre Coherente 5.5 sin empezar.
- `parentRouteFor('/respiracion/intensas')` es `/respiracion`.

- [x] **Step 2: Comprobar que fallan**

Run: `npx bun test --isolate test/web/respiracion-intensa.test.tsx test/web/respiracion.test.tsx test/web/back-navigation.test.tsx`
Expected: FAIL por la pantalla, el enlace y la ruta que faltan.

- [x] **Step 3: Implementar**

Textos de las casillas:

1. «Estoy sentado/a o acostado/a, lejos del agua, sin manejar y con alguien cerca.»
2. «No tengo problemas del corazón o pulmonares, presión alta, epilepsia, glaucoma, pánico, embarazo, cirugía reciente ni desmayos previos.»

`noteIntenseStart` se llama al tocar «Empezar», antes de la cuenta. El manejador de arranque vuelve a comprobar acceso, casillas y espera de Apnea; no confía solo en el botón desactivado. `minutes` y `duration_sec` se calculan como en `persist` de `Respiracion.tsx`. La ruta se carga con `lazy`, junto a la de Respiración. El enlace va después del historial.

- [x] **Step 4: Comprobar que pasan** con el mismo comando. Expected: PASS.

- [x] **Step 5: Commit** — `feat(respiracion): pantalla de prácticas intensas con aviso y confirmación`

### Task 6: Textos legales y verificación

**Files:**
- Modify: `src/web/screens/AvisoSalud.tsx`, `src/web/screens/Privacidad.tsx`, `docs/superpowers/specs/2026-12-28-respiracion-ritmos-e-intensas-design.md`
- Test: `test/web/legal-respiracion.test.tsx`

- [x] **Step 1: Escribir las pruebas que fallan**

Las dos pantallas contienen exactamente:

- Aviso de salud: «Las prácticas intensas (Rondas con retención, Apnea en seco, Kapalabhati y Respiración conectada) son opcionales y solo para personas adultas. Pueden causar mareo, calambres o pérdida del conocimiento sin aviso. En el agua o manejando pueden ser mortales. No las hagas a solas ni con problemas del corazón o pulmonares, presión alta, epilepsia, glaucoma, pánico, embarazo, cirugía reciente o desmayos previos. Los límites de la app son prudentes, pero no eliminan el riesgo.»
- Privacidad: «La hora de tu última práctica intensa se queda solo en tu teléfono, para no ofrecerte Apnea justo después.»

- [x] **Step 2: Comprobar que fallan, agregar los textos y comprobar que pasan**

Run: `npx bun test --isolate test/web/legal-respiracion.test.tsx`
Expected: primero FAIL y luego PASS.

- [x] **Step 3: Anotar en el diseño** las seis «Decisiones de este plan», en su sección 11.

- [x] **Step 4: Suite completa**

Run: `npm test && npm run check && npm run lint && npm run fmt:check && npm run build`
Expected: todo pasa.

- [x] **Step 5: Revisar en el navegador**

A 320 × 640, en claro y oscuro: aviso completo, retención con «Respirar ya» y «Parar» visibles, Kapalabhati con y sin movimiento reducido, y final. Nada se corta ni se desplaza durante la práctica.

- [x] **Step 6: Marcar las tareas y hacer commit** — `docs(respiracion): textos legales y cierre de las prácticas intensas`

## Pendiente a mano

En un teléfono Android: campana y vibración con los ojos cerrados, bloqueo de pantalla a media retención, botón Atrás y TalkBack.
