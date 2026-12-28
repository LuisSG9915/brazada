import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { parseMeal, parseMealInput } from './parse';
import { withIdempotency } from '../idempotency';
import { FOOD_COLS, type FoodHit } from '../foods/queries';
import { visibleFood } from '../foods/visibility';
import { aiBlockedStatus } from '../ai/run';
import { transcribeInput, transcribeMeal } from './transcribe';
import { deletePortionCalibration, listPortionCalibration, MIN_SAMPLES } from './calibration';
import { z } from 'zod';
import { scoped } from '../db/scoped';
import { SQL_NOW } from '../sync/apply';
import { newId } from '../../shared/ids';
import { addDays, isLocalDate, localDate } from '../../shared/dates';
import { NUTRIENT_KEYS } from '../../shared/nutrition';
import { effectiveSource, type GramSource, type RangeItem } from '../../shared/kcal-range';
import { buildAccuracyReport, type AccuracyRow } from '../../shared/accuracy';

export const mealRoutes = new Hono<AppEnv>();

mealRoutes.post('/parse', async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = parseMealInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  return withIdempotency(c, 'meals/parse', async (key) => {
    const r = await parseMeal({ env: c.env, userId: c.var.userId, idempotencyKey: key }, input.data);
    return { status: aiBlockedStatus(r) ?? 200, body: r };
  });
});

mealRoutes.post('/transcribe', async (c) => {
  const input = transcribeInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await transcribeMeal({ env: c.env, userId: c.var.userId }, input.data);
  return c.json(r, aiBlockedStatus(r) ?? 200);
});

const SLOTS = ['desayuno', 'colacion_am', 'comida', 'colacion_pm', 'cena', 'post_entreno'] as const;
const DEFAULT_TZ = 'America/Mexico_City';

const repeatInput = z.object({
  from_date: z.string().refine(isLocalDate),
  slot: z.enum(SLOTS),
  to_date: z.string().refine(isLocalDate),
  eaten_at: z.iso.datetime({ offset: true }),
});

mealRoutes.post('/repeat', async (c) => {
  const input = repeatInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const { from_date, slot, to_date, eaten_at } = input.data;
  const db = scoped(c.env.DB, c.var.userId);
  const u = await db.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
  if (localDate(eaten_at, u?.tz ?? DEFAULT_TZ) !== to_date) return c.json({ error: 'fecha_inconsistente' }, 400);

  const src = await db.all<Record<string, unknown>>(
    `SELECT mi.food_id, mi.recipe_id, mi.grams, mi.ai_grams, mi.ai_confidence, mi.cal_factor, mi.grams_source,
            m.input_mode, ${NUTRIENT_KEYS.map((k) => `mi.${k} AS ${k}`).join(', ')}
     FROM meal_items mi JOIN meals m ON m.id = mi.meal_id
     WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date = ? AND m.slot = ?
       AND mi.user_id = :uid AND mi.deleted_at IS NULL
     ORDER BY m.eaten_at, mi.id`,
    from_date,
    slot,
  );
  const exists =
    src.length > 0 ||
    (await db.first(
      'SELECT id FROM meals WHERE user_id = :uid AND deleted_at IS NULL AND local_date = ? AND slot = ? LIMIT 1',
      from_date,
      slot,
    ));
  if (!exists) return c.json({ error: 'sin_origen' }, 404);

  const mealId = newId();
  const now = new Date().toISOString();
  const cols = [
    'id',
    'meal_id',
    'user_id',
    'food_id',
    'recipe_id',
    'grams',
    'grams_source',
    'ai_confidence',
    'cal_factor',
    ...NUTRIENT_KEYS,
    'updated_at',
    'synced_at',
  ];
  const stmts = [
    db.stmt(
      `INSERT INTO meals (id, user_id, local_date, eaten_at, slot, input_mode, updated_at, synced_at)
       VALUES (?, :uid, ?, ?, ?, 'repeat', ?, ${SQL_NOW})`,
      mealId,
      to_date,
      eaten_at,
      slot,
      now,
    ),
    ...src.map((r) =>
      db.stmt(
        `INSERT INTO meal_items (${cols.join(', ')}) VALUES (?, ?, :uid, ${cols
          .slice(3)
          .map((k) => (k === 'synced_at' ? SQL_NOW : '?'))
          .join(', ')})`,
        newId(),
        mealId,
        r.food_id,
        r.recipe_id,
        r.grams,
        effectiveSource(r as RangeItem, r.input_mode as string),
        r.ai_confidence,
        r.cal_factor,
        ...NUTRIENT_KEYS.map((k) => r[k]),
        now,
      ),
    ),
  ];
  await c.env.DB.batch(stmts);
  return c.json({ meal_id: mealId }, 201);
});

