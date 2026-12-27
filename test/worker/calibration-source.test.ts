import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import {
  groupSamples,
  isUneditedCalibrated,
  pickCalibration,
  recalcPortionCalibration,
  MIN_SAMPLES,
} from '../../src/worker/meals/calibration';
import { parseMeal } from '../../src/worker/meals/parse';
import { applyMutations } from '../../src/worker/sync/apply';
import type { AiProvider } from '../../src/worker/ai/provider';

const NOW = '2026-12-09T12:00:00Z';
const TORTILLA = 'usda_2707823';
const IMG = `data:image/webp;base64,${btoa('RIFF\x04\x00\x00\x00WEBPVP8 ')}`;
let n = 0;

beforeEach(resetDb);

async function user(u: string) {
  await env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW).run();
  await grantConsent(u).run();
}
async function meal(u: string, ai: number, final: number, mode: string, calFactor: number | null = null) {
  const id = `cm${++n}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,'2026-12-09',?,'comida',?,?)",
    ).bind(id, u, `2026-12-09T12:${String(n % 60).padStart(2, '0')}:00Z`, mode, NOW),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,ai_grams,cal_factor,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,?,?,?,100,5,10,5,?)',
    ).bind(`ci${n}`, id, u, TORTILLA, final, ai, calFactor, NOW),
  ]);
}
const rows = (u: string) =>
  env.DB.prepare('SELECT source, factor, samples FROM portion_calibration WHERE user_id = ? ORDER BY source')
    .bind(u)
    .all<any>()
    .then((r) => r.results);

it('aceptar sin editar gramos ya calibrados no cuenta como muestra', () => {
  expect(isUneditedCalibrated(80, 100, 0.8)).toBe(true);
  expect(isUneditedCalibrated(81, 100, 0.8)).toBe(true); // tolerancia de redondeo
  expect(isUneditedCalibrated(90, 100, 0.8)).toBe(false);
  expect(isUneditedCalibrated(100, 100, null)).toBe(false); // sin calibrar: aceptar es información real
  const g = groupSamples([
    { user_id: 'u', food_id: 'f', input_mode: 'photo', grams: 80, ai_grams: 100, cal_factor: 0.8 },
    { user_id: 'u', food_id: 'f', input_mode: 'voice', grams: 70, ai_grams: 100, cal_factor: null },
  ]);
  expect([...g.values()].map((x) => [x.source, x.ratios])).toEqual([
    ['text', [0.7]],
    ['all', [0.7]],
  ]);
});

it('pickCalibration usa el origen propio con muestras suficientes; si no, el combinado', () => {
  const all = { source: 'all', factor: 0.9, samples: 8 };
  expect(pickCalibration([{ source: 'photo', factor: 0.7, samples: MIN_SAMPLES }, all], 'photo')).toMatchObject({
    factor: 0.7,
  });
  expect(pickCalibration([{ source: 'photo', factor: 0.7, samples: MIN_SAMPLES - 1 }, all], 'photo')).toMatchObject({
    factor: 0.9,
  });
  expect(pickCalibration([{ source: 'all', factor: 0.9, samples: 2 }], 'text')).toBeNull();
});

it('recalcula por origen: foto y texto/voz por separado más el combinado', async () => {
  await user('u1');
  for (let i = 0; i < 5; i++) await meal('u1', 100, 60, 'photo');
  for (let i = 0; i < 3; i++) await meal('u1', 100, 120, i % 2 ? 'voice' : 'text');
  await recalcPortionCalibration(env.DB, 'u1');
  expect(await rows('u1')).toEqual([
    { source: 'all', factor: 0.6, samples: 8 },
    { source: 'photo', factor: 0.6, samples: 5 },
    { source: 'text', factor: 1.2, samples: 3 },
  ]);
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

it('parse aplica el factor de su origen y cae al combinado si el origen tiene pocas muestras', async () => {
  await user('u1');
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO portion_calibration (user_id,food_id,source,factor,samples) VALUES ('u1',?,'photo',0.7,6)",
    ).bind(TORTILLA),
    env.DB.prepare(
      "INSERT INTO portion_calibration (user_id,food_id,source,factor,samples) VALUES ('u1',?,'text',1.5,2)",
    ).bind(TORTILLA),
    env.DB.prepare(
      "INSERT INTO portion_calibration (user_id,food_id,source,factor,samples) VALUES ('u1',?,'all',0.9,8)",
    ).bind(TORTILLA),
  ]);
  const photo = (await parseMeal({ env, userId: 'u1', provider: fake(100) }, { image: IMG, slot: 'comida' })) as any;
  expect(photo.items[0]).toMatchObject({ grams: 70, ai_grams: 100, calibrated: true, cal_factor: 0.7 });
  const text = (await parseMeal(
    { env, userId: 'u1', provider: fake(100) },
    { text: 'tortillas', slot: 'comida' },
  )) as any;
  expect(text.items[0]).toMatchObject({ grams: 90, cal_factor: 0.9 });
});

it('cal_factor se guarda por sync y una edición sin el campo no lo borra', async () => {
  await user('u1');
  const T1 = '2026-12-09T13:00:00.000Z';
  const T2 = '2026-12-09T14:00:00.000Z';
  const m = {
    id: 'mx',
    entity: 'meal',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'mx', eaten_at: NOW, slot: 'comida', input_mode: 'photo', updated_at: T1 },
  } as any;
  const it1 = (updated_at: string, extra: Record<string, unknown>) =>
    ({
      id: 'ix',
      entity: 'meal_item',
      op: 'upsert',
      updated_at,
      data: {
        id: 'ix',
        meal_id: 'mx',
        food_id: TORTILLA,
        grams: 80,
        ai_grams: 100,
        kcal: 0,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
        updated_at,
        ...extra,
      },
    }) as any;
  expect((await applyMutations(env.DB, 'u1', [m, it1(T1, { cal_factor: 0.8 })])).applied).toEqual(['mx', 'ix']);
  await applyMutations(env.DB, 'u1', [it1(T2, { grams: 95, cal_factor: null })]);
  const r = await env.DB.prepare('SELECT grams, cal_factor FROM meal_items WHERE id = ?').bind('ix').first<any>();
  expect(r).toEqual({ grams: 95, cal_factor: 0.8 });
});
