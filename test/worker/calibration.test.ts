import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { calibrationFactor, median, recalcPortionCalibration, MIN_SAMPLES } from '../../src/worker/meals/calibration';
import { parseMeal } from '../../src/worker/meals/parse';
import type { AiProvider } from '../../src/worker/ai/provider';

const NOW = '2026-12-09T12:00:00Z';
const TORTILLA = 'usda_2707823';
let n = 0;

async function user(u: string) {
  await env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW).run();
  await grantConsent(u).run();
}
/** Una comida con un ítem: la IA estimó `ai` g y la persona dejó `final` g. */
async function meal(
  u: string,
  ai: number | null,
  final: number,
  o: { mode?: string; food?: string; delItem?: boolean; delMeal?: boolean; at?: string } = {},
) {
  const id = `m${++n}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at,deleted_at) VALUES (?,?,'2026-12-09',?,'comida',?,?,?)",
    ).bind(
      id,
      u,
      o.at ?? `2026-12-09T12:${String(n % 60).padStart(2, '0')}:00Z`,
      o.mode ?? 'text',
      NOW,
      o.delMeal ? NOW : null,
    ),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,ai_grams,kcal,protein_g,carbs_g,fat_g,updated_at,deleted_at) VALUES (?,?,?,?,?,?,100,5,10,5,?,?)',
    ).bind(`i${n}`, id, u, o.food ?? TORTILLA, final, ai, NOW, o.delItem ? NOW : null),
  ]);
}
const cal = (u: string) =>
  env.DB.prepare("SELECT food_id, factor, samples FROM portion_calibration WHERE user_id = ? AND source = 'all'")
    .bind(u)
    .all<any>()
    .then((r) => r.results);

beforeEach(resetDb);

it('mediana y factor: resiste atípicos, descarta razones absurdas y acota a 0.5–2', () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([1, 2, 3, 4])).toBe(2.5);
  expect(calibrationFactor([0.8, 0.8, 0.8, 0.8, 4])).toEqual({ factor: 0.8, samples: 5 });
  expect(calibrationFactor([0.01, 9])).toBeNull();
  expect(calibrationFactor([0.3, 0.3, 0.3])!.factor).toBe(0.5);
  expect(calibrationFactor([2.5, 2.5, 2.5])!.factor).toBe(2);
});

it('aprende el factor de comidas por texto, voz y foto', async () => {
  await user('u1');
  for (const mode of ['text', 'voice', 'photo', 'text', 'photo', 'voice']) await meal('u1', 100, 80, { mode });
  expect(await recalcPortionCalibration(env.DB)).toBe(3); // texto, foto y 'all'
  expect(await cal('u1')).toEqual([{ food_id: TORTILLA, factor: 0.8, samples: 6 }]);
});

it('ignora comidas manuales, borradas, sin ai_grams y de otra persona', async () => {
  await user('u1');
  await user('u2');
  await meal('u1', 100, 50, { mode: 'manual' });
  await meal('u1', 100, 50, { mode: 'favorite' });
  await meal('u1', 100, 50, { delItem: true });
  await meal('u1', 100, 50, { delMeal: true });
  await meal('u1', null, 50);
  await meal('u2', 100, 150);
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual([]);
  expect(await cal('u2')).toEqual([{ food_id: TORTILLA, factor: 1.5, samples: 1 }]);
});

it('solo usa las últimas 30 comidas y se puede limitar a un usuario', async () => {
  await user('u1');
  await user('u2');
  for (let i = 0; i < 30; i++) await meal('u1', 100, 100, { at: `2026-12-09T10:${String(i).padStart(2, '0')}:00Z` });
  for (let i = 0; i < 10; i++) await meal('u1', 100, 50, { at: `2026-12-09T14:${String(i).padStart(2, '0')}:00Z` });
  await meal('u2', 100, 70);
  await recalcPortionCalibration(env.DB, 'u1');
  expect(await cal('u1')).toEqual([{ food_id: TORTILLA, factor: 1, samples: 30 }]);
  expect(await cal('u2')).toEqual([]);
});

it('recalcular quita factores de alimentos que ya no tienen muestras', async () => {
  await user('u1');
  await env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)')
    .bind('u1', 'usda_171287', 0.7, 9)
    .run();
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual([]);
});

const fake = (grams: number): AiProvider => ({
  name: 'fake',
  model: 'fake',
  async complete() {
    return {
      text: JSON.stringify({
        items: [{ name_es: 'Tortilla de maíz', match_id: TORTILLA, grams, confidence: 0.9, visible: true }],
        hidden_additions: [],
        question: null,
      }),
    };
  },
});
const run = (grams: number) =>
  parseMeal({ env, userId: 'u1', provider: fake(grams) }, { text: 'tortillas', slot: 'comida' }) as Promise<any>;

it('parse aplica el factor con ≥5 muestras, conservando la estimación original en ai_grams', async () => {
  await user('u1');
  await env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)')
    .bind('u1', TORTILLA, 0.8, MIN_SAMPLES)
    .run();
  const r = await run(100);
  expect(r.items[0]).toMatchObject({ grams: 80, ai_grams: 100, calibrated: true });
  expect(r.items[0].nutrients.kcal).toBeCloseTo(218 * 0.8, 0);
});

it('parse no aplica el factor con menos de 5 muestras', async () => {
  await user('u1');
  await env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)')
    .bind('u1', TORTILLA, 0.8, MIN_SAMPLES - 1)
    .run();
  const r = await run(100);
  expect(r.items[0]).toMatchObject({ grams: 100, ai_grams: 100 });
  expect(r.items[0].calibrated).toBeUndefined();
});

it('el factor de una persona no afecta a otra', async () => {
  await user('u1');
  await user('u2');
  await env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)')
    .bind('u2', TORTILLA, 0.5, 9)
    .run();
  expect((await run(100)).items[0].grams).toBe(100);
});

it('GET /api/meals/calibration lista factores del usuario y DELETE /api/meals/calibration/:foodId resetea uno', async () => {
  await user('u1');
  await user('u2');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_u1','u1','2999-01-01T00:00:00Z')"),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_u2','u2','2999-01-01T00:00:00Z')"),
    env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)').bind(
      'u1',
      TORTILLA,
      0.85,
      7,
    ),
    env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)').bind(
      'u1',
      'usda_171287',
      1.2,
      3,
    ),
    env.DB.prepare('INSERT INTO portion_calibration (user_id,food_id,factor,samples) VALUES (?,?,?,?)').bind(
      'u2',
      TORTILLA,
      0.6,
      10,
    ),
  ]);

  // Sin sesión -> 401
  expect((await SELF.fetch('https://x/api/meals/calibration')).status).toBe(401);

  const listRes = await SELF.fetch('https://x/api/meals/calibration', { headers: { cookie: 'sid=s_u1' } });
  expect(listRes.status).toBe(200);
  const body: any = await listRes.json();
  expect(body.min_samples).toBe(MIN_SAMPLES);
  expect(body.items).toHaveLength(2);
  expect(body.items[0]).toMatchObject({ food_id: TORTILLA, factor: 0.85, samples: 7, active: true });
  expect(typeof body.items[0].name_es).toBe('string');
  expect(body.items[1]).toMatchObject({ food_id: 'usda_171287', factor: 1.2, samples: 3, active: false });

  // DELETE resetea solo para u1
  const delRes = await SELF.fetch(`https://x/api/meals/calibration/${TORTILLA}`, {
    method: 'DELETE',
    headers: { cookie: 'sid=s_u1' },
  });
  expect(delRes.status).toBe(200);
  expect(await delRes.json()).toEqual({ ok: true, food_id: TORTILLA });

  expect(await cal('u1')).toEqual([{ food_id: 'usda_171287', factor: 1.2, samples: 3 }]);

  // Las comidas de antes ya no cuentan: la noche siguiente no revive el factor.
  for (let i = 0; i < MIN_SAMPLES; i++) await meal('u1', 100, 150);
  await env.DB.prepare("UPDATE calibration_resets SET reset_at = '2026-12-10T00:00:00.000Z'").run();
  await recalcPortionCalibration(env.DB, 'u1');
  expect((await cal('u1')).some((r) => r.food_id === TORTILLA)).toBe(false);
  for (let i = 0; i < MIN_SAMPLES; i++) await meal('u1', 100, 150, { at: `2026-12-11T12:0${i}:00Z` });
  await recalcPortionCalibration(env.DB, 'u1');
  expect(await cal('u1')).toEqual([{ food_id: TORTILLA, factor: 1.5, samples: MIN_SAMPLES }]);
  await env.DB.prepare('DELETE FROM portion_calibration WHERE user_id = ?').bind('u1').run();

  // Borrar de nuevo -> 404
  const delAgain = await SELF.fetch(`https://x/api/meals/calibration/${TORTILLA}`, {
    method: 'DELETE',
    headers: { cookie: 'sid=s_u1' },
  });
  expect(delAgain.status).toBe(404);

  // u2 sigue intacto
  expect(await cal('u2')).toEqual([{ food_id: TORTILLA, factor: 0.6, samples: 10 }]);
});

