import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AppEnv, Env } from '../env';
import { FOOD_COLS, type FoodHit } from './queries';
import { personalFoodSchema } from './schema';
import { foodValues, FOOD_COLS_LIST } from './barcode';

export type ReviewItem = FoodHit & { source: string; created_by_email: string; label_photo_url: string | null };

/** Revisor = correo de la sesión incluido en REVIEWER_EMAILS (lista separada por comas, sin distinguir mayúsculas). */
export async function isReviewer(env: Env, userId: string): Promise<boolean> {
  const list = (env.REVIEWER_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!list.length) return false;
  const u = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first<{ email: string }>();
  return !!u && list.includes(u.email.trim().toLowerCase());
}

export const onlyReviewers: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await isReviewer(c.env, c.var.userId))) return c.json({ error: 'solo_revisores' }, 403);
  await next();
};

const actionSchema = z.object({ action: z.enum(['aprobar', 'ocultar']), values: z.unknown().optional() });

export const reviewRoutes = new Hono<AppEnv>();
reviewRoutes.use('*', onlyReviewers);

// Estas consultas cruzan usuarios a propósito: no usan `scoped`.
reviewRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${FOOD_COLS}, f.source, f.label_photo_key, u.email AS created_by_email
     FROM foods f JOIN users u ON u.id = f.created_by
     WHERE f.owner_user_id IS NULL AND f.review_status = 'pendiente'
     ORDER BY f.updated_at ASC, f.id`,
  ).all<FoodHit & { source: string; label_photo_key: string | null; created_by_email: string }>();
  const items: ReviewItem[] = results.map(({ label_photo_key, ...rest }) => ({
    ...rest,
    label_photo_url: label_photo_key ? `/api/foods/review/photo/${encodeURIComponent(label_photo_key)}` : null,
  }));
  return c.json(items);
});

reviewRoutes.get('/photo/:key{.+}', async (c) => {
  const key = c.req.param('key');
  if (!key.startsWith('labels/')) return c.json({ error: 'no_encontrado' }, 404);
  const obj = await c.env.PHOTOS.get(key);
  if (!obj) return c.json({ error: 'no_encontrado' }, 404);
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'private, no-store',
    },
  });
});

reviewRoutes.post('/:id', async (c) => {
  const body = actionSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const id = c.req.param('id');
  const cur = await c.env.DB.prepare(
    `SELECT barcode FROM foods WHERE id = ? AND owner_user_id IS NULL AND review_status = 'pendiente'`,
  )
    .bind(id)
    .first<{ barcode: string | null }>();
  if (!cur) return c.json({ error: 'no_encontrado' }, 404);

  const { action, values } = body.data;
  const stamp = `reviewed_by = ?, reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
  let sql: string;
  let binds: unknown[];
  if (action === 'ocultar') {
    sql = `UPDATE foods SET review_status = 'oculto', ${stamp} WHERE id = ?`;
    binds = [c.var.userId, id];
  } else if (values !== undefined) {
    const parsed = personalFoodSchema.safeParse(values);
    if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
    // El código es la clave única del compartido: se conserva el almacenado.
    sql = `UPDATE foods SET ${FOOD_COLS_LIST.map((k) => `${k} = ?`).join(', ')}, review_status = 'aprobado', ${stamp} WHERE id = ?`;
    binds = [...foodValues({ ...parsed.data, barcode: cur.barcode }), c.var.userId, id];
  } else {
    sql = `UPDATE foods SET review_status = 'aprobado', ${stamp} WHERE id = ?`;
    binds = [c.var.userId, id];
  }
  const r = await c.env.DB.prepare(`${sql} AND review_status = 'pendiente' AND owner_user_id IS NULL`)
    .bind(...binds)
    .run();
  if (!r.meta.changes) return c.json({ error: 'no_encontrado' }, 404);
  const food = await c.env.DB.prepare(`SELECT ${FOOD_COLS} FROM foods f WHERE f.id = ?`).bind(id).first<FoodHit>();
  return c.json(food);
});
