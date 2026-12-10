import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import type { Mutation } from '../../shared/entities';
import { applyMutations, changesSince } from './apply';

export const MAX_MUTATIONS = 200;

const body = z.object({
  cursor: z.string().nullable(),
  mutations: z.array(z.object({
    id: z.string(),
    entity: z.string(),
    op: z.string(),
    data: z.record(z.string(), z.unknown()),
    updated_at: z.string(),
  })),
});

export const syncRoutes = new Hono<AppEnv>();

syncRoutes.post('/', async (c) => {
  const raw = await c.req.json<{ mutations?: unknown }>().catch(() => null);
  if (raw && Array.isArray(raw.mutations) && raw.mutations.length > MAX_MUTATIONS) {
    return c.json({ error: 'demasiadas_mutaciones' }, 413);
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success) return c.json({ error: 'peticion_invalida' }, 400);
  const { applied, rejected } = await applyMutations(c.env.DB, c.var.userId, parsed.data.mutations as Mutation[]);
  const { changes, cursor } = await changesSince(c.env.DB, c.var.userId, parsed.data.cursor);
  return c.json({ applied, rejected, changes, cursor: cursor || parsed.data.cursor });
});
