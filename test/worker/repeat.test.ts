import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { addDays, localDate } from '../../src/shared/dates';
import { nutrientsFor, recipePer100 } from '../../src/shared/nutrition';

const NOW = '2026-12-09T12:00:00Z';
const TZ = 'America/Mexico_City';
const TORTILLA = 'usda_2707823';
const today = () => localDate(new Date().toISOString(), TZ);

async function mkUser(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  return { cookie: `sid=s_${userId}`, 'content-type': 'application/json' };
}
const post = (h: Record<string, string>, path: string, body: unknown) =>
  SELF.fetch(`https://x${path}`, { method: 'POST', headers: h, body: JSON.stringify(body) });
const get = (h: Record<string, string>, path: string) => SELF.fetch(`https://x${path}`, { headers: h });

async function addMeal(userId: string, id: string, date: string, slot: string, items: [string, number][]) {
  const st = [
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,?,'manual',?)",
    ).bind(id, userId, date, `${date}T14:00:00Z`, slot, NOW),
  ];
  items.forEach(([food, g], i) =>
    st.push(
      env.DB.prepare(
        `INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,fiber_g,updated_at)
     VALUES (?,?,?,?,?,?,1,2,3,4,?)`,
      ).bind(`${id}_i${i}`, id, userId, food, g, g * 2, NOW),
    ),
  );
  await env.DB.batch(st);
}

beforeEach(resetDb);

it('repeat crea un meal nuevo con ítems idénticos en gramos', async () => {
  const h = await mkUser('u1');
  await addMeal('u1', 'm1', '2026-12-01', 'desayuno', [
    [TORTILLA, 60],
    ['usda_2707824', 45],
  ]);
  const r = await post(h, '/api/meals/repeat', {
    from_date: '2026-12-01',
    slot: 'desayuno',
    to_date: '2026-12-09',
    eaten_at: '2026-12-09T15:00:00Z',
  });
  expect(r.status).toBe(201);
  const { meal_id } = await r.json<{ meal_id: string }>();
  expect(meal_id).not.toBe('m1');
  const m = await env.DB.prepare('SELECT * FROM meals WHERE id=?').bind(meal_id).first<any>();
  expect(m).toMatchObject({
    user_id: 'u1',
    local_date: '2026-12-09',
    slot: 'desayuno',
    input_mode: 'repeat',
    raw_input: null,
  });
  expect(m.synced_at).toBeTruthy();
  const items = (
    await env.DB.prepare('SELECT * FROM meal_items WHERE meal_id=? ORDER BY grams').bind(meal_id).all<any>()
  ).results;
  expect(items.map((i) => [i.food_id, i.grams, i.kcal, i.fiber_g])).toEqual([
    ['usda_2707824', 45, 90, 4],
    [TORTILLA, 60, 120, 4],
  ]);
  expect(items.every((i) => i.id !== 'm1_i0' && i.synced_at && i.ai_grams === null)).toBe(true);
});

it('repeat sin origen → 404; fecha inconsistente y datos inválidos → 400', async () => {
  const h = await mkUser('u1');
  const ok = { from_date: '2026-12-01', slot: 'desayuno', to_date: '2026-12-09', eaten_at: '2026-12-09T15:00:00Z' };
  expect((await post(h, '/api/meals/repeat', ok)).status).toBe(404);
  const bad = await post(h, '/api/meals/repeat', { ...ok, to_date: '2026-12-08' });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: 'fecha_inconsistente' });
  expect((await post(h, '/api/meals/repeat', { ...ok, slot: 'x' })).status).toBe(400);
});

it('u2 no puede repetir la comida de u1', async () => {
  await mkUser('u1');
  const h2 = await mkUser('u2');
  await addMeal('u1', 'm1', '2026-12-01', 'desayuno', [[TORTILLA, 60]]);
  const r = await post(h2, '/api/meals/repeat', {
    from_date: '2026-12-01',
    slot: 'desayuno',
    to_date: '2026-12-09',
    eaten_at: '2026-12-09T15:00:00Z',
  });
  expect(r.status).toBe(404);
  expect((await env.DB.prepare('SELECT count(*) n FROM meals WHERE user_id=?').bind('u2').first<any>()).n).toBe(0);
});

