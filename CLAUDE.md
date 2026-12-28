# CLAUDE.md

@AGENTS.md

Los comandos de pruebas, tipos, lint y formato están en `AGENTS.md` (importado arriba). Este archivo cubre lo demás.

## Qué es

PWA de nutrición, entrenamiento (natación y gimnasio), sueño y respiración, en español de México. El nombre visible es **Tali Fitness**; `brazada` es el nombre interno (repo, Worker, base D1, claves de `localStorage`, `app.brazada`). Código, comentarios, pruebas, commits (`feat(respiracion): …`) y textos de la app van en español.

## Otros comandos

- `npm run dev`: Vite con el Worker en local. Copia antes `.dev.vars.example` a `.dev.vars`; `DEV_LOG_OTP=1` escribe el código de acceso en la consola.
- `npx wrangler d1 migrations apply brazada --local`: aplica las migraciones a la base local.
- `npm run build`. CI (`.github/workflows/ci.yml`) corre tipos, lint, formato, pruebas y build, y además compila Android con R8 y sus pruebas JVM.
- Publicar en producción (`npm run deploy`, `brazada.lectal.app`) y migrar la base remota afectan a usuarios reales y no siempre se pueden deshacer: pide permiso antes de cada uno. El deploy no aplica migraciones; van primero, con `npx wrangler d1 migrations apply brazada --remote`.
- Android: `npx cap sync android` exige `BRAZADA_URL`; luego, en `android/`, `./gradlew :app:testDebugUnitTest :app:assembleRelease`.

## Arquitectura

Un solo Worker de Cloudflare sirve la API y la PWA.

- `src/shared/`: lógica de dominio pura (metas, carga, progresión, readiness, seguridad, respiración) y esquemas zod. La usan el navegador y el Worker, así que no puede depender de ninguno de los dos.
- `src/worker/`: API con Hono sobre D1 y R2, Workers AI y Vectorize. `index.ts` monta las rutas y contiene el cron de cada 15 minutos (recordatorios, revisión semanal, TDEE, purgas).
- `src/web/`: Preact con `preact-iso`. `app.tsx` tiene las rutas (pantallas con `lazy`), `db/` la base local y la sincronización, `sw.ts` el service worker.
- `android/`: Capacitor. El APK carga la web desplegada (`server.url`), por lo que la web se actualiza antes que el APK: el código web debe tolerar plugins nativos viejos o ausentes. Los plugins propios (Health Connect en segundo plano, widget, temporizador, pulso) están en `android/app/src/main/java/app/brazada/`.

### Datos sin conexión y sincronización

Es el flujo central; cruza `src/web/db/local.ts`, `src/web/db/sync.ts`, `src/shared/entities.ts` y `src/worker/sync/apply.ts`.

- Las pantallas escriben con `save()` / `remove()` de `local.ts`: guardan en Dexie y encolan en `outbox` en una misma transacción. No escribas directo en las tablas de entidades: ese cambio no se sincroniza.
- Antes de tocar `src/web/db/`, `src/worker/sync/`, el resumen del día o una tabla sincronizada, o de crear una entidad, lee `docs/agentes/sincronizacion.md`.

### Reglas del servidor

- Toma el usuario de la sesión (`c.var.userId`), no del cuerpo: si no, alguien podría leer o modificar datos ajenos. Usa `scoped(db, userId)`, que exige `:uid` en cada consulta.
- Todo `POST` a `/api/*` debe ser `application/json` (protección CSRF). Las rutas públicas están en `PUBLIC`, en `src/worker/auth/session.ts`.
- Toda llamada a un modelo de texto o visión pasa por `runAi` (`src/worker/ai/run.ts`): consentimiento, tope diario de gasto de la app, cuota por persona, registro en `ai_runs` y validación con zod. La IA identifica alimentos y estima cantidades; los macros se calculan desde el catálogo.
- Las rutas de IA que se reintentan solas (como las capturas hechas sin red, `pending_ai`) usan `withIdempotency` para no cobrar dos veces.
- Los datos de salud requieren `hasHealthConsent`, que rechaza a quien tenga una fecha de nacimiento de menor de 18. Si la fecha falta, no bloquea. Si cambia el alcance del tratamiento de datos, sube `CONSENT_VERSION` y revisa `public/privacidad.html`, `src/web/screens/Privacidad.tsx` y `AvisoSalud.tsx`.

### Reglas de la web

- La CSP (`public/_headers`) es estricta: solo recursos del propio dominio y sin `style="…"` como texto. Lo comprueba `test/web/csp.test.ts`.

## Migraciones y archivos generados

- No edites una migración ya aplicada: D1 no la vuelve a ejecutar y las bases quedarían distintas. Crea la siguiente en número. Ojo: `scripts/build-exercises.ts` reescribe la 0054; cambia su destino antes de usarlo. Las pruebas del Worker las aplican todas.
- Antes de cambiar ejercicios, videos o frases de voz, lee `docs/agentes/contenido-generado.md`: hay archivos generados que no se editan a mano.

## Documentación

- `docs/superpowers/specs/` y `docs/superpowers/plans/`: diseño y plan de cada función, por fecha. Son la mejor fuente para el porqué de una función.
- `docs/especificacion.md`: principios y modelo de datos originales; en parte superada (menciona Drizzle, que no se usa).
- `docs/respaldos.md`: restaurar D1 y evitar que reaparezcan cuentas borradas.
