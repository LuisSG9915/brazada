import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { recipePer100 } from '../../src/shared/nutrition';

const NOW = '2026-12-09T12:00:00Z';
const TORTILLA = 'usda_2707823';
const HUEVO = 'usda_171287';

async function mkUser(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  return { cookie: `sid=s_${userId}` };
}

beforeEach(resetDb);

it('GET /api/recipes devuelve per100 calculado, excluye borradas y aisla usuarios', async () => {
  const h1 = await mkUser('u1');
  await mkUser('u2');

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO recipes (id,user_id,name,yield_g,updated_at) VALUES ('r1','u1','Chilaquiles',500,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES ('ri1','r1','u1',?,200,?)",
    ).bind(TORTILLA, NOW),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at) VALUES ('ri2','r1','u1',?,100,?)",
    ).bind(HUEVO, NOW),
    env.DB.prepare(
      "INSERT INTO recipe_items (id,recipe_id,user_id,food_id,grams,updated_at,deleted_at) VALUES ('ri3','r1','u1',?,900,?,?)",
    ).bind(HUEVO, NOW, NOW),
    env.DB.prepare(
      "INSERT INTO recipes (id,user_id,name,yield_g,updated_at,deleted_at) VALUES ('r2','u1','Borrada',300,?,?)",
    ).bind(NOW, NOW),
    env.DB.prepare("INSERT INTO recipes (id,user_id,name,yield_g,updated_at) VALUES ('r3','u2','Ajena',400,?)").bind(
      NOW,
    ),
  ]);

  const foods = (await env.DB.prepare('SELECT * FROM foods WHERE id IN (?,?)').bind(TORTILLA, HUEVO).all<any>())
    .results;
  const fMap = new Map(foods.map((f) => [f.id, f]));
  const expected = recipePer100(
    [
      { per100: fMap.get(TORTILLA), grams: 200 },
      { per100: fMap.get(HUEVO), grams: 100 },
    ],
    500,
  );

  const res = await SELF.fetch('https://x/api/recipes', { headers: h1 });
  expect(res.status).toBe(200);
  const list = await res.json<any[]>();
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ id: 'r1', name: 'Chilaquiles', yield_g: 500, per100: expected });
  expect(list[0].items).toHaveLength(2);
});
