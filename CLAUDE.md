# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

Los comandos de pruebas, tipos, lint y formato están en `AGENTS.md` (importado arriba). Este archivo cubre lo demás.

## Qué es

PWA de nutrición, entrenamiento (natación y gimnasio), sueño y respiración, en español de México. El nombre visible es **Tali Fitness**; `brazada` es el nombre interno (repo, Worker, base D1, claves de `localStorage`, `app.brazada`). Código, comentarios, pruebas, commits (`feat(respiracion): …`) y textos de la app van en español.

## Otros comandos

- `npm run dev`: Vite con el Worker en local. Copia antes `.dev.vars.example` a `.dev.vars`; `DEV_LOG_OTP=1` escribe el código de acceso en la consola.
- `npx wrangler d1 migrations apply brazada --local`: aplica las migraciones a la base local.
- `npm run build`. CI (`.github/workflows/ci.yml`) corre tipos, lint, formato, pruebas y build, y además compila Android con R8 y sus pruebas JVM.
- `npm run deploy` publica en producción (`brazada.lectal.app`) y **no** aplica migraciones: van antes, con `npx wrangler d1 migrations apply brazada --remote`. Ambas cosas solo con permiso de la persona.
- Android: `npx cap sync android` exige `BRAZADA_URL`; luego, en `android/`, `./gradlew :app:testDebugUnitTest :app:assembleRelease`.

## Arquitectura

Un solo Worker de Cloudflare sirve la API y la PWA.

- `src/shared/`: lógica de dominio pura (metas, carga, progresión, readiness, seguridad, respiración) y esquemas zod. La usan el navegador y el Worker, así que no puede depender de ninguno de los dos.
- `src/worker/`: API con Hono sobre D1 y R2, Workers AI y Vectorize. `index.ts` monta las rutas y contiene el cron de cada 15 minutos (recordatorios, revisión semanal, TDEE, purgas).
- `src/web/`: Preact con `preact-iso`. `app.tsx` tiene las rutas (pantallas con `lazy`), `db/` la base local y la sincronización, `sw.ts` el service worker.
- `android/`: Capacitor. El APK carga la web desplegada (`server.url`), por lo que la web se actualiza antes que el APK: el código web debe tolerar plugins nativos viejos o ausentes. Los plugins propios (Health Connect en segundo plano, widget, temporizador, pulso) están en `android/app/src/main/java/app/brazada/`.

### Datos sin conexión y sincronización

Es el flujo central; cruza `src/web/db/local.ts`, `src/web/db/sync.ts`, `src/shared/entities.ts` y `src/worker/sync/apply.ts`.

1. Las pantallas escriben con `save()` / `remove()` de `local.ts`: guardan en Dexie y encolan en `outbox` en una misma transacción. No escribas directo en las tablas de entidades: ese cambio no se sincroniza.
2. `POST /api/sync` manda la cola y recibe los cambios desde un cursor. Gana el `updated_at` más nuevo; `synced_at` es hora del servidor y solo sirve de cursor. Quien escriba en una tabla sincronizada desde el Worker debe poner `synced_at` (`SQL_NOW`) o el teléfono no se entera.
3. El servidor valida con zod, comprueba dueño, padres y consentimiento, y calcula los derivados (nutrientes, carga, Hooper). Un rechazo (`Reject`) es definitivo; cualquier otro error hace fallar la petición para que el teléfono reintente.
4. `KEEP_IF_NULL` (`src/shared/entity-constants.ts`) lista columnas que un cliente viejo no debe borrar al mandar `null`. Una columna nueva en una tabla existente suele necesitarlo.

IDs: ULID creados en el cliente, salvo `wellness` (la fecha), `profile` (`'profile'`), `day_status` y `habit_log` (derivados). `local_date` es `YYYY-MM-DD` en la zona de la persona; las marcas de tiempo son ISO en UTC.

Una **entidad sincronizada nueva** toca:

- la migración, y `ENTITY_SCHEMAS` y `ENTITY_TABLE` en `src/shared/entities.ts`;
- `SYNC_TABLES` en `src/worker/db/scoped.ts`;
- `LATE_ENTITIES` en `src/worker/sync/apply.ts` (un cliente que recibe una tabla desconocida deja de sincronizar) y `HEALTH_ENTITIES` si es dato de salud;
- `ENTITIES` y una versión nueva de Dexie en `src/web/db/local.ts`, borrando el cursor en `upgrade`. Las versiones anteriores no se tocan;
- la exportación (`src/worker/export/routes.ts`), el borrado de cuenta (`USER_TABLES` en `src/worker/account/routes.ts`) y, si aplica, `src/worker/purge-tombstones.ts`;
- `test/worker/helpers.ts` (limpieza) y `test/worker/scoped.test.ts` (lista de tablas).

El resumen del día se calcula dos veces: en el Worker (`src/worker/day/summary.ts`) y sin red en `src/web/day-local.ts`. Un cambio en uno suele tocar el otro; lo común va en `src/shared/`.

### Reglas del servidor

- El usuario sale de la sesión (`c.var.userId`), nunca del cuerpo. Usa `scoped(db, userId)`, que exige `:uid` en cada consulta.
- Todo `POST` a `/api/*` debe ser `application/json` (protección CSRF). Las rutas públicas están en `PUBLIC`, en `src/worker/auth/session.ts`.
- Toda llamada a un modelo de texto o visión pasa por `runAi` (`src/worker/ai/run.ts`): consentimiento, tope diario de gasto de la app, cuota por persona, registro en `ai_runs` y validación con zod. La IA identifica alimentos y estima cantidades; los macros se calculan desde el catálogo.
- Las rutas de IA que se reintentan solas (como las capturas hechas sin red, `pending_ai`) usan `withIdempotency` para no cobrar dos veces.
- Los datos de salud requieren `hasHealthConsent`, que además excluye a menores de 18. Si cambia el alcance del tratamiento de datos, sube `CONSENT_VERSION` y revisa `public/privacidad.html`, `src/web/screens/Privacidad.tsx` y `AvisoSalud.tsx`.

### Reglas de la web

- La CSP (`public/_headers`) es estricta: solo recursos del propio dominio y sin `style="…"` como texto. Lo comprueba `test/web/csp.test.ts`.

## Migraciones y archivos generados

- No edites una migración ya aplicada: crea la siguiente en número. Las pruebas del Worker las aplican todas.
- `src/shared/exercise-meta.ts`, `src/shared/exercise-videos.ts` y `src/web/voz-manifest.json` se generan con `scripts/` (el uso está en la cabecera de cada script o, para la voz, en su README). No los edites a mano.
- Una frase de voz o un ejercicio nuevo necesita su clip en `public/voz/`, que solo se genera en Mac con Apple silicon (`scripts/voz/README.md`). `test/web/voz-manifest.test.ts` falla si falta.
- Los videos de ejercicios viven en R2, no en git: `docs/produccion-videos-ejercicios.md`.

## Documentación

- `docs/superpowers/specs/` y `docs/superpowers/plans/`: diseño y plan de cada función, por fecha. Son la mejor fuente para el porqué de una función.
- `docs/especificacion.md`: principios y modelo de datos originales; en parte superada (menciona Drizzle, que no se usa).
- `docs/respaldos.md`: restaurar D1 y evitar que reaparezcan cuentas borradas.