mealRoutes.get('/templates', async (c) => {
  const slot = z.enum(SLOTS).safeParse(c.req.query('slot'));
  if (!slot.success) return c.json({ error: 'datos_invalidos' }, 400);
  const db = scoped(c.env.DB, c.var.userId);
  const u = await db.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
  const since = addDays(localDate(new Date().toISOString(), u?.tz ?? DEFAULT_TZ), -14);
  const rows = await db.all<{
    meal_id: string;
    eaten_at: string;
    input_mode: string;
    food_id: string | null;
    recipe_id: string | null;
    grams: number;
    name: string | null;
    ai_grams: number | null;
    ai_confidence: number | null;
    cal_factor: number | null;
    grams_source: GramSource | null;
  }>(
    `SELECT m.id AS meal_id, m.eaten_at, m.input_mode, mi.food_id, mi.recipe_id, mi.grams,
            mi.ai_grams, mi.ai_confidence, mi.cal_factor, mi.grams_source,
            COALESCE(f.name_es, r.name) AS name
     FROM meals m
     JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
     LEFT JOIN foods f ON f.id = mi.food_id
     LEFT JOIN recipes r ON r.id = mi.recipe_id
     WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.slot = ? AND m.local_date >= ?
     ORDER BY m.eaten_at DESC, m.id DESC, mi.id`,
    slot.data,
    since,
  );

  type Item = {
    food_id: string | null;
    recipe_id: string | null;
    grams: number;
    name: string | null;
    grams_source: GramSource;
    ai_confidence: number | null;
    cal_factor: number | null;
  };
  const meals = new Map<string, { eaten_at: string; items: Item[] }>();
  for (const r of rows) {
    const m = meals.get(r.meal_id) ?? { eaten_at: r.eaten_at, items: [] };
    m.items.push({
      food_id: r.food_id,
      recipe_id: r.recipe_id,
      grams: r.grams,
      name: r.name,
      grams_source: effectiveSource({ ...r, kcal: 0 }, r.input_mode),
      ai_confidence: r.ai_confidence,
      cal_factor: r.cal_factor,
    });
    meals.set(r.meal_id, m);
  }
  // `meals` ya viene de la más reciente a la más antigua
  const groups = new Map<string, { eaten_at: string; items: Item[]; times: number }>();
  for (const m of meals.values()) {
    const key = m.items
      .map((i) => `${i.food_id ?? `r:${i.recipe_id}`}:${Math.round(i.grams / 10) * 10}`)
      .sort()
      .join('|');
    const g = groups.get(key);
    if (g) g.times++;
    else groups.set(key, { eaten_at: m.eaten_at, items: m.items, times: 1 });
  }
  const out = [...groups.values()]
    .sort((a, b) => b.times - a.times || (a.eaten_at < b.eaten_at ? 1 : a.eaten_at > b.eaten_at ? -1 : 0))
    .slice(0, 5)
    .map((g) => {
      const names = g.items
        .slice(0, 3)
        .map((i) => i.name ?? '?')
        .join(', ');
      return {
        label: g.items.length > 3 ? `${names} +${g.items.length - 3}` : names,
        items: g.items.map((i) => ({
          food_id: i.food_id,
          recipe_id: i.recipe_id,
          grams: i.grams,
          grams_source: i.grams_source,
          ai_confidence: i.ai_confidence,
          cal_factor: i.cal_factor,
        })),
        times: g.times,
      };
    });
  // Con el alimento completo: en un teléfono nuevo o sin haberlo buscado, repetir no puede dejar filas sin datos.
  const ids = [...new Set(out.flatMap((t) => t.items.map((i) => i.food_id)).filter((id): id is string => !!id))];
  const foods = new Map<string, FoodHit>();
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const found = await db.all<FoodHit>(
      `SELECT ${FOOD_COLS} FROM foods f WHERE f.id IN (${part.map(() => '?').join(', ')}) AND ${visibleFood('f')}`,
      ...part,
    );
    for (const f of found) foods.set(f.id, f);
  }
  return c.json(
    out.map((t) => ({
      ...t,
      items: t.items.map((i) => ({ ...i, food: (i.food_id && foods.get(i.food_id)) || null })),
    })),
  );
});

