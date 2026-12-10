import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';
import { addDays, localDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { z } from 'zod';

export type FoodHit = {
  id: string; name_es: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number;
  fiber_g: number | null; sodium_mg: number | null; potassium_mg: number | null; magnesium_mg: number | null;
  calcium_mg: number | null; iron_mg: number | null;
  default_portion_g: number | null; portion_label: string | null; owner: 'global' | 'mio';
};

const FOOD_COLS = `f.id, f.name_es, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.sodium_mg, f.potassium_mg,
  f.magnesium_mg, f.calcium_mg, f.iron_mg, f.default_portion_g, f.portion_label,
  CASE WHEN f.owner_user_id IS NULL THEN 'global' ELSE 'mio' END AS owner`;

/** Convierte texto libre en una consulta FTS5 segura: cada palabra como prefijo, todas requeridas. */
export function ftsQuery(q: string): string | null {
  const tokens = q.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return tokens.length ? tokens.map((t) => `"${t}"*`).join(' ') : null;
}

/** Busca en el catálogo visible para el usuario: propios primero, luego por relevancia. */
export async function searchFoods(db: D1Database, userId: string, q: string, limit = 20): Promise<FoodHit[]> {
  const match = ftsQuery(q);
  if (!match) return [];
  return scoped(db, userId).all<FoodHit>(
    `SELECT ${FOOD_COLS} FROM foods_fts JOIN foods f ON f.rowid = foods_fts.rowid
     WHERE foods_fts MATCH ? AND (f.owner_user_id IS NULL OR f.owner_user_id = :uid)
     ORDER BY (f.owner_user_id IS NULL), bm25(foods_fts) LIMIT ?`,
    match, limit,
  );
}

export async function frequentFoods(db: D1Database, userId: string, sinceDate: string, limit = 30): Promise<FoodHit[]> {
  return scoped(db, userId).all<FoodHit>(
    `SELECT ${FOOD_COLS}, count(*) AS uses FROM meal_items mi
     JOIN meals m ON m.id = mi.meal_id AND m.user_id = :uid
     JOIN foods f ON f.id = mi.food_id
     WHERE mi.user_id = :uid AND mi.deleted_at IS NULL AND m.deleted_at IS NULL AND m.local_date >= ?
     GROUP BY f.id ORDER BY uses DESC, f.name_es LIMIT ?`,
    sinceDate, limit,
  );
}

const clampLimit = (v: string | undefined, def: number, max: number) =>
  Math.min(max, Math.max(1, Number.parseInt(v ?? '', 10) || def));

export const foodRoutes = new Hono<AppEnv>();

foodRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  if (!ftsQuery(q)) return c.json({ error: 'q_requerido' }, 400);
  return c.json(await searchFoods(c.env.DB, c.var.userId, q, clampLimit(c.req.query('limit'), 20, 50)));
});

foodRoutes.get('/frequent', async (c) => {
  const user = await c.env.DB.prepare('SELECT tz FROM users WHERE id = ?').bind(c.var.userId).first<{ tz: string }>();
  const since = addDays(localDate(new Date().toISOString(), user?.tz ?? 'America/Mexico_City'), -30);
  return c.json(await frequentFoods(c.env.DB, c.var.userId, since, clampLimit(c.req.query('limit'), 30, 100)));
});

const g100 = z.number().finite().min(0).max(100);
const mg = z.number().finite().min(0).max(50_000).nullish();
/** Alimento personal, valores por 100 g (el cliente convierte desde la etiqueta). */
export const personalFoodSchema = z.object({
  name_es: z.string().trim().min(2).max(80),
  aliases: z.string().trim().max(200).default(''),
  brand: z.string().trim().max(60).nullish(),
  barcode: z.string().trim().max(32).nullish(),
  kcal: z.number().finite().min(0).max(900),
  protein_g: g100, carbs_g: g100, fat_g: g100,
  fiber_g: g100.nullish(),
  sodium_mg: mg, potassium_mg: mg, magnesium_mg: mg, calcium_mg: mg, iron_mg: mg,
  default_portion_g: z.number().finite().min(1).max(2000).nullish(),
  portion_label: z.string().trim().max(40).nullish(),
}).refine((f) => f.protein_g + f.carbs_g + f.fat_g <= 102, { message: 'macros > 100 g' });

const COLS = ['name_es', 'aliases', 'brand', 'barcode', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sodium_mg',
  'potassium_mg', 'magnesium_mg', 'calcium_mg', 'iron_mg', 'default_portion_g', 'portion_label'] as const;
const values = (f: z.infer<typeof personalFoodSchema>) => COLS.map((k) => f[k] ?? null);

async function foodById(db: D1Database, userId: string, id: string) {
  return scoped(db, userId).first<FoodHit>(
    `SELECT ${FOOD_COLS} FROM foods f WHERE f.id = ? AND (f.owner_user_id IS NULL OR f.owner_user_id = :uid)`, id);
}

foodRoutes.post('/', async (c) => {
  const body = personalFoodSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const id = newId();
  await scoped(c.env.DB, c.var.userId).run(
    `INSERT INTO foods (id, owner_user_id, source, verified, updated_at, ${COLS.join(', ')})
     VALUES (?, :uid, 'user', 0, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ${COLS.map(() => '?').join(', ')})`,
    id, ...values(body.data),
  );
  return c.json(await foodById(c.env.DB, c.var.userId, id), 201);
});

foodRoutes.put('/:id', async (c) => {
  const body = personalFoodSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const id = c.req.param('id');
  const r = await scoped(c.env.DB, c.var.userId).run(
    `UPDATE foods SET ${COLS.map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND owner_user_id = :uid`,
    ...values(body.data), id,
  );
  if (!r.meta.changes) return c.json({ error: 'no_encontrado' }, 404);
  return c.json(await foodById(c.env.DB, c.var.userId, id));
});