/** Como `meal`, con el origen de los gramos. */
async function mealSrc(u: string, ai: number, final: number, src: string, calFactor: number | null = null) {
  await meal(u, ai, final);
  await env.DB.prepare('UPDATE meal_items SET grams_source=?, cal_factor=? WHERE id=?')
    .bind(src, calFactor, `i${n}`)
    .run();
}

it('las cuentas sin editar no cuentan como muestras; una cuenta corregida sí', async () => {
  await user('u1');
  for (let i = 0; i < 5; i++) await mealSrc('u1', 100, 150, 'foto');
  for (let i = 0; i < 6; i++) await mealSrc('u1', 100, 100, 'cuenta');
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual([{ food_id: TORTILLA, factor: 1.5, samples: 5 }]);
  await mealSrc('u1', 100, 150, 'cuenta'); // contada y luego corregida
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual([{ food_id: TORTILLA, factor: 1.5, samples: 6 }]);
});

it('las muestras de un ajuste de toda la comida no cambian el factor', async () => {
  await user('u1');
  for (let i = 0; i < 6; i++) await mealSrc('u1', 100, 80, 'ajuste');
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual([]);
});

/** Como `meal`, con lo que propuso la IA al principio. */
async function mealAi(aiName: string | null, aiFood: string | null, at?: string) {
  await meal('u1', 100, 80, at ? { at } : {});
  await env.DB.prepare('UPDATE meal_items SET ai_name=?, ai_food_id=? WHERE id=?').bind(aiName, aiFood, `i${n}`).run();
}

