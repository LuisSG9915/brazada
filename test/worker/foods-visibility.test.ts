import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { applyMutations } from '../../src/worker/sync/apply';
import { parseMeal } from '../../src/worker/meals/parse';
import type { AiProvider } from '../../src/worker/ai/provider';
import type { Mutation } from '../../src/shared/entities';

const NOW = '2026-12-09T12:00:00Z';
const T1 = '2026-12-09T10:00:00.000Z';

async function login(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    grantConsent(u),
  ]);
  return `sid=s_${u}`;
}
const get = (cookie: string, path: string) => SELF.fetch(`https://x${path}`, { headers: { cookie } });

/** Alimento compartido (owner NULL) creado por `by` con estado de revisión dado. */
async function shared(
  id: string,
  name: string,
  by: string,
  status: 'pendiente' | 'aprobado' | 'oculto',
  barcode: string,
) {
  await env.DB.prepare(
    `INSERT INTO foods (id, owner_user_id, source, barcode, name_es, aliases, kcal, protein_g, carbs_g, fat_g,
       verified, updated_at, created_by, review_status)
     VALUES (?, NULL, 'off', ?, ?, '', 410, 12, 72, 7.5, 0, ?, ?, ?)`,
  )
    .bind(id, barcode, name, NOW, by, status)
    .run();
}

const names = async (cookie: string, q: string) =>
  (await (await get(cookie, `/api/foods?q=${encodeURIComponent(q)}`)).json<any[]>()).map((f) => f.name_es);

const meal = (id: string): Mutation => ({
  id,
  entity: 'meal',
  op: 'upsert',
  updated_at: T1,
  data: { id, eaten_at: '2026-12-09T18:00:00Z', slot: 'comida', input_mode: 'manual', updated_at: T1 } as any,
});
const mealItem = (id: string, meal_id: string, food_id: string): Mutation => ({
  id,
  entity: 'meal_item',
  op: 'upsert',
  updated_at: T1,
  data: { id, meal_id, food_id, grams: 20, kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, updated_at: T1 } as any,
});

beforeEach(resetDb);

it('pendiente de u1 no aparece a u2 en la búsqueda y sí a u1', async () => {
  const c1 = await login('u1');
  const c2 = await login('u2');
  await shared('p1', 'Pan tostado zeta', 'u1', 'pendiente', '7501000111206');
  expect(await names(c1, 'pan tostado zeta')).toContain('Pan tostado zeta');
  expect(await names(c2, 'pan tostado zeta')).not.toContain('Pan tostado zeta');
});

it('aprobado aparece a ambos', async () => {
  const c1 = await login('u1');
  const c2 = await login('u2');
  await shared('a1', 'Pan tostado zeta', 'u1', 'aprobado', '7501000111206');
  expect(await names(c1, 'pan tostado zeta')).toContain('Pan tostado zeta');
  expect(await names(c2, 'pan tostado zeta')).toContain('Pan tostado zeta');
});

it('oculto no aparece a u2', async () => {
  await login('u1');
  const c2 = await login('u2');
  await shared('o1', 'Pan tostado zeta', 'u1', 'oculto', '7501000111206');
  expect(await names(c2, 'pan tostado zeta')).not.toContain('Pan tostado zeta');
});

it('creador ve su oculto en búsqueda y sync acepta un meal_item con ese alimento', async () => {
  const c1 = await login('u1');
  await shared('o1', 'Pan tostado zeta', 'u1', 'oculto', '7501000111206');
  expect(await names(c1, 'pan tostado zeta')).toContain('Pan tostado zeta');
  const r = await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1', 'o1')]);
  expect(r.rejected).toEqual([]);
});

it('sync rechaza meal_item de u2 con food_id pendiente de u1', async () => {
  await login('u1');
  await login('u2');
  await shared('p1', 'Pan tostado zeta', 'u1', 'pendiente', '7501000111206');
  const r = await applyMutations(env.DB, 'u2', [meal('m2'), mealItem('i2', 'm2', 'p1')]);
  expect(r.rejected).toEqual([{ id: 'i2', reason: 'alimento_inexistente' }]);
});

it('parse no resuelve match_id pendiente de otro', async () => {
  await login('u1');
  await login('u2');
  await shared('p1', 'Pan tostado zeta', 'u1', 'pendiente', '7501000111206');
  const provider: AiProvider = {
    name: 'fake',
    model: 'fake',
    async complete() {
      return {
        text: JSON.stringify({
          items: [{ name_es: 'qqzzxx', match_id: 'p1', grams: 20, confidence: 0.9, visible: true }],
          hidden_additions: [],
          question: null,
        }),
      };
    },
  };
  const r: any = await parseMeal({ env, userId: 'u2', provider }, { text: 'pan tostado', slot: 'desayuno' });
  expect(r.items[0].food_id).not.toBe('p1');
});

it('USDA sigue visible para todos', async () => {
  const c2 = await login('u2');
  expect(await names(c2, 'bolillo')).toContain('Pan blanco tipo bolillo');
});
