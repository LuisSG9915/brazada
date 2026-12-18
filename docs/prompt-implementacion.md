# Prompt para implementar el plan por fases

> Copia el bloque de abajo en la otra AI. Está pensado para ejecutarse fase por fase, con verificación entre cada una.

```text
Eres un agente de implementación trabajando en el repositorio `/Users/luis/brazada` (rama actual `fix/aclaracion-de-platillos`). Tu tarea es implementar el plan `docs/plan-de-trabajo.md` para que Brazada reemplace OtterLife y HUAWEI Health+ sin contratar servicios de pago nuevos.

## Antes de empezar

1. Lee completo `docs/plan-de-trabajo.md`.
2. Lee de `docs/especificacion.md` las secciones 1, 2, 3, 4, 5, 7b y 11.
3. Revisa `package.json`, `git status` y la estructura de `src/worker`, `src/web`, `src/shared`, `migrations` y `test`.
4. Confirma la arquitectura: Preact + Vite + Capacitor Android; Hono + Cloudflare Workers/D1; Dexie + outbox para offline; Vitest para pruebas.
5. No hagas commit, push ni deploy sin autorización explícita. No borres ni sobrescribas cambios existentes sin entenderlos.

## Forma de trabajo: una fase por iteración

- Ejecuta las fases en este orden: **0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10**.
- Al empezar cada fase, lee su sección en `docs/plan-de-trabajo.md` y lista las tareas que vas a hacer.
- Implementa **solo esa fase**, salvo dependencias mínimas imprescindibles.
- Añade o actualiza las pruebas de la fase.
- Ejecuta primero las pruebas específicas y después `npm test` y `npm run build`.
- Si todo pasa, marca las tareas completadas en `docs/plan-de-trabajo.md` y entrega un reporte breve con: qué cambió, archivos tocados, pruebas ejecutadas, riesgos y siguiente fase.
- Solo entonces continúa con la fase siguiente.
- Si una prueba falla y no puedes corregirla sin cambiar el alcance, detente y explica.
- Si aparece una decisión de producto no resuelta, un conflicto de migración o un cambio de alcance, detente y pregunta antes de improvisar.
- No implementes todas las fases de golpe ni mezcles fases en un mismo cambio.

## Restricciones técnicas obligatorias

- **Offline-first:** las funciones nuevas deben funcionar sin red salvo el Coach IA. Usa el patrón Dexie + outbox + D1 existente.
- **Entidades nuevas:** al añadir una entidad toca todos estos sitios:
  - `src/shared/entities.ts`: schema, `ENTITY_SCHEMAS`, `ENTITY_TABLE`.
  - `src/worker/db/scoped.ts`: `SYNC_TABLES`.
  - `src/web/db/local.ts`: `ENTITIES` y subir la versión de Dexie que corresponda.
  - `src/worker/export/routes.ts`: incluir la tabla en la exportación.
  - `src/worker/account/routes.ts`: incluir la tabla en `USER_TABLES`.
  - `test/worker/helpers.ts`: incluir la tabla en la limpieza de pruebas.
  - `test/worker/scoped.test.ts`: actualizar la lista esperada de `SYNC_TABLES`.
  - Añadir pruebas de sync/outbox para la entidad.
- **Migraciones:** la última existente es `migrations/0031_clinical_context.sql`. La Fase 0 usa `0032_wellness_mood.sql`; las siguientes usan 0033, 0034 y 0035 en el orden real de ejecución. No edites migraciones ya aplicadas.
- **`KEEP_IF_NULL`:** hoy vive en `src/worker/sync/apply.ts`. Muévelo/expórtalo desde un módulo shared y úsalo tanto en el worker como en `save()` de `src/web/db/local.ts`, para que el cliente no borre datos del reloj al guardar un check-in.
- **IA:** usa `runAi` y la cuota de `ai_runs` existentes. No añadas proveedor nuevo, tabla de cuota nueva ni servicio de pago. El Coach IA debe citar solo cifras del contexto real y no inventar datos.
- **UI:** sigue los patrones de `src/web/screens` y `src/web/components`; usa los estilos existentes; textos en español; accesible; respeta `prefers-reduced-motion`.
- **Derechos:** no copies ilustraciones, textos, clases ni audio de OtterLife o Huawei. La mascota y accesorios deben ser SVG propios.
- **Salud:** energía y ciclo son estimaciones de bienestar. No usar lenguaje de diagnóstico ni presentar el ciclo como método anticonceptivo.
- **Privacidad:** todo acceso a datos de usuario debe filtrar por `user_id`/`scoped`. No envíes a la IA datos clínicos innecesarios. Exportación y borrado deben incluir los datos nuevos.
- **Calidad:** no rompas pruebas existentes ni cambies contratos públicos sin necesidad. Mantén los cambios pequeños y enfocados.

## Fases: resumen operativo

### Fase 0 — Base de sincronización y ánimo

- Exportar `KEEP_IF_NULL` a shared e importarlo en worker y en `local.ts`.
- Hacer que `save()` de `local.ts` preserve los campos de `KEEP_IF_NULL` cuando el valor entrante sea null/undefined, especialmente `wellness`.
- Migración `0032_wellness_mood.sql`: `wellness.mood INTEGER` (1–5) y `wellness.mood_note TEXT`.
- Añadir `mood` y `mood_note` a `wellnessSchema` y `KEEP_IF_NULL.wellness`.
- `src/worker/day/summary.ts`: devolver `mood`, `mood_note`, `stress`, `fatigue`, `resting_hr`, `hrv_ms` en `wellness`.
- `MoodPicker` en Hoy: 5 emojis, nota opcional, guarda solo ánimo sin borrar sueño/VFC/FC.
- Pruebas: sync conserva mood si llega null; guardado local no borra VFC/FC; Hoy guarda el ánimo.
- Criterio: elegir ánimo se sincroniza y no altera datos del reloj.

### Fase 1 — Energía/estrés visible

- Crear `src/shared/energy.ts` con `energyFor(today, history)` pura: base de 28 días, mínimo 5 muestras para VFC/FC, puntaje 0–100, nivel `alta | normal | baja`, `hasData`.
- Factores: VFC vs base, FC en reposo vs base, sueño, Hooper/estrés/fatiga y ánimo.
- `EnergyCard` en Hoy con puntaje, nivel, explicación corta y enlace a `/respiracion` si está baja; leer wellness local de 28 días.
- Pruebas: sin datos, alta, baja, base insuficiente, solo check-in; integración en Hoy.
- Criterio: Hoy muestra energía explicada, sin diagnóstico médico.

### Fase 2 — Diagnóstico de Health Connect

- `src/web/health-connect.ts`: `hcSync` devuelve resultado estructurado (`days`, `samples`, `error`, `missingPermission`, `at`) y lo guarda en Dexie `meta` (`hc_diag`) y `localStorage`.
- `HealthConnectCard` en Perfil: última sync, días con datos de los últimos 7 días, permiso faltante, último error y botón “Reintentar”.
- Mostrar también pendientes de outbox y rechazados.
- Pruebas: payload/diagnóstico y outbox.
- Criterio: en Perfil se ve qué llegó y qué falta, con reintento.

### Fase 3 — Coach IA (“Preguntar a Braza”)

- Endpoint `POST /api/ai/coach` en `src/worker/ai/routes.ts` con `{ question, date? }`, zod, idempotencia y cuota de `ai_runs`.
- Crear `src/worker/ai/coach.ts` con constructor de contexto de 7–28 días: resumen del día, metas, comidas agregadas, entrenos, sueño, VFC/FC, Hooper/ánimo, peso, TDEE, readiness y plan/ciclo activos si existen.
- Prompt de sistema: español, conciso, cifras exactas del contexto, sin inventar, sin diagnóstico; derivar a profesional ante señales de trastorno alimentario o emergencia.
- Usar `runAi` con `kind: 'coach'`.
- Pantalla `/coach` con preguntas sugeridas, input, respuesta y estados de carga/error/sin conexión; enlaces desde Hoy y Progreso.
- Pruebas: contexto vacío/con datos, validación, cuota y UI.
- Criterio: respuestas basadas en datos reales, cuota respetada, sin cifras inventadas.

### Fase 4 — Mascota: niveles y accesorios

- Crear `src/shared/mascot.ts`: XP determinista desde `Progress.totals` (`logged_days`, `workouts`, `swim_m`, `best_streak`, `week_streak`), 5 niveles y 4 accesorios (goggles, gorro, toalla, medalla).
- `Mascot.tsx`: prop `gear` con SVG propio de accesorios.
- `Progreso.tsx`: nivel, barra de progreso, siguiente nivel y accesorios bloqueados/desbloqueados.
- `Hoy.tsx`: leer totales cacheados (`progress:last`) para mostrar accesorios sin red.
- Pruebas: niveles y UI de Progreso.
- Criterio: el nivel depende de constancia real y se ve en Progreso y Hoy.

### Fase 5 — Planes multi-semana

- Migración `0033_plans.sql`: tabla `plans` con `id`, `user_id`, `name`, `goal`, `start_date`, `weeks` (1–12), `days_per_week` (1–7), `status`, `updated_at`, `deleted_at`, `synced_at`.
- Entidad `plan` en todos los sitios de sync/Dexie/exportación/borrado/tests.
- Crear `src/shared/plan.ts`: plan activo, semana actual, sesiones con `planForDate`, progreso por entrenos y foco semanal (base, carga, consolidación, descarga).
- Pantalla `Plan.tsx` (`/plan`): crear plan, ver semana actual con enlaces a `/entreno/sugerido`, marcar avance y archivar.
- Enlaces desde Progreso y Perfil; pruebas shared, web y sync.
- Criterio: plan de 4 semanas muestra semana actual y avance según entrenos.

### Fase 6 — Ciclo menstrual

- Migración `0034_cycle.sql`: `cycle_logs` (`id`, `user_id`, `local_date`, `flow` 0–4, `symptoms` JSON, `notes`, `updated_at`, `deleted_at`, `synced_at`).
- Entidad `cycle_log` en todos los sitios de sync/Dexie/exportación/borrado/tests.
- Crear `src/shared/cycle.ts`: inicios de periodo, promedio de ciclos (21–45 días), fase estimada, próximo periodo y texto “estimación, no anticoncepción”.
- Pantalla `Ciclo.tsx` (`/ciclo`): calendario mensual, flujo, síntomas (cólicos, cabeza, sensibilidad, cansancio, antojos, ánimo), notas y guardado offline.
- Enlaces desde Progreso y Perfil; pruebas shared y web.
- Criterio: registrar flujo sincroniza, se ve en calendario y actualiza la estimación.

### Fase 7 — Respiración y descanso

- Migración `0035_practice.sql`: `practice_logs` (`id`, `user_id`, `local_date`, `kind`, `pattern`, `minutes`, `logged_at`, `updated_at`, `deleted_at`, `synced_at`).
- Entidad `practice_log` en todos los sitios de sync/Dexie/exportación/borrado/tests.
- Crear `src/shared/practice.ts`: patrones caja 4-4-4-4, 4-7-8 y suave 4-6; duraciones 1, 3 y 5 min.
- Pantalla `Respiracion.tsx` (`/respiracion`): círculo animado CSS con `prefers-reduced-motion`, guía por fases, temporizador, vibración opcional y guardado offline. Opcional: ruido ambiente con Web Audio sin archivos externos.
- Opcional: recordatorio push de descanso antes de dormir usando la infraestructura existente.
- Enlaces desde Hoy (energía baja) y Progreso; pruebas shared y web.
- Criterio: sesión de 1 minuto se completa, registra y funciona sin red.

### Fase 8 — Widget Android

- Plugin Capacitor `WidgetPlugin.java`: recibe JSON y lo guarda en `SharedPreferences`.
- `BrazadaWidget.java` (`AppWidgetProvider`) + `widget_brazada.xml`, `brazada_widget_info.xml`, receiver en `AndroidManifest.xml`; registrar plugin en `MainActivity.java`.
- Widget muestra kcal/proteína restantes, agua, racha, nivel y energía; al tocar abre Brazada. Sin botones de escritura en el MVP.
- `src/shared/widget.ts` con payload puro probado; `src/web/widget.ts` con llamada nativa no-op en web; actualizar desde `Hoy.tsx` al cargar el día.
- Pruebas: payload compartido; verificación manual en dispositivo/emulador.
- Criterio: widget refleja el último día abierto y abre la app al tocar.

### Fase 9 — Optimización y deuda técnica

- Cerrar hallazgos de `fix/aclaracion-de-platillos` (cantidades por alimento, frase compartida, negaciones en la nota).
- Dividir `Hoy.tsx` si sigue concentrando lógica; separar `NuevaComida.tsx` y los reproductores (~1000 líneas) en componentes/hooks.
- Validar visión con 20 comidas pesadas (error ≤ 20 %) y definir nombre definitivo.
- Añadir CI (`npm test` + `npm run build`) y script `typecheck` si falta.
- Mover informes/capturas a `docs/`; ignorar `*.apk` y `.DS_Store`.
- Costo IA: cachear comidas repetidas, evitar reenviar imagen en aclaraciones innecesarias, revisar `ai_runs`.
- Opcional: sincronización en segundo plano con WorkManager.
- Revisar privacidad de datos clínicos enviados a IA.
- Mostrar VO₂/CSS, zonas y VFC sin fricción cuando se pidan.
- Spike opcional de Huawei Health Kit solo si la licencia única de Health Sync no basta.
- Criterio: suite y build verdes, CI activo y backlog priorizado.

### Fase 10 — Cierre, cancelación y documentación

- Confirmar cancelación de OtterLife y HUAWEI Health+.
- Confirmar Health Sync en licencia única o puente alternativo funcionando.
- Actualizar `docs/especificacion.md` con ánimo, energía, ciclo, respiración, planes, widget y Coach IA.
- Verificar exportación y borrado con todas las tablas nuevas.
- Ejecutar `npm test` y `npm run build` completos.
- Revisar privacidad y avisos de salud.

## Formato de reporte al terminar cada fase

```text
Fase N completada
- Cambios:
- Archivos:
- Pruebas ejecutadas:
- Resultado de npm test / npm run build:
- Riesgos o pendientes:
- Siguiente fase:
```

## Criterios de parada

Detente y pregunta si:

- Una migración choca con datos o migraciones existentes.
- Una prueba existente falla y el arreglo exige cambiar el comportamiento fuera de la fase.
- Una fase necesita una decisión de producto que no está en `docs/plan-de-trabajo.md`.
- El alcance crece más de lo previsto o aparece una dependencia de pago.
- No puedes verificar el build o las pruebas.
```
