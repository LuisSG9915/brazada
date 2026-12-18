# Plan de trabajo completo: Brazada sin OtterLife ni HUAWEI Health+

> Fecha: 2026-12-17. Estado: listo para ejecutar por fases.
> Documento canónico. Investigación de respaldo: `docs/propuesta-sin-suscripciones.md` y `docs/roadmap-fase-4.md`.

## 0. Objetivo y resultado esperado

Dejar de pagar **OtterLife** y **HUAWEI Health+** sin perder la sincronización del Watch GT4 ni las funciones que sí se usan. Brazada absorbe:

- **Hábito:** ánimo diario, energía/estrés visible, mascota con niveles y accesorios, widget Android.
- **Contenido:** planes multi-semana, respiración/descanso y ciclo menstrual.
- **Inteligencia:** Coach IA que explica los datos propios y propone el día.
- **Confianza:** diagnóstico de Health Connect, exportación, borrado y funcionamiento offline.

Resultado: cancelar ambas suscripciones; conservar **Huawei Health** (gratis), **Health Sync → Health Connect → Brazada** (licencia de pago único si aplica) y **Health Connect** (gratis); sin servicios de pago nuevos.

## 1. Decisiones tomadas

- **Puente del reloj:** se queda **Health Sync**. Si hoy se paga la suscripción de 6 meses, cambiar a la **licencia de pago único**. No construir un puente Health Kit propio ahora; queda como spike opcional al final.
- **OtterLife:** se cancela. Se replican sus funciones usadas: **mascota, estrés/energía, ánimo, widget y planes**.
- **Ciclo y descanso:** sí se usan. Se incluyen **ciclo menstrual**, **respiración/meditación** y **planes guiados**.
- **HUAWEI Health+:** se cancela. Nutrición, planes y recuperación ya están en Brazada; el contenido de audio/video se sustituye por respiración/descanso propio.
- **Derechos:** no se copian ilustraciones, textos, clases ni audio de OtterLife/Huawei. SVG, textos y sonidos propios.
- **Nombre:** “Huawei Connect” se interpreta como **HUAWEI Health+** y/o **Health Sync**; **Health Connect** es el hub gratuito de Android y no se cancela.

## 2. Principios de implementación

- **Offline-first:** Dexie + outbox + D1. Las pantallas nuevas deben funcionar sin red salvo el Coach IA.
- **Reutilizar antes de crear:** ánimo va en `wellness`; energía, nivel, plan y ciclo se calculan con funciones puras cuando sea posible.
- **Sin IA nueva ni servicios de pago:** el Coach IA usa `runAi` y `ai_runs` existentes.
- **Datos sensibles:** ánimo, ciclo y salud siguen las mismas reglas de `user_id`, sincronización, exportación y borrado.
- **Salud:** energía y ciclo son estimaciones de bienestar, no diagnóstico ni método anticonceptivo.
- **Accesibilidad:** textos claros en español, contraste, foco visible y `prefers-reduced-motion` en animaciones.
- **Cambios por fase:** no romper pruebas existentes ni mezclar fases en un mismo cambio.

## 3. Antes de cancelar (checklist operativo)

- [ ] Abrir **Perfil → Health Connect → “Sincronizar ahora”** y confirmar que el historial del GT4 llegó (la primera sincronización pide hasta 90 días).
- [ ] Completar la Fase 2 (diagnóstico) o revisar manualmente que sueño, FC, VFC y entrenos están llegando.
- [ ] Exportar de OtterLife lo que se quiera conservar; solicitar borrado de datos si aplica.
- [ ] Confirmar que **Health Sync** funciona y pasarlo a licencia de pago único si hoy es suscripción.
- [ ] Cancelar **OtterLife** y **HUAWEI Health+**. Se conservan Huawei Health, el GT4 y Health Connect.
- [ ] Guardar una exportación local de Brazada.

> OtterLife y HUAWEI Health+ se pueden cancelar sin afectar los datos del reloj. **No cancelar Health Sync** hasta tener la licencia única o, en su defecto, el puente propio.

## 4. Roadmap por fases

### Fase 0 — Base de sincronización y ánimo

**Objetivo:** que guardar ánimo o check-in no borre datos del reloj en el teléfono.