it('templates agrupa 3 desayunos iguales como times:3', async () => {
  const h = await mkUser('u1');
  const t = today();
  await addMeal('u1', 'a', addDays(t, -1), 'desayuno', [[TORTILLA, 62]]);
  await addMeal('u1', 'b', addDays(t, -2), 'desayuno', [[TORTILLA, 58]]);
  await addMeal('u1', 'c', addDays(t, -3), 'desayuno', [[TORTILLA, 60]]);
  await addMeal('u1', 'd', addDays(t, -4), 'desayuno', [['usda_2707824', 45]]);
  await addMeal('u1', 'old', addDays(t, -30), 'desayuno', [['usda_2707824', 45]]);
  await addMeal('u1', 'e', addDays(t, -1), 'cena', [[TORTILLA, 60]]);
  const r = await get(h, '/api/meals/templates?slot=desayuno');
  expect(r.status).toBe(200);
  const list = await r.json<any[]>();
  expect(list).toHaveLength(2);
  expect(list[0]).toEqual({
    label: 'Tortilla de maíz',
    times: 3,
    items: [
      {
        food_id: TORTILLA,
        recipe_id: null,
        grams: 62,
        grams_source: 'persona',
        ai_confidence: null,
        cal_factor: null,
        // Con el alimento completo: repetir funciona en un teléfono que nunca lo buscó.
        food: expect.objectContaining({ id: TORTILLA, name_es: 'Tortilla de maíz', kcal: expect.any(Number) }),
      },
    ],
  });
  expect(list[1].times).toBe(1);
});

it('templates: slot requerido y aislado por usuario', async () => {
  const h2 = await mkUser('u2');
  await mkUser('u1');
  await addMeal('u1', 'a', addDays(today(), -1), 'desayuno', [[TORTILLA, 60]]);
  expect((await get(h2, '/api/meals/templates')).status).toBe(400);
  expect(await (await get(h2, '/api/meals/templates?slot=desayuno')).json()).toEqual([]);
});

it('meal_item de receta de 350 g sobre rendimiento de 1800 g calcula kcal vía sync', async () => {
  const h = await mkUser('u1');
  const T = '2026-12-09T10:00:00.000Z';
  const foods = (
    await env.DB.prepare('SELECT * FROM foods WHERE id IN (?,?)').bind(TORTILLA, 'usda_2707824').all<any>()
  ).results;
  const g = { [TORTILLA]: 900, usda_2707824: 600 } as Record<string, number>;
  const per100 = recipePer100(
    foods.map((f) => ({ per100: f, grams: g[f.id] })),
    1800,
  );
  const expected = nutrientsFor(per100, 350).kcal;
  const mut = (entity: string, id: string, data: any) => ({
    id,
    entity,
    op: 'upsert',
    updated_at: T,
    data: { id, updated_at: T, ...data },
  });
  const r = await post(h, '/api/sync', {
    cursor: null,
    mutations: [
      mut('recipe', 'r1', { name: 'Guiso', yield_g: 1800 }),
      mut('recipe_item', 'ri1', { recipe_id: 'r1', food_id: TORTILLA, grams: 900 }),
      mut('recipe_item', 'ri2', { recipe_id: 'r1', food_id: 'usda_2707824', grams: 600 }),
      mut('meal', 'm1', { eaten_at: '2026-12-09T18:00:00Z', slot: 'comida', input_mode: 'manual' }),
      mut('meal_item', 'mi1', {
        meal_id: 'm1',
        recipe_id: 'r1',
        grams: 350,
        kcal: 0,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
      }),
    ],
  });
  expect((await r.json<any>()).rejected).toEqual([]);
  const mi = await env.DB.prepare('SELECT kcal FROM meal_items WHERE id=?').bind('mi1').first<any>();
  expect(mi.kcal).toBeCloseTo(expected, 5);
  expect(expected).toBeGreaterThan(0);
});

async function addItem(id: string, mealId: string, o: Record<string, unknown>) {
  const c = { ai_grams: null, ai_confidence: null, cal_factor: null, grams_source: null, grams: 100, ...o };
  await env.DB.prepare(
    `INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,ai_grams,ai_confidence,cal_factor,grams_source,kcal,protein_g,carbs_g,fat_g,updated_at)
     VALUES (?,?,'u1',?,?,?,?,?,?,100,1,2,3,?)`,
  )
    .bind(id, mealId, TORTILLA, c.grams, c.ai_grams, c.ai_confidence, c.cal_factor, c.grams_source, NOW)
    .run();
}
const setMode = (id: string, mode: string) =>
  env.DB.prepare('UPDATE meals SET input_mode=? WHERE id=?').bind(mode, id).run();
