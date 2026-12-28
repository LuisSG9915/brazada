import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { isIsoDateTime, type Mutation } from '../../shared/entities';
import { applyMutations, changesSince, staleRows } from './apply';

export const MAX_MUTATIONS = 200;

const body = z.object({
  /** Cuenta dueña de la base local; ausente en versiones anteriores. */
  user_id: z.string().max(64).optional(),
  cursor: z.string().refine(isIsoDateTime).nullable(),
  /** Entidades que conoce el cliente; ausente en versiones anteriores a los hábitos. */
  entities: z.array(z.string().max(40)).max(100).optional(),
  mutations: z.array(
    z.object({
      id: z.string(),
      entity: z.string(),
      op: z.string(),
      data: z.record(z.string(), z.unknown()),
      updated_at: z.string(),
    }),
  ),
});

export const syncRoutes = new Hono<AppEnv>();

syncRoutes.post('/', async (c) => {
  const raw = await c.req.json<{ mutations?: unknown }>().catch(() => null);
  if (raw && Array.isArray(raw.mutations) && raw.mutations.length > MAX_MUTATIONS) {
    return c.json({ error: 'demasiadas_mutaciones' }, 413);
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success) return c.json({ error: 'peticion_invalida' }, 400);
  // La sesión cambió de cuenta sin limpiar el teléfono: ni se guardan sus cambios ni se le mandan los de esta.
  if (parsed.data.user_id && parsed.data.user_id !== c.var.userId) return c.json({ error: 'otra_cuenta' }, 409);
  const { applied, rejected, stale, clipped } = await applyMutations(
    c.env.DB,
    c.var.userId,
    parsed.data.mutations as Mutation[],
  );
  const { changes, cursor, more } = await changesSince(
    c.env.DB,
    c.var.userId,
    parsed.data.cursor,
    parsed.data.entities,
  );
  // Lo que perdió el last-write-wins vuelve con la fila ganadora aunque su synced_at quede antes del cursor.
  const winners = await staleRows(c.env.DB, c.var.userId, stale);
  const epoch = await c.env.DB.prepare("SELECT value FROM app_meta WHERE key = 'sync_epoch'").first<{
    value: string;
  }>();
  return c.json({
    // Cambia cuando se restaura la base (docs/respaldos.md): el teléfono vuelve a mandar todo lo suyo.
    epoch: epoch?.value ?? null,
    clipped,
    user_id: c.var.userId,
    applied,
    rejected,
    changes: [...changes, ...winners],
    cursor: cursor || parsed.data.cursor,
    more,
  });
});