mealRoutes.get('/photo/:uid/:file', async (c) => {
  const uid = c.req.param('uid');
  const file = c.req.param('file');
  if (uid !== c.var.userId || !/^[A-Za-z0-9_-]+\.(webp|jpg|png)$/.test(file)) {
    return c.json({ error: 'no_encontrado' }, 404);
  }
  const obj = await c.env.PHOTOS.get(`${uid}/${file}`);
  if (!obj) return c.json({ error: 'no_encontrado' }, 404);
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'image/webp',
      'cache-control': 'private, max-age=3600',
    },
  });
});

mealRoutes.get('/accuracy', async (c) => {
  const rows = await scoped(c.env.DB, c.var.userId).all<AccuracyRow>(
    `SELECT m.input_mode, mi.grams, mi.ai_grams, mi.ai_confidence, mi.cal_factor, mi.grams_source,
            mi.food_id, mi.ai_food_id, mi.ai_name
       FROM meal_items mi JOIN meals m ON m.id = mi.meal_id AND m.user_id = mi.user_id
      WHERE mi.user_id = :uid AND mi.deleted_at IS NULL AND m.deleted_at IS NULL
        AND m.input_mode IN ('text', 'voice', 'photo') AND mi.ai_grams > 0 AND mi.grams > 0
      ORDER BY m.eaten_at DESC, mi.id DESC`,
  );
  return c.json(buildAccuracyReport(rows));
});

mealRoutes.get('/calibration', async (c) => {
  const items = await listPortionCalibration(c.env.DB, c.var.userId);
  return c.json({ items, min_samples: MIN_SAMPLES });
});

mealRoutes.delete('/calibration/:foodId', async (c) => {
  const foodId = c.req.param('foodId');
  const deleted = await deletePortionCalibration(c.env.DB, c.var.userId, foodId);
  if (!deleted) return c.json({ error: 'no_encontrado' }, 404);
  return c.json({ ok: true, food_id: foodId });
});

mealRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const db = scoped(c.env.DB, c.var.userId);
  const meal = await db.first<{
    id: string;
    local_date: string;
    eaten_at: string;
    slot: string;
    input_mode: string;
    raw_input: string | null;
    photo_key: string | null;
    cooking_method: string | null;
    ai_run_id: string | null;
  }>(
    `SELECT id, local_date, eaten_at, slot, input_mode, raw_input, photo_key, cooking_method, ai_run_id
       FROM meals WHERE id = ? AND user_id = :uid AND deleted_at IS NULL`,
    id,
  );
  if (!meal) return c.json({ error: 'no_encontrado' }, 404);

  const itemCols = NUTRIENT_KEYS.map((k) => `mi.${k} AS ${k}`).join(', ');
  const rows = await db.all<Record<string, unknown>>(
    `SELECT mi.id, mi.food_id, mi.recipe_id, COALESCE(f.name_es, r.name) AS name_es,
            mi.grams, mi.ai_grams, mi.ai_confidence, mi.cal_factor, mi.grams_source, ${itemCols}
       FROM meal_items mi
       LEFT JOIN foods f ON f.id = mi.food_id
       LEFT JOIN recipes r ON r.id = mi.recipe_id
      WHERE mi.meal_id = ? AND mi.user_id = :uid AND mi.deleted_at IS NULL
      ORDER BY mi.id`,
    id,
  );

  const items = rows.map((r) => ({
    id: String(r.id),
    food_id: (r.food_id as string | null) ?? null,
    recipe_id: (r.recipe_id as string | null) ?? null,
    name_es: (r.name_es as string | null) ?? 'Alimento',
    grams: Number(r.grams),
    ai_grams: (r.ai_grams as number | null) ?? null,
    ai_confidence: (r.ai_confidence as number | null) ?? null,
    cal_factor: (r.cal_factor as number | null) ?? null,
    grams_source: (r.grams_source as GramSource | null) ?? null,
    nutrients: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Number(r[k] ?? 0)])),
  }));

  return c.json({ ...meal, items });
});
