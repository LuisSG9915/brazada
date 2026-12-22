import { Hono } from 'hono';
import { z } from 'zod';
import { EXERCISE_NAME_MAX, OWN_MUSCLES, OWN_PLACES } from '../../shared/own-exercises';
import { newId } from '../../shared/ids';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';

export type ExerciseHit = {
  id: string; name: string; muscle_groups: string[]; place: string | null; images: string[]; owner: 'global' | 'mio';
  /** Propio que la persona quitó: solo sirve para dar nombre a series guardadas. */
  archived?: boolean;
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const GYM_PLACES = new Set(['gimnasio', 'barra', 'maquinas', 'poleas']);
const matchesPlace = (rowPlace: string | null, filter?: string) =>
  !filter || (filter === 'gimnasio' ? GYM_PLACES.has(rowPlace ?? '') : rowPlace === filter);

/** Ejercicios visibles (globales + propios). El catálogo es chico: se filtra en memoria sin acentos. */
export async function searchExercises(db: D1Database, userId: string, q: string, place?: string, archived = false): Promise<ExerciseHit[]> {
  const rows = await scoped(db, userId).all<{
    id: string; name: string; muscle_groups: string; place: string | null; images: string | null; owner: 'global' | 'mio'; archived_at: string | null;
  }>(
    `SELECT id, name, muscle_groups, place, images, CASE WHEN owner_user_id IS NULL THEN 'global' ELSE 'mio' END AS owner, archived_at
     FROM exercises WHERE (owner_user_id IS NULL OR owner_user_id = :uid)${archived ? '' : ' AND archived_at IS NULL'} ORDER BY (owner_user_id IS NULL), name`,
  );
  const words = fold(q).split(/\s+/).filter(Boolean);
  return rows
    .filter((r) => matchesPlace(r.place, place) && words.every((w) => fold(r.name).includes(w)))
    .map(({ archived_at, ...r }) => ({
      ...r,
      ...(archived_at ? { archived: true } : {}),
      muscle_groups: JSON.parse(r.muscle_groups) as string[],
      images: r.images ? (JSON.parse(r.images) as string[]) : [],
    }));
}

export const exerciseRoutes = new Hono<AppEnv>();
exerciseRoutes.get('/', async (c) =>
  c.json(await searchExercises(c.env.DB, c.var.userId, c.req.query('q') ?? '', c.req.query('place') || undefined, c.req.query('archived') === '1')));

const exerciseInput = z.object({
  name: z.string().trim().min(2).max(EXERCISE_NAME_MAX),
  muscle: z.enum(OWN_MUSCLES),
  place: z.enum(OWN_PLACES),
});
const MAX_OWN_EXERCISES = 100;

const duplicated = async (db: D1Database, userId: string, name: string, except = '') =>
  (await scoped(db, userId).all<{ id: string; name: string }>('SELECT id, name FROM exercises WHERE owner_user_id = :uid AND archived_at IS NULL'))
    .some((r) => r.id !== except && fold(r.name) === fold(name));

const hit = (id: string, d: z.infer<typeof exerciseInput>): ExerciseHit =>
  ({ id, name: d.name, muscle_groups: [d.muscle], place: d.place, images: [], owner: 'mio' });

exerciseRoutes.post('/', async (c) => {
  const input = exerciseInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const { DB } = c.env, userId = c.var.userId, d = input.data;
  // Cuenta también los archivados: siguen ocupando sitio en el catálogo que baja el teléfono.
  const n = await scoped(DB, userId).first<{ n: number }>('SELECT count(*) AS n FROM exercises WHERE owner_user_id = :uid');
  if ((n?.n ?? 0) >= MAX_OWN_EXERCISES) return c.json({ error: 'demasiados_ejercicios' }, 409);
  if (await duplicated(DB, userId, d.name)) return c.json({ error: 'ejercicio_repetido' }, 409);
  const id = newId();
  await scoped(DB, userId).run(
    "INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images) VALUES (?, :uid, ?, ?, ?, '[]')",
    id, d.name, JSON.stringify([d.muscle]), d.place,
  );
  return c.json(hit(id, d), 201);
});

exerciseRoutes.put('/:id', async (c) => {
  const input = exerciseInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const id = c.req.param('id'), d = input.data;
  if (await duplicated(c.env.DB, c.var.userId, d.name, id)) return c.json({ error: 'ejercicio_repetido' }, 409);
  const r = await scoped(c.env.DB, c.var.userId).run(
    'UPDATE exercises SET name = ?, muscle_groups = ?, place = ? WHERE id = ? AND owner_user_id = :uid AND archived_at IS NULL',
    d.name, JSON.stringify([d.muscle]), d.place, id,
  );
  return r.meta.changes ? c.json(hit(id, d)) : c.json({ error: 'no_encontrado' }, 404);
});

/** Siempre archiva: las series guardadas (también las que aún no sincroniza un teléfono) siguen apuntando al ejercicio. */
exerciseRoutes.delete('/:id', async (c) => {
  const r = await scoped(c.env.DB, c.var.userId).run(
    'UPDATE exercises SET archived_at = ? WHERE id = ? AND owner_user_id = :uid AND archived_at IS NULL', new Date().toISOString(), c.req.param('id'),
  );
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: 'no_encontrado' }, 404);
});
