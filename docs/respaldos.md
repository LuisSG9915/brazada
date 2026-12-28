# Respaldos y restauración

## Qué se respalda hoy

| Dato | Dónde vive | Respaldo |
| --- | --- | --- |
| Cuentas y todos los registros | D1 `brazada` | **D1 Time Travel**, automático: permite volver a cualquier minuto de los últimos 30 días (7 en el plan gratuito de Workers; confirmar el plan en el panel de Cloudflare). |
| Fotos de comida y etiquetas | R2 `brazada-fotos` | **Ninguno**. R2 no versiona ni copia por defecto. Si se pierde un objeto, no se recupera. |
| Embeddings de alimentos | Vectorize `brazada-foods` | No hace falta: se reconstruyen con el backfill del cron (`backfillFoodEmbeddings`). |
| Datos aún no sincronizados | IndexedDB del teléfono | El teléfono los reenvía al sincronizar; por eso se pide `navigator.storage.persist()`. |

## Ver y restaurar D1

```bash
npx wrangler d1 time-travel info brazada
```

Anota el `bookmark` actual **antes** de restaurar: sirve para deshacer el restore.

```bash
npx wrangler d1 time-travel restore brazada --timestamp=2026-12-18T09:00:00Z
```

(también acepta `--bookmark=<id>`). El restore reemplaza la base completa en ese punto: todo lo escrito después se pierde.

Antes de restaurar, avisa a quien use la app (la base queda con el estado viejo y los teléfonos reenviarán lo que tengan en su cola de sincronización, que es lo que repone la mayor parte de lo perdido).

### Después de restaurar: que los teléfonos reenvíen lo suyo

Cada teléfono solo manda lo que aún no confirmaba el servidor, así que lo ya sincronizado y perdido con el restore no vuelve solo. Para pedírselo a todos, cambia la época de sincronización (cualquier valor nuevo sirve):

```bash
npx wrangler d1 execute brazada --remote --command "UPDATE app_meta SET value='2026-12-28' WHERE key='sync_epoch'"
```

En su siguiente sincronización, el teléfono ve la época nueva y vuelve a mandar todo lo que guarda. Gana el `updated_at` más nuevo, así que no pisa cambios posteriores. Lo que ningún teléfono tenga guardado no se recupera.

## Cuentas borradas que reaparecen

Un restore a un punto anterior revive las cuentas que se borraron después de ese punto. Para no violar el borrado:

- Cada `deleteAccountData` deja un objeto vacío `deletions/<user_id>` en R2. R2 no se toca con el restore de D1.
- El cron diario (09:00 UTC) ejecuta `reapplyDeletions` (`src/worker/account/restore-guard.ts`): si existe una cuenta con marcador, la vuelve a borrar (D1, R2 y Vectorize).
- Los marcadores se retiran a los 60 días (más que los 30 de Time Travel). El GC de fotos huérfanas los ignora.
- Tras un restore, **no esperes al cron**: dispara uno con `npx wrangler dev --test-scheduled` en local contra la base remota, o espera a las 09:00 UTC. Revisa en los logs la línea `restore-guard: cuenta borrada reapareció`.

El aviso de privacidad promete que las copias tardan hasta 30 días en purgarse: coincide con Time Travel.

## Copia manual (opcional)

```bash
npx wrangler d1 export brazada --remote --output=respaldo-$(date +%F).sql
```

El archivo contiene datos de salud de todas las personas usuarias: guárdalo cifrado, no lo subas a un repositorio y bórralo al terminar. No incluye lo borrado a mano después, así que una copia manual **no** cumple el plazo de 30 días de la política de privacidad si se conserva más tiempo.

## Pendiente (no hecho)

- Copiar R2 a otro bucket o proveedor si las fotos importan.
- Probar un restore completo en una base de prueba (`wrangler d1 create brazada-restore-test`) antes de necesitarlo.
