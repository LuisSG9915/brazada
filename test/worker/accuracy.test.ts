import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';

const NOW = '2026-12-09T12:00:00Z';

beforeEach(resetDb);

async function seed() {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com',?)").bind(NOW),
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u2','u2@x.com',?)").bind(NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s1','u1','2999-01-01T00:00:00Z')"),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s2','u2','2999-01-01T00:00:00Z')"),
    env.DB.prepare(
      "INSERT OR IGNORE INTO foods (id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f1','usda','Pollo',165,31,0,3.6,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT OR IGNORE INTO foods (id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f2','usda','Atún',86,19,0,1,?)",
    ).bind(NOW),
  ]);
  const meal = (id: string, uid: string, mode: string) =>
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,'2026-12-09','2026-12-09T14:00:00Z','comida',?,?)",
    ).bind(id, uid, mode, NOW);
  const item = (
    id: string,
    mealId: string,
    uid: string,
    o: { grams: number; ai: number; conf?: number | null; food?: string; aiFood?: string | null; source?: string },
  ) =>
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,ai_grams,ai_confidence,grams_source,ai_food_id,ai_name,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,100,5,10,5,?)',
    ).bind(
      id,
      mealId,
      uid,
      o.food ?? 'f1',
      o.grams,
      o.ai,
      o.conf ?? 0.9,
      o.source ?? 'persona',
      o.aiFood === undefined ? 'f1' : o.aiFood,
      'Pollo',
      NOW,
    );
  await env.DB.batch([
    meal('m1', 'u1', 'photo'),
    meal('m2', 'u1', 'text'),
    meal('m3', 'u1', 'photo'),
    meal('m4', 'u2', 'photo'),
    item('i1', 'm1', 'u1', { grams: 120, ai: 100 }),
    item('i2', 'm1', 'u1', { grams: 130, ai: 100, conf: 0.6 }),
    item('i3', 'm2', 'u1', { grams: 80, ai: 100 }),
    item('i4', 'm3', 'u1', { grams: 150, ai: 100, food: 'f2', aiFood: 'f1' }),
    item('i5', 'm3', 'u1', { grams: 100, ai: 100 }), // sin editar
    item('i6', 'm4', 'u2', { grams: 200, ai: 100 }),
  ]);
}

it('GET /api/meals/accuracy resume las correcciones del usuario', async () => {
  await seed();
  expect((await SELF.fetch('https://x/api/meals/accuracy')).status).toBe(401);
  const res = await SELF.fetch('https://x/api/meals/accuracy', { headers: { cookie: 'sid=s1' } });
  expect(res.status).toBe(200);
  const body: any = await res.json();
  expect(body).toMatchObject({
    totalItems: 5,
    unchanged: 1,
    correctedSamples: 3,
    misidentified: { total: 5, changed: 1, rate: 0.2 },
  });
  expect(body.groups).toHaveLength(3);
  expect(body.groups.find((g: any) => g.source === 'texto')).toMatchObject({
    bucket: 'alta',
    n: 1,
    enough: false,
    medianSigned: -0.2,
  });
});

it('no mezcla datos de otro usuario', async () => {
  await seed();
  const res = await SELF.fetch('https://x/api/meals/accuracy', { headers: { cookie: 'sid=s2' } });
  const body: any = await res.json();
  expect(body).toMatchObject({ totalItems: 1, correctedSamples: 1 });
  expect(body.groups[0]).toMatchObject({ source: 'foto', bucket: 'alta', n: 1, medianSigned: 1 });
});
