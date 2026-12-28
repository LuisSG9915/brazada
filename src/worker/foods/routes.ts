import { aiBlockedStatus } from '../ai/run';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv, Env } from '../env';
import { scoped } from '../db/scoped';
import { addDays, localDate } from '../../shared/dates';
import { visibleFood } from './visibility';
import { personalFoodSchema } from './schema';
import { FOOD_COLS, foodById, type FoodHit } from './queries';
import { foodValues, insertFood, resolveBarcode, FOOD_COLS_LIST } from './barcode';
import { isValidBarcode } from '../../shared/barcode';
import { foodTokens } from '../../shared/food-query';
import { estimatePortion, imageSchema, portionInput, readLabel } from './ai';
import { hasHealthConsent } from '../consent';
import { aiBudgetExceeded } from '../ai/budget';
import { searchFoodsSemantic, upsertFoodEmbedding } from './semantic';
import { withIdempotency } from '../idempotency';

export type { FoodHit };

/**
 * Convierte texto libre en una consulta FTS5 segura: ignora cantidades y medidas, cada palabra útil
 * como prefijo (OR con su singular), todas requeridas.
 */
export function ftsQuery(q: string): string | null {
  const groups = foodTokens(q);
  if (!groups.length) return null;
  return groups.map((g) => `(${g.map((t) => `"${t}"*`).join(' OR ')})`).join(' AND ');
}

/** Busca en el catálogo visible para el usuario: propios primero, luego por relevancia. */
export async function searchFoods(db: D1Database, userId: string, q: string, limit = 20): Promise<FoodHit[]> {
  const match = ftsQuery(q);
  if (!match) return [];
  return scoped(db, userId).all<FoodHit>(
    `SELECT ${FOOD_COLS} FROM foods_fts JOIN foods f ON f.rowid = foods_fts.rowid
     WHERE foods_fts MATCH ? AND ${visibleFood('f')}
     ORDER BY (f.owner_user_id IS NULL), bm25(foods_fts) LIMIT ?`,
    match,
    limit,
  );
}

/** Un nombre de alimento cabe de sobra; un texto más largo no es una búsqueda. */
const MAX_SEMANTIC_QUERY = 80;

/** Busca con FTS5 y cae a búsqueda semántica (Vectorize) cuando FTS5 devuelve 0 o pocos resultados. */
export async function searchFoodsWithFallback(
  env: Pick<Env, 'DB' | 'AI' | 'FOODS_INDEX'>,
  userId: string,
  q: string,
  limit = 20,
): Promise<FoodHit[]> {
  const fts = await searchFoods(env.DB, userId, q, limit);
  const weakThreshold = Math.min(3, limit);
  if (fts.length >= weakThreshold || !env.FOODS_INDEX) return fts;
  // La búsqueda amplia usa IA: mismas reglas que las demás (permiso de la persona y tope de gasto de la app).
  if (q.length > MAX_SEMANTIC_QUERY) return fts;
  if (!(await hasHealthConsent(env.DB, userId)) || (await aiBudgetExceeded(env as Env))) return fts;
  const semantic = await searchFoodsSemantic(env, q, limit, userId);
  if (!semantic.length) return fts;
  const seen = new Set(fts.map((f) => f.id));
  const merged = [...fts];
  for (const hit of semantic) {
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    merged.push(hit);
    if (merged.length >= limit) break;
  }
  return merged;
}

export async function frequentFoods(db: D1Database, userId: string, sinceDate: string, limit = 30): Promise<FoodHit[]> {
  return scoped(db, userId).all<FoodHit>(
    `SELECT ${FOOD_COLS}, count(*) AS uses FROM meal_items mi
     JOIN meals m ON m.id = mi.meal_id AND m.user_id = :uid
     JOIN foods f ON f.id = mi.food_id
     WHERE mi.user_id = :uid AND mi.deleted_at IS NULL AND m.deleted_at IS NULL AND m.local_date >= ?
     GROUP BY f.id ORDER BY uses DESC, f.name_es LIMIT ?`,
    sinceDate,
    limit,
  );
}

const clampLimit = (v: string | undefined, def: number, max: number) =>
  Math.min(max, Math.max(1, Number.parseInt(v ?? '', 10) || def));

export const foodRoutes = new Hono<AppEnv>();

foodRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  if (!ftsQuery(q)) return c.json({ error: 'q_requerido' }, 400);
  const limit = clampLimit(c.req.query('limit'), 20, 50);
  // Búsqueda mientras se escribe: solo texto. La semántica llama a la IA y se reserva para la búsqueda completa.
  if (c.req.query('parcial') === '1') return c.json(await searchFoods(c.env.DB, c.var.userId, q, limit));
  return c.json(await searchFoodsWithFallback(c.env, c.var.userId, q, limit));
});

