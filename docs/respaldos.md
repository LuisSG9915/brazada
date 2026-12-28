# Respaldos y restauración

## Qué se respalda hoy

| Dato | Dónde vive | Respaldo |
| --- | --- | --- |
| Cuentas y todos los registros | D1 `brazada` | **D1 Time Travel**, automático: permite volver a cualquier minuto de los últimos 30 días (7 en el plan gratuito de Workers; confirmar el plan en el panel de Cloudflare). |
| Fotos de comida, etiquetas y progreso | R2 `brazada-fotos` | **Copia cada hora** en `brazada-fotos-copia`, otro bucket privado de la misma cuenta. Lo borrado se conserva ahí 27 días. Ver [Copia de las fotos](#copia-de-las-fotos). |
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

Si la base vuelve atrás, las fotos recientes parecen no tener dueño y la limpieza podría borrarlas: sigue los pasos de [Restaurar la base sin perder fotos](#restaurar-la-base-sin-perder-fotos).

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

## Copia de las fotos

`src/worker/photo-copy.ts` corre en la primera vuelta del cron de cada hora:

1. Copia las fotos nuevas a `vivas/`, en `brazada-fotos-copia`.
2. Pasa a `borradas/` las que ya no están en el original y las elimina a los 27 días. La limpieza puede tardar hasta 2 días en quitar la foto de una comida borrada; con ese margen se cumplen los 30 días que promete el aviso de privacidad.
3. Anota el resultado en `estado.json`, que se ve en Estado de la app.

Procesa hasta 200 fotos por vuelta; si hay más, sigue en la siguiente. Si desaparecen de golpe al menos 10 fotos y más del 25 %, registra un error, pero las guarda igual.

**Antes del primer despliegue** hay que crear el bucket, sin acceso público:

```bash
npx wrangler r2 bucket create brazada-fotos-copia
```

### Limpieza y freno

La limpieza diaria (09:00 UTC, `src/worker/meals/r2-gc.ts`) borra las fotos con más de 24 horas que la base no usa; las de comidas analizadas que nadie guardó esperan 30 días (`photo-grace.ts`). Se detiene si:

- no hay ninguna cuenta en la base y sí hay fotos sin registro, o
- hay al menos 10 fotos sin registro y son más del 25 % de las revisadas.

Solo cuentan las que ya no están en espera. Eso apunta a una base restaurada o dañada. Al detenerse solo borra las fotos de comidas que la persona eliminó, y en Estado de la app aparece `limpieza de fotos detenida`. **No la fuerces sin averiguar antes por qué se detuvo.**

### Órdenes: `npm run fotos`

Trabaja sobre **producción** con tu sesión de wrangler. Con `--local` usa el almacén de `npm run dev`.

| Orden | Qué hace | Confirmación |
| --- | --- | --- |
| `npm run fotos` | Muestra la ayuda | No |
| `npm run fotos -- estado` | Última copia y órdenes puestas; no cambia nada | No |
| `npm run fotos -- pausar` | Detiene la limpieza hasta reanudarla | No |
| `npm run fotos -- reanudar` | Quita la pausa | Escribir `REANUDAR` |
| `npm run fotos -- recuperar` | Devuelve las fotos que la base usa y faltan | Escribir `RECUPERAR` |
| `npm run fotos -- forzar` | La próxima limpieza borra sin freno, una sola vez | Escribir `BORRAR` |
| `npm run fotos -- cancelar-recuperar` y `cancelar-forzar` | Quitan la orden si aún no se cumple | No |

La confirmación se escribe en la terminal: no hay opción para saltársela y falla si no hay una persona. `recuperar` y `forzar` piden además una copia de menos de 3 horas; `forzar`, que esté completa.

### Restaurar la base sin perder fotos

1. `npm run fotos -- pausar`.
2. Restaura D1 como se explica arriba y cambia la época de sincronización, para que los teléfonos reenvíen lo suyo.
3. `npm run fotos -- recuperar`: la siguiente copia devuelve las fotos borradas después de ese punto, salvo las de cuentas eliminadas.
4. Espera a que `npm run fotos -- estado` diga `Recuperar pendiente: no`. Con muchas fotos tarda varias horas.
5. Da tiempo a que los teléfonos sincronicen y comprueba en la app que las fotos se ven.
6. `npm run fotos -- reanudar`.

## Copia manual (opcional)

```bash
npx wrangler d1 export brazada --remote --output=respaldo-$(date +%F).sql
```

El archivo contiene datos de salud de todas las personas usuarias: guárdalo cifrado, no lo subas a un repositorio y bórralo al terminar. No incluye lo borrado a mano después, así que una copia manual **no** cumple el plazo de 30 días de la política de privacidad si se conserva más tiempo.

## Pendiente (no hecho)

- Copiar las fotos a otro proveedor: la copia vive en la misma cuenta de Cloudflare, así que no protege si se pierde la cuenta.
- Probar un restore completo en una base de prueba (`wrangler d1 create brazada-restore-test`) antes de necesitarlo.