const repeatBody = {
  from_date: '2026-12-01',
  slot: 'desayuno',
  to_date: '2026-12-09',
  eaten_at: '2026-12-09T15:00:00Z',
};

it('repeat conserva origen, confianza y factor, y deja ai_grams null', async () => {
  const h = await mkUser('u1');
  await addMeal('u1', 'm1', '2026-12-01', 'desayuno', []);
  await addItem('a', 'm1', { grams: 96, grams_source: 'foto', ai_confidence: 0.6, cal_factor: 1.2, ai_grams: 80 });
  // El error de la IA se cuenta una vez: la copia no lo repite.
  await env.DB.prepare("UPDATE meal_items SET ai_name='Pollo guisado', ai_food_id='usda_172389' WHERE id='a'").run();
  const { meal_id } = await (await post(h, '/api/meals/repeat', repeatBody)).json<{ meal_id: string }>();
  const c = await env.DB.prepare('SELECT * FROM meal_items WHERE meal_id=?').bind(meal_id).first<any>();
  expect(c).toMatchObject({
    grams_source: 'foto',
    ai_confidence: 0.6,
    cal_factor: 1.2,
    ai_grams: null,
    ai_name: null,
    ai_food_id: null,
  });
});

it('repeat de filas viejas deduce el origen con el input_mode de su comida, también al fusionar comidas', async () => {
  const h = await mkUser('u1');
  await addMeal('u1', 'm1', '2026-12-01', 'desayuno', []);
  await addMeal('u1', 'm2', '2026-12-01', 'desayuno', []);
  await setMode('m1', 'text');
  await setMode('m2', 'photo');
  await addItem('a', 'm1', { ai_grams: 100 });
  await addItem('b', 'm2', { ai_grams: 100 });
  await addItem('c', 'm2', { ai_grams: 100, grams: 150 }); // editada a mano
  await addItem('d', 'm1', {}); // sin ai_grams
  const { meal_id } = await (await post(h, '/api/meals/repeat', repeatBody)).json<{ meal_id: string }>();
  const rows = (
    await env.DB.prepare('SELECT grams, grams_source FROM meal_items WHERE meal_id=? ORDER BY grams, grams_source')
      .bind(meal_id)
      .all<any>()
  ).results;
  expect(rows.map((r) => r.grams_source).sort()).toEqual(['foto', 'persona', 'persona', 'texto']);
  expect(rows.find((r) => r.grams === 150)!.grams_source).toBe('persona');
});

it('templates devuelve origen, confianza y factor de la comida más reciente del grupo', async () => {
  const h = await mkUser('u1');
  const t = today();
  await addMeal('u1', 'old', addDays(t, -3), 'desayuno', []);
  await addMeal('u1', 'new', addDays(t, -1), 'desayuno', []);
  await addItem('o', 'old', { grams: 100, grams_source: 'texto', ai_grams: 100 });
  await addItem('n', 'new', { grams: 100, grams_source: 'foto', ai_grams: 100, ai_confidence: 0.7, cal_factor: null });
  const list = await (await get(h, '/api/meals/templates?slot=desayuno')).json<any[]>();
  expect(list).toHaveLength(1);
  expect(list[0].times).toBe(2);
  expect(list[0].items[0]).toMatchObject({
    food_id: TORTILLA,
    recipe_id: null,
    grams: 100,
    grams_source: 'foto',
    ai_confidence: 0.7,
    cal_factor: null,
  });
});

it('templates deduce el origen de filas viejas con el input_mode de su comida', async () => {
  const h = await mkUser('u1');
  await addMeal('u1', 'm', addDays(today(), -1), 'desayuno', []);
  await setMode('m', 'photo');
  await addItem('a', 'm', { ai_grams: 100 });
  const list = await (await get(h, '/api/meals/templates?slot=desayuno')).json<any[]>();
  expect(list[0].items[0].grams_source).toBe('foto');
});