- [x] Exportar `KEEP_IF_NULL` desde `src/shared/entities.ts` (o un módulo shared equivalente) e importarlo en `src/worker/sync/apply.ts` y `src/web/db/local.ts`.
- [x] En `save()` de `local.ts`, fusionar la fila existente para `wellness` y preservar los campos de `KEEP_IF_NULL` cuando el valor entrante sea `null`/`undefined`.
- [x] Migración `0032_wellness_mood.sql`: añadir `mood INTEGER` (1 mal … 5 muy bien) y `mood_note TEXT` a `wellness`.
- [x] Añadir `mood` y `mood_note` a `wellnessSchema` y a `KEEP_IF_NULL.wellness`.
- [x] `src/worker/day/summary.ts`: devolver `mood`, `mood_note`, `stress`, `fatigue`, `resting_hr` y `hrv_ms` dentro de `wellness`; actualizar `DaySummary`.
- [x] Componente `MoodPicker` en Hoy: 5 emojis, nota opcional y guardado que solo envía ánimo, conservando sueño/VFC/FC del día.
- [x] Pruebas: `test/worker/sync.test.ts` (mood se conserva si llega null), `test/web/checkin-rapido.test.tsx` (no borra VFC/FC locales), `test/web/hoy.test.tsx` (chip de ánimo guarda).

**Listo cuando:** elegir ánimo en Hoy se sincroniza y no altera sueño, VFC ni FC; las pruebas pasan.

### Fase 1 — Energía/estrés visible

**Objetivo:** convertir VFC, FC en reposo, sueño y check-in en una tarjeta diaria útil.

- [x] Nuevo `src/shared/energy.ts`: función pura `energyFor(today, history)` con base personal de 28 días y mínimo 5 muestras para VFC/FC; puntaje 0–100 y nivel `alta | normal | baja`.
- [x] Factores: VFC vs base, FC en reposo vs base, horas de sueño, Hooper/estrés/fatiga y ánimo. Si faltan datos: `hasData: false`.
- [x] Tarjeta `EnergyCard` en Hoy: puntaje, nivel, explicación corta y enlace a `/respiracion` cuando está baja.
- [x] Leer historial desde `localDb.table('wellness')` (últimos 28 días); funciona sin red.
- [x] Pruebas: `test/shared/energy.test.ts` (sin datos, alta, baja, base insuficiente, solo check-in) y `test/web/hoy.test.tsx`.

**Listo cuando:** Hoy muestra energía con explicación y no promete diagnóstico médico.

### Fase 2 — Diagnóstico de Health Connect

**Objetivo:** saber si el puente Health Sync está dejando huecos.

- [x] `src/web/health-connect.ts`: `hcSync` devuelve resultado estructurado (`days`, `samples`, `error`, `missingPermission`, `at`); guardar el último resultado en Dexie `meta` (`hc_diag`) y `localStorage`.
- [x] `HealthConnectCard` en Perfil: última sincronización, días con datos de los últimos 7 días, permiso faltante, último error y botón “Reintentar”.
- [x] Mostrar también pendientes de `outbox` y rechazados en la tarjeta (o en una tarjeta “Sincronización” en Perfil).
- [x] Pruebas: `test/web/health-connect.test.ts` (payload y diagnóstico) y `test/web/outbox.test.ts`.

**Listo cuando:** en Perfil se ve qué llegó del reloj y qué falta, y se puede reintentar sin abrir Health Connect.

### Fase 3 — Coach IA (“Preguntar a Braza”)

**Objetivo:** responder preguntas sobre sueño, carga, nutrición y recuperación usando solo datos reales del usuario.

- [x] Endpoint `POST /api/ai/coach` en `src/worker/ai/routes.ts` con `{ question, date? }` validado por zod, idempotencia y cuota de `ai_runs`.
- [x] Nuevo `src/worker/ai/coach.ts`: constructor de contexto con últimos 7–28 días (resumen del día, metas, comidas agregadas, entrenos, sueño, VFC/FC, Hooper/ánimo, peso, TDEE, readiness y plan/ciclo activos si existen).
- [x] Prompt de sistema: español, conciso, cita cifras exactas del contexto, no inventa datos, si falta información lo dice y no da diagnóstico médico. Derivar a profesional ante señales de trastorno alimentario o emergencia.
- [x] Usar `runAi` con `kind: 'coach'`; no crear proveedor ni tabla de cuota nuevos.
- [x] Pantalla `/coach` (“Preguntar a Braza”): preguntas sugeridas, input, respuesta, estados de carga/error/sin conexión. Enlaces desde Hoy y Progreso.
- [x] Pruebas: `test/worker/coach.test.ts` (contexto vacío/con datos, validación y cuota) y `test/web/coach.test.tsx`.

**Listo cuando:** las respuestas citan datos reales, respetan la cuota, no inventan cifras y no sustituyen atención médica.

### Fase 4 — Mascota: niveles y accesorios

