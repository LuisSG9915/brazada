# Rediseño del apartado Respiración

- **Fecha:** 2026-12-25
- **Autor:** LuisSG9915
- **Estado:** Aprobado (post-revisión EGM)
- **Referencia visual:** proyecto Stitch [Tali Fitness — Respiración](https://stitch.google.com/projects/4225241815678533990) (híbrido de `A1 · Pre-sesión`, `B1 · Pre-sesión`, `A2 · Sesión activa` y `C2 · Sesión activa`).

## El problema y la intención

El apartado `/respiracion` ya cuenta con un motor sin deriva basado en timestamps, siete protocolos de catálogo más modo libre con cotas de seguridad, sugerencia contextual local, tema nocturno ámbar para dormir, audio procedural con Web Audio, háptica y persistencia sin conexión en `practice_log`. Sin embargo, la experiencia actual presenta cuatro fricciones concretas:

1. **Entrada larga antes de empezar:** la pantalla previa apila siete encabezados verticales de intención, la descripción y guía de aire, las duraciones, tres casillas de ajuste y el selector de ánimo antes de alcanzar el botón `Empezar`.
2. **Sesión activa austera y poco resiliente:** solo muestra un círculo plano y texto de fase. No indica cuántos segundos faltan de la fase actual ni el ciclo en curso (`Ciclo X de Y`). Si la persona empezó en silencio, no aparece ningún botón para activar el sonido a mitad de sesión. Además, bajo `prefers-reduced-motion: reduce`, el círculo pierde su animación de escala sin ofrecer un indicador visual alternativo de avance de la fase.
3. **Modo libre limitado:** solo almacena hasta 2 ritmos sin nombre editable (`Mi ritmo 1`, `Mi ritmo 2`), sin opción de borrado ni vista previa visual de la proporción entre fases, y renumera los nombres al guardar.
4. **Historial invisible:** los datos ya guardados en `practice_log` (protocolo, minutos, ciclos, `mood_before` y `mood_after`) no se consultan ni se muestran dentro del apartado.

La intención es rediseñar `/respiracion` combinando la entrada rápida en un toque (`A1`), los diagramas visuales de ritmo, el modo libre con nombres propios y el historial sereno (`B1`), y la sesión activa inmersiva con orbe multicapa, cuenta por fase, barra lineal accesible y tema nocturno sin luz azul (`A2` y `C2`), incorporando las correcciones de la revisión EGM (Goldfish).

## Metas

- Permitir iniciar la sugerencia contextual («Sugerido ahora») en un toque desde una tarjeta principal con diagrama compacto de ritmo, además de una opción secundaria «Usar esta sugerencia» para cargar y ajustar antes de empezar.
- Mantener acceso rápido a `SOS · 90 s` (suspiro fisiológico) en la barra superior fija `.subbar` durante la vista previa cuando la sugerencia principal no sea ya SOS.
- Reemplazar los siete encabezados verticales por una cuadrícula compacta y legible de tarjetas de protocolo (con etiqueta corta de intención y diagrama proporcional de fases) para que el catálogo completo siga visible sin ocultarse detrás de pestañas de un solo elemento.
- Ampliar los ritmos guardados del modo libre hasta 6 entradas con nombre editable y borrado (sin evicción silenciosa ni renumeración), migrando sin pérdida los 2 ritmos legados de `localStorage`.
- Enriquecer la sesión activa con orbe multicapa, cuenta regresiva de la fase actual, indicador de ciclo (`Ciclo X de Y`), anillo perimetral de sesión y barra lineal de avance de fase (`role="progressbar"`) operativa bajo movimiento reducido.
- Ofrecer paisajes sonoros procedurales (`oleaje`, `acorde`, `campana`, `silencio`), con control independiente de háptica y opción de silenciar/activar o cambiar sonido durante la sesión aunque haya empezado en silencio.
- Mostrar una tarjeta plegable `<details>` de resumen semanal e historial reciente leyendo `practice_log` mediante su índice `local_date` (sesiones, minutos totales, sesiones recientes y diferencia media de ánimo solo con `moodSamples >= 2`).
- Refinar el cierre post-sesión para mostrar el resumen de la práctica, el registro opcional de ánimo posterior y acciones `Listo` y `Otra vez` (limpiando `moodBefore` y `trigger` para no duplicar estrés/SOS).

## No-metas

- No se agregan migraciones de base de datos en Cloudflare D1, nuevos endpoints ni cambios al protocolo de sincronización.
- No se modifica `practiceLogSchema` ni `PATTERN_IDS`.
- No se añaden puntos XP, medallas, metas diarias ni rachas con lenguaje de culpa.
- No se presentan afirmaciones médicas ni clínicas; los textos mantienen lenguaje de bienestar modesto («para relajarte», «para acompañar tu descanso»).
- No se añaden archivos de audio externos ni licenciados, ni lectura de fases con `speechSynthesis` del navegador.
- No se añade override manual de tema nocturno de 3 estados (se conserva la regla `night = !!catalog?.night`).
- No se añade un meta-switch acoplado de «Modo ojos cerrados» (los controles de sonido y vibración permanecen independientes y claros).
- No se usa `document.startViewTransition` para evitar capturas dobles y errores con actualizaciones asíncronas de Preact.
- No se cambian las rutas de entrada existentes ni sus parámetros de consulta (`/respiracion?p=&t=&m=&go=1`).

## Contrato de URL y mapeo del catálogo

### Parámetros de consulta (`/respiracion?p=&t=&m=&go=1`)
- `p`: id del patrón en `PATTERN_IDS` (`caja`, `478`, `suave`, `suspiro`, `coherente`, `bajar`, `activacion`, `libre`).
- `t`: origen (`BreathTrigger`: `manual`, `post_workout`, `sleep`, `sos`, `night`).
- `m`: duración en minutos (`1`, `1.5`, `3`, `5`, `10`, acotada por `maxMinutes` del patrón).
- `go=1`: arranca la cuenta 3-2-1 automáticamente **solo** cuando `t=sos` (ejemplo del botón SOS: `/respiracion?p=suspiro&t=sos&m=1.5&go=1`).

### Mapeo `PATTERN_IDS` → Intención y fases
| ID | Etiqueta | Intención | Fases (s) | Vía aérea | Notas |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `caja` | Caja 4-4-4-4 | Enfoque | `4 · 4 · 4 · 4` (configurable `3–6 s`) | Nariz → nariz | Escala por lado |
| `478` | 4-7-8 | Dormir | `4 · 7 · 8` | Nariz → boca | `night: true` |
| `suave` | Suave 4-6 | Calmar | `4 · 6` | Nariz → boca | — |
| `suspiro` | Suspiro fisiológico | Calmar | `2+1 · 6` | Nariz → boca | Doble inhalación continua |
| `coherente` | Coherente 5.5 | Equilibrio | `5.5 · 5.5` | Nariz → nariz | — |
| `bajar` | Bajar tras entrenar | Recuperar | `3 · 6` | Nariz → boca | Post-entreno |
| `activacion` | Activación suave | Energía | `3 · 2` | Nariz → nariz | Solo adultos confirmados (`>= 18`), `maxMinutes: 1`, aviso obligatorio |
| `libre` | Modo libre | Libre | Personalizado (`4–60 s` ciclo) | — | Hasta 6 presets nombrados |

## Restricciones e invariantes

- **Sin conexión:** catálogo, sugerencia (lee `wellness`, `workout` y energía local), preferencias, ritmos propios, sonido procedural e historial operan localmente con Dexie y `localStorage`. Guardado mediante `save('practice_log', ...)` y `syncNow()`.
- **Seguridad y menores (fail-closed):**
  - `activacion` solo se muestra y se permite cuando `isConfirmedAdultProfile()` devuelve `true` (perfil con `birth_date` válido y edad `>= 18`). Si falta `birth_date` o falla la lectura de Dexie, se mantiene bloqueado.
  - Conserva tope de `maxMinutes: 1` y requiere marcar «Lo entiendo» sobre el aviso `safety`.
  - `CRISIS_RESOURCES_LINE` se muestra cuando `suggestion?.showSupport` es verdadero **o** cuando `moodBefore !== null && moodBefore <= MOOD_LOW` (tanto dentro de la hoja de ajustes como en Pre-sesión).
  - `PHASE_LIMITS`, `MIN_SAVE_MS = 30_000` y `MAX_SESSION_MS = 3_600_000` permanecen intactos.
  - Al pasar a segundo plano (`visibilitychange`), la sesión activa se pausa y muestra los controles automáticamente (`controls = true`). Durante la cuenta 3-2-1, se reinicia la cuenta al volver. Se mantiene `useWakeLock`.
- **Audio y gesto de usuario:** los botones de arranque directo (`Empezar`, `Empezar ahora`, `Respirar 90 s ahora`, `SOS · 90 s`) invocan `run.start(...)` y `sound().prepare()` síncronamente dentro del `onClick` (sin rebotar por `autoGo` en `useEffect`, que expira el gesto de usuario en iOS/WebView). `autoGo` solo se usa para la carga inicial por URL `?go=1`.
- **Privacidad:** `src/web/screens/Privacidad.tsx` refleja que los paisajes sonoros, las preferencias, los ritmos nombrados y el cálculo del resumen semanal son locales (`localStorage` y `practice_log` en el teléfono).
- **Accesibilidad y contraste:**
  - Objetivos táctiles mínimos de `44px` (`2.75rem`).
  - `.breath-night` sobreescribe todos los tokens de superficie, tinta, acento, borde y `color-scheme: dark` para evitar fugas blancas y mantener contraste WCAG AA (nunca `#e8d5b5` sobre `#fffdf9`).
  - `role="status"` anuncia **solo** transiciones discretas (cuenta 3-2-1, nombre de fase, pausa), nunca segundos por ciclo ni tiempo total.
  - La barra lineal de fase conserva `role="progressbar"` visible bajo `prefers-reduced-motion: reduce`; las animaciones de escala del orbe y halo se desactivan con `@media (prefers-reduced-motion: no-preference)`.

## Criterios de aceptación

- **CA-01 (Sugerencia y SOS):** El hero «Sugerido ahora» muestra motivo, diagrama de ritmo y botón de arranque en 1 toque; `.subbar` muestra `SOS · 90 s` cuando la sugerencia no es SOS.
- **CA-02 (Catálogo completo visible):** La cuadrícula muestra todos los protocolos permitidos (con badge de intención y diagrama proporcional) sin ocultar 6 de 7 opciones tras pestañas.
- **CA-03 (Guardia de edad fail-closed):** Sin `birth_date` o ante error de Dexie, `activacion` permanece oculta y bloqueada incluso si llega por `?p=activacion`.
- **CA-04 (Seguridad emocional):** Elegir ánimo `1` o `2` dentro de `BreathSettingsSheet` muestra `CRISIS_RESOURCES_LINE` inmediatamente dentro del diálogo y en Pre-sesión.
- **CA-05 (Audio en gesto de usuario y sin colisiones):** Iniciar con sonido llama a `prepare()` dentro del `onClick`; en modo `campana`, el inicio no colisiona `bell('start')` con `phaseChime('inhale')`; `stop()`/`setMuted()` atenúa campanas en curso.
- **CA-06 (Activación de sonido en vivo):** Empezar en silencio permite activar y cambiar de paisaje sonoro desde el dock en cualquier momento de la sesión activa.
- **CA-07 (Dock adaptable a 320 px):** El dock se divide en 2 filas compactas con objetivos de `44px` y sin desbordamiento en pantallas estrechas.
- **CA-08 (Barra de fase continua y accesible):** En `suspiro` (`2+1`), la barra `role="progressbar"` avanza de forma continua de `0%` a `100%` sin saltar a `0%` al pasar de `inhale` a `inhale_topup`; sigue operando bajo `prefers-reduced-motion: reduce`.
- **CA-09 (Presets nombrados sin pérdida silenciosa):** `presets.ts` admite hasta `6` ritmos con `id` estable (`newId()`), nombre editable (`1–28` caracteres) y borrado, sin renumerar existentes y bloqueando el guardado al llegar a `6/6` con aviso explícito.
- **CA-10 (Historial semanal e índice):** `BreathHistoryCard` usa el índice `local_date`, muestra conteo neutro en `<summary>`, muestra tendencia de ánimo solo con `moodSamples >= 2`, lista las últimas 5 sesiones y se refresca tanto tras `persist()` como tras `pickMoodAfter()`.
- **CA-11 (Post-sesión y `Otra vez`):** `Otra vez` limpia `moodBefore` y restablece `trigger = 'manual'` antes de iniciar la nueva sesión.
- **CA-12 (Contraste nocturno):** `.breath-night` sobreescribe `--foam`, `--foam-soft`, `--ink-2`, `--olive`, `--terra`, `--terra-ink`, `--float`, `--float-deep`, `--float-soft`, `--border-strong` y `color-scheme: dark`.

## Casos borde, estados vacíos y manejo de errores

| Caso | Comportamiento |
| :--- | :--- |
| `localStorage` corrupto o sin permiso | `loadPrefs()` y `loadPresets()` capturan errores, descartan solo entradas inválidas y devuelven valores seguros por defecto. |
| Presets llenos (`6/6`) | El botón `Guardar ritmo` se deshabilita y muestra `6/6 guardados — borra o renombra uno`; no borra nada en silencio. |
| Nombre vacío o solo espacios al renombrar | Ignora el cambio y conserva el nombre previo. |
| Lectura Dexie fallida en historial o sin sesiones | `BreathHistoryCard` no lanza error; muestra `Tu práctica reciente` y texto vacío sereno sin ceros ni culpa. |
| `practice_log` con `kind: 'descanso'`, `deleted_at` o fechas futuras | Excluidos estrictamente por `summarizeBreathHistory` (`[today - 6d, today]`). |
| Web Audio bloqueado (`prepare()` devuelve `false`) | Activa `audioBlocked = true` y muestra aviso recuperable inline para reintentar dentro de la sesión. |
| Dispositivo sin `navigator.vibrate` (iOS/escritorio) | No muestra interruptor de vibración; muestra nota breve sobre usar sonido y revisar el volumen/interruptor físico. |
| `visibilitychange` a segundo plano durante sesión | Pausa el reloj, silencia audio y revela controles (`controls = true`) para evitar pantalla atascada en «En pausa». |
| Cancelar o pulsar Atrás en Android con `<dialog>` abierto | El estado de historial `{ breathSheet: true }` cierra la hoja en lugar de abandonar `/respiracion`. |
| Sesión `< 30 s` (`MIN_SAVE_MS`) | No guarda fila ni muestra selector `mood_after`; muestra `Sesión muy corta`. |

## Compatibilidad, migración y despliegue

- **Migración de `breath-prefs`:** si falta o es inválido `soundscape`, se deriva de `sound === true ? 'oleaje' : 'silencio'`. Al guardar se mantiene `sound` sincronizado (`soundscape !== 'silencio'`) para compatibilidad regresiva.
- **Migración de `breath-presets`:** entradas legadas sin `id` reciben un identificador estable (`legacy-${index}`) al cargar y se convierten a `newId()` al escribir.
- **Fallbacks progresivos:**
  - `<input type="checkbox" role="switch">` con estilos CSS unificados en lugar del atributo HTML `switch` no soportado en Android WebView.
  - `<dialog>` nativo con `closedby="any"` y respaldo de clic fuera (`pointerdown`/`pointerup` fuera del bounding box) donde falta soporte; guardas `typeof el.showModal === 'function'` para `jsdom`.
  - `<details>`/`<summary>` nativo con `::details-content` como mejora progresiva (abre/cierra instantáneo donde no existe `interpolate-size`).
- **Despliegue:** entrega directa en la misma ruta `/respiracion`, sin flags ni cambios de servidor.

## Arquitectura UX y de diseño (Híbrido A1 + B1 + A2/C2)

```text
[Pre-sesión]
  Barra fija (.subbar): Volver · "Respiración" · [SOS · 90 s (si hero no es SOS)]
  Hero "Sugerido ahora": motivo + diagrama + [Empezar ahora / Respirar 90 s ahora] + [Usar esta sugerencia]
  Tarjeta "Elige un ritmo": cuadrícula compacta de protocolos (badge intención + RhythmDiagram)
    - Si Caja: selector 3 / 4 / 5 / 6 s por lado
    - Si Libre: deslizadores + RhythmDiagram + input nombre + presets (hasta 6, renombrar/borrar)
    - Si Activación (solo adulto confirmado): aviso de seguridad + "Lo entiendo"
  Tarjeta de sesión: selector único de duración + resumen ajustes + [Ajustes y ánimo] (<dialog>) + [Empezar]
  Tarjeta plegable <details>: Resumen semanal e historial reciente (practice_log local)
       │
       ▼ (Empezar / Empezar ahora / SOS síncrono; o ?go=1 con t=sos)
[Cuenta 3-2-1] → [Sesión activa / Pausa]
  Orbe multicapa (halo + círculo) + anillo SVG total + barra lineal de fase (role="progressbar")
  Etiqueta de patrón · "Ciclo X de Y" · Fase + segundos de fase · guía aérea (opcional) · tiempo total
  Dock de 2 filas (al tocar o al pausar en segundo plano):
    Fila 1: [Pausa / Continuar] · [Silenciar / Activar sonido] · [Terminar]
    Fila 2: [−0.5 s] · [+0.5 s] · [+2 min] · chips [Oleaje | Acorde | Campana] (si sonido activo)
       │
       ▼ (Terminar / completar último ciclo)
[Post-sesión]
  "Sesión muy corta" (< 30 s) | "Sesión completada" | "Sesión registrada"
  Ciclos · Minutos · Ritmo guiado · ¿Cómo te sientes ahora? (si >= 30 s)
  Acciones: [Listo] · [Otra vez (reinicia moodBefore y trigger='manual')]
```

### Paisajes sonoros procedurales

Se extienden las síntesis puras en `src/shared/breath/sound.ts` (evitando la colisión de nombre `suave` con el patrón `suave`):
- `oleaje`: acorde grave (raíz + quinta) con ruido rosa filtrado.
- `acorde`: acorde tonal continuo sin ruido rosa (`noiseGain: 0`).
- `campana`: sin fondo continuo; campanadas breves distintas por fase (`phaseChimeSpec`).
- `silencio`: sin síntesis activa.

## Alternativas consideradas

- **Usar solo Dirección A / B / C de Stitch:** rechazadas por el autor en favor del híbrido.
- **Riel horizontal de 7 pestañas de intención:** descartado tras revisión EGM porque 6 de 7 intenciones tienen un solo patrón; una cuadrícula compacta evita ocultar el catálogo.
- **Meta-switch «Modo ojos cerrados»:** descartado tras revisión EGM por ocultar el control independiente de háptica y comportarse de forma opaca en iOS.
- **Override manual `nightMode` de 3 estados y `document.startViewTransition`:** descartados por añadir complejidad sin fricción demostrada y generar problemas de snapshots/abortos en Preact.
- **Guía de voz (`speechSynthesis` o clips):** descartada para esta versión; `voz-manifest.json` solo contiene clips de entrenamiento y `speechSynthesis` varía entre WebViews.
- **Endpoint de servidor para analíticas:** descartado; Dexie `practice_log` ya está sincronizado y permite cálculo local instantáneo.

## Detailed Implementation Plan

### 1. Módulos compartidos puros (`src/shared/breath/`)

- **Crear `src/shared/breath/history.ts`**
  - Reutilizar `addDays` (`src/shared/dates.ts`) y derivar tipo base compatible con `practiceLogSchema` (`src/shared/entities.ts`).
  - `summarizeBreathHistory(rows: PracticeHistoryRow[], todayLocalDate: string): BreathHistorySnapshot`. Filtra `kind === 'respiracion' && !deleted_at`, ventana `[addDays(today, -6), today]`, `minutes` redondeado a 1 decimal, `avgMoodDelta` solo cuando `moodSamples >= 2` (`null` en caso contrario), `recent` con las últimas 5 filas de cualquier fecha ordenadas por `Date.parse(logged_at)` descendente.

- **Modificar `src/shared/breath/sound.ts`**
  - Exportar `SOUNDSCAPE_IDS = ['oleaje', 'acorde', 'campana', 'silencio'] as const`, `SoundscapeId`, `SOUNDSCAPE_LABEL`, `ChimeSpec`, `BELL_SPECS` (movido desde `audio.ts`) y `phaseChimeSpec(type: PhaseType)`.
  - Actualizar `soundTargets(level, type, mode: SoundscapeId = 'oleaje')`.

### 2. Capa web (`src/web/`)

- **Modificar `src/web/consent-gate.ts`**
  - Añadir `isConfirmedAdultProfile(): Promise<boolean | null>` (fail-closed: `true` solo con `birth_date` válido y edad `>= 18`).

- **Modificar `src/web/breath/audio.ts`**
  - Reutilizar `BELL_SPECS` y `phaseChimeSpec`. Añadir `setMode(mode)` y `phaseChime(type)`. Enrutar campanas por `master` cuando existe bus activo, proteger desconexiones con contador `generation` y evitar fugas de `muted` entre modos.

- **Modificar `src/web/breath/presets.ts`**
  - `MAX_PRESETS = 6`, `MAX_PRESET_NAME = 28`. Migrar `sound` ↔ `soundscape` manteniendo `sound` sincronizado al escribir.
  - Presets con `id` (`newId()` de `src/shared/ids.ts`, migración `legacy-${index}` en lectura), eliminar bucle de renumeración, bloquear en `MAX_PRESETS` sin evicción silenciosa, añadir `renamePreset` y `deletePreset`.

- **Modificar `src/web/breath/use-run.ts`**
  - Extender `View` con `phaseSecondsLeft`, `phaseProgressPct`, `totalCycles`.
  - Refs estrictas (`RefObject<HTMLDivElement | null>`): `circleRef`, `haloRef`, `ringRef`, `phaseBarRef`.
  - Unificar `inhale` + `inhale_topup` en `displayPhaseProgress`.
  - Añadir `soundscape`, `setSoundscape(mode)` (solo de sesión; gated por `stage === 'running'`), `audioBlocked`, supresión de colisión `bell('start')`/`phaseChime('inhale')` en ciclo 0, `extend()` con actualización inmediata en pausa, limpieza de `haloRef`/`phaseBarRef` en `finish()` y callback `onAutoPause`.

- **Crear `src/web/breath/RhythmDiagram.tsx`**
  - Diagrama proporcional de barras con fusión visual `2+1` para doble inhalación, `min-width` en segmentos cortos y leyenda numérica debajo (omitiendo `.0`).

- **Crear `src/web/breath/BreathHistoryCard.tsx`**
  - Consulta Dexie por índice `local_date` (`orderBy('local_date').reverse().limit(30)` + `where('local_date').aboveOrEqual(addDays(today, -6))`). Renderiza `<details>` nativo con `<span>` en `<summary>` y `formatShortDateEs`.

- **Crear `src/web/breath/BreathSettingsSheet.tsx`**
  - `<dialog>` nativo con `closedby="any"` + fallback bounding-box + guardas `jsdom` + integración `popstate` para Atrás en Android. Contiene selector de `soundscape`, switches `role="switch"` para vibración y guía aérea, `MoodRow` opcional y `CRISIS_RESOURCES_LINE` si `moodBefore <= MOOD_LOW`.

- **Crear `src/web/breath/BreathSessionView.tsx`**
  - Recibe `run` agrupado + metadata visual. Renderiza orbe multicapa, barra `role="progressbar"`, `Ciclo X de Y`, región `role="status"` solo para transiciones discretas, recuperación de `audioBlocked` y dock de 2 filas.

- **Modificar `src/web/screens/Respiracion.tsx`**
  - `isConfirmedAdultProfile()`, `commitPracticeRow()` (incrementa `historyRefreshKey` en `persist()` y `pickMoodAfter()`), `beginSession(overrides?)` síncrono dentro de `onClick`, `autoGo` solo para URL `?go=1`, reseteo de `boxSec` en `apply()`, `Otra vez` limpiando `moodBefore` y `trigger`.

- **Modificar `src/web/screens/Privacidad.tsx`**
  - Actualizar el párrafo de Respiración para reflejar paisajes sonoros, presets locales y cálculo local del historial.

- **Modificar `src/web/styles.css`**
  - Estilos del rediseño (`.breath-sos-pill`, `.breath-hero`, `.breath-grid`, `.breath-pattern-card`, `.breath-diagram`, `.breath-preset-*`, `.breath-sheet`, `.breath-switch`, `.breath-history`, `.breath-orb`, `.breath-halo`, `.breath-phase-bar`, `.breath-dock`), `@media (prefers-reduced-motion: no-preference)` para animaciones no esenciales y override completo de tokens en `.breath-night`.

### 3. Pruebas y verificación

- Crear `test/shared/breath-history.test.ts` (CA-10).
- Actualizar `test/shared/breath-sound.test.ts` y `test/web/breath-audio.test.ts` (CA-05, CA-06).
- Crear `test/web/breath-presets.test.ts` (CA-09).
- Actualizar `test/web/respiracion.test.tsx`: mock `sound` con `setMode`/`phaseChime`, limpieza de `practice_log`, perfil adulto explícito + prueba fail-closed sin `birth_date`, hoja de ajustes, activación de sonido desde silencio, hero 1-toque, `CRISIS_RESOURCES_LINE` por `moodBefore`, `Otra vez`, CRUD de presets, barra `role="progressbar"`, `visibilitychange` con controles visibles e historial actualizado tras `mood_after` (CA-01 a CA-12).
- Ejecutar `npm run typecheck && npm test && npm run build`.
