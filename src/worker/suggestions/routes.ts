import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { isLocalDate } from '../../shared/dates';
import { aiBlockedStatus } from '../ai/run';
import { closeDay, closeDayInput } from './close-day';
import {
  SportNotInProfileError,
  generateWorkoutSuggestion,
  getTodayWorkoutSuggestion,
  setSuggestionAccepted,
  suggestWorkoutInput,
  userToday,
} from './suggest';

export const suggestionRoutes = new Hono<AppEnv>();

suggestionRoutes.get('/workout', async (c) => {
  const qDate = c.req.query('date');
  if (qDate !== undefined && !isLocalDate(qDate)) {
    return c.json({ error: 'fecha_invalida' }, 400);
  }
  const date = qDate ?? (await userToday(c.env.DB, c.var.userId));
  return c.json(await getTodayWorkoutSuggestion({ env: c.env, userId: c.var.userId }, date));
});

suggestionRoutes.post('/workout', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = suggestWorkoutInput.safeParse(body ?? {});
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  try {
    return c.json(await generateWorkoutSuggestion({ env: c.env, userId: c.var.userId }, parsed.data), 201);
  } catch (e) {
    if (e instanceof SportNotInProfileError) return c.json({ error: 'datos_invalidos' }, 400);
    throw e;
  }
});

suggestionRoutes.post('/close-day', async (c) => {
  const parsed = closeDayInput.safeParse((await c.req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await closeDay({ env: c.env, userId: c.var.userId }, parsed.data);
  if ('error' in r) return c.json(r, aiBlockedStatus(r) ?? 409);
  return c.json(r);
});

const acceptInput = z.object({ accepted: z.union([z.literal(0), z.literal(1)]) });

suggestionRoutes.patch('/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = acceptInput.safeParse(body);
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  const ok = await setSuggestionAccepted(c.env.DB, c.var.userId, c.req.param('id'), parsed.data.accepted);
  if (!ok) return c.json({ error: 'no_encontrado' }, 404);
  return c.json({ ok: true, accepted: parsed.data.accepted });
});
