import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { scoped, SYNC_TABLES } from '../../src/worker/db/scoped';
import { resetDb } from './helpers';

const ALL_TABLES = [
  'users',
  'sessions',
  'auth_codes',
  'profiles',
  'body_metrics',
  'foods',
  'recipes',
  'recipe_items',
  'meals',
  'meal_items',
  'water_logs',
  'workouts',
  'swim_sets',
  'gym_sets',
  'habits',
  'habit_logs',
  'routines',
  'progress_photos',
  'exercises',
  'wellness',
  'plans',
  'cycle_logs',
  'practice_logs',
  'medications',
  'medication_logs',
  'day_status',
  'goals',
  'week_goals',
  'daily_targets',
  'tdee_estimates',
  'ai_runs',
  'suggestions',
  'integrations',
  'portion_calibration',
  'benchmarks',
  'push_subscriptions',
];

beforeEach(async () => {
  await resetDb();
  const now = '2026-12-09T12:00:00Z';
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m_u1','u1','2026-12-09',?,'comida','manual',?)",
    ).bind(now, now),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m_u2','u2','2026-12-09',?,'comida','manual',?)",
    ).bind(now, now),
  ]);
});

it('todas las tablas del spec existen', async () => {
  const names = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(
    (r: any) => r.name,
  );
  for (const t of ALL_TABLES) expect(names).toContain(t);
});

it('workouts tiene columna stroke y recipe_items tiene id y user_id', async () => {
  const cols = async (t: string) =>
    (await env.DB.prepare(`PRAGMA table_info(${t})`).all()).results.map((r: any) => r.name);
  expect(await cols('workouts')).toContain('stroke');
  expect(await cols('recipe_items')).toEqual(expect.arrayContaining(['id', 'user_id', 'updated_at', 'deleted_at']));
});

it('scoped rechaza SQL sin :uid', async () => {
  await expect(scoped(env.DB, 'u1').all('SELECT * FROM meals')).rejects.toThrow('consulta sin :uid');
});

it('scoped solo ve filas del usuario', async () => {
  const rows = await scoped(env.DB, 'u1').all<{ id: string }>('SELECT id FROM meals WHERE user_id = :uid');
  expect(rows.map((r) => r.id)).toEqual(['m_u1']);
});

it('scoped acepta :uid repetido y parámetros posicionales', async () => {
  const row = await scoped(env.DB, 'u2').first<{ n: number }>(
    'SELECT count(*) AS n FROM meals WHERE user_id = :uid AND local_date = ? AND id IN (SELECT id FROM meals WHERE user_id = :uid)',
    '2026-12-09',
  );
  expect(row?.n).toBe(1);
});

it('SYNC_TABLES lista las entidades sincronizables', () => {
  expect([...SYNC_TABLES].sort()).toEqual([
    'body_metrics',
    'cycle_logs',
    'day_status',
    'goals',
    'gym_sets',
    'habit_logs',
    'habits',
    'meal_items',
    'meals',
    'medication_logs',
    'medications',
    'plans',
    'practice_logs',
    'profiles',
    'recipe_items',
    'recipes',
    'routines',
    'swim_sets',
    'water_logs',
    'week_goals',
    'wellness',
    'workouts',
  ]);
});