foodRoutes.get('/frequent', async (c) => {
  const user = await c.env.DB.prepare('SELECT tz FROM users WHERE id = ?').bind(c.var.userId).first<{ tz: string }>();
  const since = addDays(localDate(new Date().toISOString(), user?.tz ?? 'America/Mexico_City'), -30);
  return c.json(await frequentFoods(c.env.DB, c.var.userId, since, clampLimit(c.req.query('limit'), 30, 100)));
});

export { personalFoodSchema };

foodRoutes.get('/barcode/:code', async (c) => {
  const code = c.req.param('code');
  if (!isValidBarcode(code)) return c.json({ error: 'codigo_invalido' }, 400);
  return c.json(await resolveBarcode({ env: c.env, userId: c.var.userId }, code));
});

foodRoutes.post('/label', async (c) => {
  const body = z.object({ image: imageSchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  return withIdempotency(c, 'foods/label', async () => {
    const r = await readLabel({ env: c.env, userId: c.var.userId, kind: 'food_label' }, body.data.image);
    if (!r.ok) return { status: aiBlockedStatus(r) ?? 422, body: { error: r.error } };
    return { status: 200, body: r.read };
  });
});

foodRoutes.post('/portion-estimate', async (c) => {
  const body = portionInput.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  return withIdempotency(c, 'foods/portion-estimate', async () => {
    const r = await estimatePortion({ env: c.env, userId: c.var.userId, kind: 'portion_estimate' }, body.data);
    if (!r.ok) return { status: aiBlockedStatus(r) ?? 422, body: { error: r.error } };
    return { status: 200, body: { grams: r.grams } };
  });
});

/** Tope de alimentos propios por persona: evita que una cuenta llene el catálogo. */
export const MAX_PERSONAL_FOODS = 500;

foodRoutes.post('/', async (c) => {
  const body = personalFoodSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const userId = c.var.userId;
  const mine = await scoped(c.env.DB, userId).first<{ n: number }>(
    'SELECT count(*) AS n FROM foods WHERE owner_user_id = :uid OR created_by = :uid',
  );
  if ((mine?.n ?? 0) >= MAX_PERSONAL_FOODS) return c.json({ error: 'limite_alimentos' }, 409);
  const { data } = body;
  const key = data.label_photo_key;
  let r = data.barcode ? await insertFood(c.env, userId, data, { shared: true, source: data.source }) : null;
  if (!r || r.existed) {
    // Sin código o con código ya compartido: queda privado y la foto de etiqueta no se conserva.
    if (key?.startsWith(`labels/${userId}/`)) await c.env.PHOTOS.delete(key);
    r = await insertFood(c.env, userId, { ...data, label_photo_key: null }, { shared: false, source: data.source });
  }
  const created = await foodById(c.env.DB, userId, r.id);
  if (created) {
    await upsertFoodEmbedding(c.env, {
      id: created.id,
      name_es: created.name_es,
      aliases: data.aliases,
      brand: created.brand,
      portion_label: created.portion_label,
      owner_user_id: created.owner === 'mio' ? userId : null,
    });
  }
  return c.json(created, 201);
});

foodRoutes.put('/:id', async (c) => {
  const body = personalFoodSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const id = c.req.param('id');
  const { data } = body;
  const cur = await scoped(c.env.DB, c.var.userId).first<{ owner_user_id: string | null; barcode: string | null }>(
    `SELECT owner_user_id, barcode FROM foods
     WHERE id = ? AND (owner_user_id = :uid
       OR (owner_user_id IS NULL AND created_by = :uid AND review_status = 'pendiente'))`,
    id,
  );
  if (!cur) return c.json({ error: 'no_encontrado' }, 404);
  // En un compartido el código es la clave única: no se edita.
  if (cur.owner_user_id === null && (data.barcode ?? null) !== cur.barcode) {
    return c.json({ error: 'codigo_no_editable' }, 400);
  }
  const r = await scoped(c.env.DB, c.var.userId).run(
    `UPDATE foods SET ${FOOD_COLS_LIST.map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND (owner_user_id = :uid
       OR (owner_user_id IS NULL AND created_by = :uid AND review_status = 'pendiente'))`,
    ...foodValues(data),
    id,
  );
  if (!r.meta.changes) return c.json({ error: 'no_encontrado' }, 404);
  const updated = await foodById(c.env.DB, c.var.userId, id);
  if (updated) {
    await upsertFoodEmbedding(c.env, {
      id: updated.id,
      name_es: updated.name_es,
      aliases: data.aliases,
      brand: updated.brand,
      portion_label: updated.portion_label,
      owner_user_id: updated.owner === 'mio' ? c.var.userId : null,
    });
  }
  return c.json(updated);
});