it.each([
  ['fila anterior, sin dato', null, null, true],
  ['la IA acertó el alimento', 'Tortilla', TORTILLA, true],
  ['la persona lo cambió', 'Pollo guisado', 'usda_172389', false],
  ['la IA no encontró alimento', 'Cosa rara', null, false],
])('un alimento cambiado no enseña porciones: %s', async (_caso, aiName, aiFood, cuenta) => {
  await user('u1');
  for (let i = 0; i < MIN_SAMPLES; i++) await mealAi(aiName, aiFood);
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual(cuenta ? [{ food_id: TORTILLA, factor: 0.8, samples: MIN_SAMPLES }] : []);
});

it('los alimentos cambiados no ocupan lugar en la ventana de muestras', async () => {
  await user('u1');
  for (let i = 0; i < MIN_SAMPLES; i++) await mealAi('Tortilla', TORTILLA, `2026-12-08T10:0${i}:00Z`);
  for (let i = 0; i < 60; i++)
    await mealAi('Pollo guisado', 'usda_172389', `2026-12-09T10:${String(i).padStart(2, '0')}:00Z`);
  await recalcPortionCalibration(env.DB);
  expect(await cal('u1')).toEqual([{ food_id: TORTILLA, factor: 0.8, samples: MIN_SAMPLES }]);
});
