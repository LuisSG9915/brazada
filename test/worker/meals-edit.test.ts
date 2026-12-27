import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';

const NOW = '2026-12-09T12:00:00Z';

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

it('GET /api/meals/:id devuelve la comida y sus ítems solo al dueño', async () => {
  const h1 = await mkUser('u1');
  const h2 = await mkUser('u2');

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,cooking_method,updated_at) VALUES ('m1','u1','2026-12-09',?,'comida','text','asado',?)",
    ).bind(NOW, NOW),
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,ai_grams,ai_confidence,cal_factor,grams_source,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES ('mi1','m1','u1','usda_171287',100,90,0.8,1.1,'texto',143,12.6,0.7,9.5,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at,deleted_at) VALUES ('mi2','m1','u1','usda_171287',50,71.5,6.3,0.4,4.8,?,?)",
    ).bind(NOW, NOW),
  ]);

  const own = await SELF.fetch('https://x/api/meals/m1', { headers: h1 });
  expect(own.status).toBe(200);
  const body = await own.json<any>();
  expect(body).toMatchObject({ id: 'm1', slot: 'comida', cooking_method: 'asado' });
  expect(body.items).toHaveLength(1);
  expect(body.items[0]).toMatchObject({
    id: 'mi1',
    food_id: 'usda_171287',
    name_es: 'Huevo entero crudo',
    grams: 100,
    ai_grams: 90,
    grams_source: 'texto',
    cal_factor: 1.1,
  });
  expect(body.items[0].nutrients.kcal).toBe(143);

  const other = await SELF.fetch('https://x/api/meals/m1', { headers: h2 });
  expect(other.status).toBe(404);
});
