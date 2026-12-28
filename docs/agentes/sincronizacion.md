# Sincronización y datos sin conexión

Léelo antes de tocar `src/web/db/`, `src/worker/sync/`, el resumen del día o una tabla sincronizada, o de crear una entidad. La regla de escribir con `save()` / `remove()` está en `CLAUDE.md`.

## Cómo funciona

- `POST /api/sync` manda la cola y recibe los cambios desde un cursor. Gana el `updated_at` más nuevo; `synced_at` es hora del servidor y solo sirve de cursor. Quien escriba en una tabla sincronizada desde el Worker debe poner `synced_at` (`SQL_NOW`) o el teléfono no se entera.
- El servidor valida con zod, comprueba dueño, padres y consentimiento, y calcula los derivados (nutrientes, carga, Hooper). Un rechazo (`Reject`) es definitivo; cualquier otro error hace fallar la petición para que el teléfono reintente.
- `KEEP_IF_NULL` (`src/shared/entity-constants.ts`) lista columnas que un cliente viejo no debe borrar al mandar `null`. Una columna nueva en una tabla existente suele necesitarlo.

IDs: ULID creados en el cliente, salvo `wellness` (la fecha), `profile` (`'profile'`), `day_status` y `habit_log` (derivados). `local_date` es `YYYY-MM-DD` en la zona de la persona; las marcas de tiempo son ISO en UTC.

## Entidad nueva

Una **entidad sincronizada nueva** toca:

- la migración, y `ENTITY_SCHEMAS` y `ENTITY_TABLE` en `src/shared/entities.ts`;
- `SYNC_TABLES` en `src/worker/db/scoped.ts`;
- `LATE_ENTITIES` en `src/worker/sync/apply.ts` (un cliente que recibe una tabla desconocida deja de sincronizar) y `HEALTH_ENTITIES` si es dato de salud;
- `ENTITIES` y una versión nueva de Dexie en `src/web/db/local.ts`, borrando el cursor en `upgrade`. Las versiones anteriores no se tocan;
- la exportación (`src/worker/export/routes.ts`), el borrado de cuenta (`USER_TABLES` en `src/worker/account/routes.ts`) y, si aplica, `src/worker/purge-tombstones.ts`;
- `test/worker/helpers.ts` (limpieza) y `test/worker/scoped.test.ts` (lista de tablas).

## Resumen del día

El resumen del día se calcula dos veces: en el Worker (`src/worker/day/summary.ts`) y sin red en `src/web/day-local.ts`. Un cambio en uno suele tocar el otro; lo común va en `src/shared/`.