**Objetivo:** gamificación profunda sin monedas ni tienda.

- [x] Nuevo `src/shared/mascot.ts`: XP determinista desde `Progress.totals` (`logged_days`, `workouts`, `swim_m`, `best_streak`, `week_streak`); 5 niveles y 4 accesorios (goggles, gorro, toalla, medalla).
- [x] `src/web/components/Mascot.tsx`: prop `gear` y dibujo SVG de accesorios propios.
- [x] `Progreso.tsx`: tarjeta de nivel, barra de progreso, siguiente nivel y accesorios bloqueados/desbloqueados; pasar `gear` a la mascota.
- [x] `Hoy.tsx`: leer totales cacheados (`progress:last`) para mostrar accesorios sin red.
- [x] Pruebas: `test/shared/mascot.test.ts` y `test/web/progreso.test.tsx`.

**Listo cuando:** subir de nivel depende de constancia real y se ve en Progreso y Hoy.

### Fase 5 — Planes multi-semana

**Objetivo:** planes guiados que reutilizan el perfil de entrenamiento semanal.

- [x] Migración `0033_plans.sql`: tabla `plans` (`id`, `user_id`, `name`, `goal`, `start_date`, `weeks 1–12`, `days_per_week 1–7`, `status`, `updated_at`, `deleted_at`, `synced_at`).
- [x] Entidad `plan` en `entities.ts`, `ENTITY_TABLE`, `SYNC_TABLES`, `ENTITIES`, Dexie (siguiente versión), exportación, borrado de cuenta, helpers de test y `scoped.test.ts`.
- [x] Nuevo `src/shared/plan.ts`: plan activo, semana actual, sesiones planeadas con `planForDate` del perfil, progreso por entrenos hechos y foco semanal (base, carga, consolidación, descarga).
- [x] Pantalla `Plan.tsx` (`/plan`): crear plan (nombre, objetivo, inicio, semanas, días/semana), ver semana actual con días y enlaces a `/entreno/sugerido`, marcar avance y archivar.
- [x] Enlaces desde Progreso y Perfil; pruebas `test/shared/plan.test.ts`, `test/web/plan.test.tsx` y `test/worker/sync.test.ts`.

**Listo cuando:** crear un plan de 4 semanas muestra la semana actual y el avance según entrenos registrados.

### Fase 6 — Ciclo menstrual

**Objetivo:** registro y estimación orientativa del ciclo.

- [x] Migración `0034_cycle.sql`: tabla `cycle_logs` (`id`, `user_id`, `local_date`, `flow 0–4`, `symptoms` JSON, `notes`, `updated_at`, `deleted_at`, `synced_at`).
- [x] Entidad `cycle_log` en sync/Dexie/exportación/borrado/helpers/tests.
- [x] Nuevo `src/shared/cycle.ts`: inicios de periodo, promedio de ciclos (21–45 días), fase estimada, próximo periodo y textos de “estimación, no anticoncepción”.
- [x] Pantalla `Ciclo.tsx` (`/ciclo`): calendario mensual, flujo, síntomas (cólicos, cabeza, sensibilidad, cansancio, antojos, ánimo), notas y guardado offline.
- [x] Enlaces desde Progreso y Perfil; pruebas `test/shared/cycle.test.ts` y `test/web/ciclo.test.tsx`.

**Listo cuando:** registrar un día de flujo se sincroniza, se ve en el calendario y actualiza la estimación.

### Fase 7 — Respiración y descanso

**Objetivo:** sustituir meditación/sonidos de HUAWEI Health+ sin audio licenciado.

- [x] Migración `0035_practice.sql`: tabla `practice_logs` (`id`, `user_id`, `local_date`, `kind`, `pattern`, `minutes`, `logged_at`, `updated_at`, `deleted_at`, `synced_at`).
- [x] Entidad `practice_log` en sync/Dexie/exportación/borrado/helpers/tests.
- [x] Nuevo `src/shared/practice.ts`: patrones de respiración (caja 4-4-4-4, 4-7-8, suave 4-6) y duraciones (1, 3, 5 min).
- [x] Pantalla `Respiracion.tsx` (`/respiracion`): círculo animado con CSS (respeta `prefers-reduced-motion`), guía por fases, temporizador, vibración opcional y guardado de sesión. Opcional: ruido ambiente con Web Audio, sin archivos externos. *(Opcional omitido: ruido ambiente y push de descanso quedan fuera del alcance de esta pasada.)*
- [x] Enlaces desde Hoy (cuando energía baja) y Progreso; pruebas `test/shared/practice.test.ts` y `test/web/respiracion.test.tsx`.

