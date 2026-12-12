import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';

export type ExerciseHit = {
  id: string; name: string; muscle_groups: string[]; place: string | null; images: string[]; owner: 'global' | 'mio';
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const GYM_PLACES = new Set(['gimnasio', 'barra', 'maquinas', 'poleas']);
const matchesPlace = (rowPlace: string | null, filter?: string) =>
  !filter || (filter === 'gimnasio' ? GYM_PLACES.has(rowPlace ?? '') : rowPlace === filter);

/** Ejercicios visibles (globales + propios). El catálogo es chico: se filtra en memoria sin acentos. */
export async function searchExercises(db: D1Database, userId: string, q: string, place?: string): Promise<ExerciseHit[]> {
  const rows = await scoped(db, userId).all<{
    id: string; name: string; muscle_groups: string; place: string | null; images: string | null; owner: 'global' | 'mio';
  }>(
    `SELECT id, name, muscle_groups, place, images, CASE WHEN owner_user_id IS NULL THEN 'global' ELSE 'mio' END AS owner
     FROM exercises WHERE owner_user_id IS NULL OR owner_user_id = :uid ORDER BY (owner_user_id IS NULL), name`,
  );
  const words = fold(q).split(/\s+/).filter(Boolean);
  return rows
    .filter((r) => matchesPlace(r.place, place) && words.every((w) => fold(r.name).includes(w)))
    .map((r) => ({
      ...r,
      muscle_groups: JSON.parse(r.muscle_groups) as string[],
      images: r.images ? (JSON.parse(r.images) as string[]) : [],
    }));
}

export const exerciseRoutes = new Hono<AppEnv>();
exerciseRoutes.get('/', async (c) =>
  c.json(await searchExercises(c.env.DB, c.var.userId, c.req.query('q') ?? '', c.req.query('place') || undefined)));