**Listo cuando:** una sesión de 1 minuto se completa, se registra y no requiere red.

### Fase 8 — Widget Android

**Objetivo:** widget de inicio con el estado del día, sin red.

- [x] Plugin Capacitor `WidgetPlugin.java`: recibe un JSON y lo escribe en `SharedPreferences`.
- [x] `BrazadaWidget.java` (`AppWidgetProvider`) + `widget_brazada.xml`, `brazada_widget_info.xml`, receiver en `AndroidManifest.xml`; registrar el plugin en `MainActivity.java`.
- [x] Widget muestra kcal/proteína restantes, agua, racha, nivel y energía; al tocar abre Brazada. Sin botones de escritura en el MVP para no duplicar lógica de negocio.
- [x] `src/shared/widget.ts` (payload puro y probado) y `src/web/widget.ts` (llamada nativa no-op en web); actualizar desde `Hoy.tsx` al cargar el día.
- [x] Pruebas: `test/shared/widget.test.ts`; verificación manual en dispositivo/emulador. *(Pendiente del lado del usuario: compilar `cd android && ./gradlew assembleDebug` y probar el widget en dispositivo — en este entorno no hay SDK de Android.)*

**Listo cuando:** el widget refleja el último día abierto y abre la app al tocar.

### Fase 9 — Optimización y deuda técnica

**Objetivo:** dejar el proyecto mantenible y cerrar los huecos que no bloquean la cancelación.

- [x] Cerrar hallazgos de la rama actual `fix/aclaracion-de-platillos` (cantidades por alimento en la aclaración, frase de la pregunta compartida, negaciones en la nota). *(Cantidades por alimento y negaciones ya estaban implementados y probados (`amountTargets` en `refine-merge.ts`, `affirmed()` en `protein.ts`); quedó pendiente la frase compartida: ahora vive en `proteinAskPhrase` (`src/shared/protein.ts`) y la usan `parse.ts` y `NuevaComida.tsx`.)*
- [x] Dividir `Hoy.tsx` si aún concentra demasiada lógica y separar `NuevaComida.tsx` (~1088 líneas) y los reproductores (~1000 líneas) en componentes/hooks. *(Hecho sin cambios de comportamiento: Hoy 671→531 (`day-local.ts`); NuevaComida 1091→856 (`meal-model.ts`, `voice-input.ts`, PendingAiCard, ComboSuggestionCard, RepeatTab, FrequentTab, CookingMethodPicker); ReproductorRutina 1069→975 (`rutina-player.ts`); ReproductorPiscina 848→436 (`CronoPruebaCSS.tsx`, `HoldButton.tsx`, `pool-shared.ts`).)*
- [ ] Validar la visión con el conjunto de 20 comidas pesadas (error ≤ 20 %) y definir nombre definitivo de la app. *(Banco listo: `scripts/validate-vision.ts` + `data/vision-test.csv` (fotos en `data/fotos/`, ignoradas). Falta del usuario: pesar/fotografiar las 20 comidas y correr el script con su sesión; el nombre es decisión de producto.)*
- [x] Añadir CI que corra `npm test` y `npm run build`; añadir script de `typecheck` si falta. *(`.github/workflows/ci.yml` + `npm run typecheck`.)*
- [x] Higiene del repo: mover informes/capturas de la raíz a `docs/`, ignorar `*.apk` y `.DS_Store`. *(Informes a `docs/`, capturas a `docs/screenshots/`; `.gitignore` añade `*.apk`, `.DS_Store`, `android/.idea/`, `android/local.properties`.)*
- [x] Costo de IA: cachear resultados de comidas repetidas, evitar reenviar imagen en aclaraciones innecesarias y revisar `ai_runs`. *(Hecho: `parse_meal` lleva `cacheTtl` 24 h en el AI Gateway; `correctionNeedsPhoto` evita reenviar la foto en aclaraciones solo de cantidad; revisión de `ai_runs` en producción: ~$0.033 acumulados, sin bucles de error — repetidos ya cubiertos por `Idempotency-Key` y el modo Repetir.)*
- [x] Sincronización en segundo plano con WorkManager (opcional, si el tiempo lo permite) para reducir huecos de Health Connect. *(Equivalente web hecho y probado: `startHealthConnectWatch` reintenta `autoSyncHealthConnect` al volver la señal o el primer plano, con el throttle de 6 h. El WorkManager nativo real exigiría duplicar en Java la lectura de Health Connect y probar en dispositivo: queda como seguimiento.)*
- [x] Revisar privacidad: qué datos clínicos se envían a la IA, retención y consentimiento del puente. *(El coach no envía alergias/condiciones/medicamentos (probado en `test/worker/coach.test.ts`); ánimo y ciclo siguen las mismas reglas de sync/export/borrado. Revisión final de textos en Fase 10.)*
- [x] Mostrar VO₂/CSS, zonas y VFC sin fricción cuando el usuario lo pida, sin obligar a activar modo detalle. *(Hecho: tarjeta "Métricas avanzadas" en Progreso, plegada y con carga diferida; CSS cacheado para uso sin red, VO₂/zonas/VFC desde la base local.)*
- [ ] Spike opcional de puente propio con Huawei Health Kit solo si la licencia única de Health Sync no es suficiente. *(Condicional, diferido.)*

**Listo cuando:** suite y build en verde, CI activo y backlog priorizado.

### Fase 10 — Cierre, cancelación y documentación

- [ ] Confirmar cancelación de OtterLife y HUAWEI Health+ (si no se hizo antes). *(Pendiente del usuario: acción operativa en cada app.)*
- [ ] Confirmar Health Sync en licencia única o puente alternativo funcionando. *(Pendiente del usuario.)*
- [x] Actualizar `docs/especificacion.md` con ánimo, energía, ciclo, respiración, planes, widget y Coach IA. * (§5.5 contrato del Coach, §7c con todas las funciones y §11 pendientes actualizados.)*
- [x] Verificar que exportación y borrado de cuenta incluyen todas las tablas nuevas. * (Pruebas añadidas: exportación de `plans`/`cycle_logs`/`practice_logs`/ánimo en `ola3-datos.test.ts`; borrado de cuenta ampliado en `account.test.ts`.)*
- [x] Ejecutar `npm test` y `npm run build` completos. * (1485 pruebas + `typecheck` + build en verde.)*
- [x] Revisar textos de privacidad y avisos de salud. * (`Privacidad.tsx`: ánimo, ciclo, planes, respiración, Coach IA y exclusión de datos clínicos; `AvisoSalud.tsx`: energía/ciclo como estimación, ciclo no es anticoncepción, Coach y respiración no son atención médica.)*

**Listo cuando:** dejan de salir cargos recurrentes, los datos del reloj siguen llegando y la suite completa pasa.

## 5. Orden, dependencias y recortes

- **Orden recomendado:** 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10.
- **Fases 0–3** concentran la mayor parte del valor (base, energía, diagnóstico y Coach IA) y no añaden tablas nuevas salvo la columna de ánimo.
- **Fases 4–8** son independientes entre sí; se pueden recortar o reordenar sin romper lo anterior. Si se reordenan, **renumerar las migraciones** en el orden real de ejecución.
- **Fase 9** puede ejecutarse en paralelo desde el inicio, sin bloquear las demás.
- Cada entidad nueva exige tocar los mismos sitios: `entities.ts` (schema, `ENTITY_SCHEMAS`, `ENTITY_TABLE`), `worker/db/scoped.ts` (`SYNC_TABLES`), `web/db/local.ts` (`ENTITIES` + versión Dexie), `worker/export/routes.ts`, `worker/account/routes.ts` (`USER_TABLES`), `test/worker/helpers.ts`, `test/worker/scoped.test.ts` y las pruebas de sync.

## 6. Riesgos y cuidados

- **Pérdida local de datos del reloj** al guardar check-in: resolver la Fase 0 antes de cualquier pantalla nueva.
- **Privacidad:** ánimo y ciclo son datos sensibles; mismas reglas de sync, exportación y borrado.
- **Salud:** energía y ciclo con textos de estimación, sin diagnóstico ni anticoncepción.
- **Alcance:** no copiar ilustraciones ni mascota de OtterLife; SVG propios.
- **Widget:** solo espejo de lectura; no leer Health Connect ni sincronizar desde nativo.
- **Coach IA:** no inventar cifras ni diagnóstico; la cuota de `ai_runs` debe seguir aplicándose.
- **Migraciones:** no editar migraciones ya aplicadas; mantener el orden numérico.
- **Dependencia externa:** Health Sync sigue siendo un puente de terceros; documentar la licencia única.

## 7. Definition of Done global

- [ ] `npm test` en verde.
- [ ] `npm run build` en verde.
- [ ] Funciones nuevas operan offline salvo el Coach IA.
- [ ] Exportación y borrado de cuenta incluyen las tablas nuevas.
- [ ] Sin servicios de pago nuevos ni secretos en el repo.
- [ ] Documentación actualizada y decisiones de salud/privacidad respetadas.
