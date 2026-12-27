import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';

const NOW = '2026-12-09T12:00:00Z';
async function login(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
  ]);
  return `sid=s_${u}`;
}
const send = (cookie: string, method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

const panela = {
  name_es: 'Queso panela Lala',
  aliases: 'panela',
  kcal: 240,
  protein_g: 18,
  carbs_g: 3,
  fat_g: 17,
  sodium_mg: 450,
  default_portion_g: 30,
  portion_label: '1 rebanada',
};

beforeEach(resetDb);

it('crea un alimento personal y lo devuelve como FoodHit "mio"', async () => {
  const c = await login('u1');
  const res = await send(c, 'POST', '/api/foods', panela);
  expect(res.status).toBe(201);
  const f = await res.json<any>();
  expect(f).toMatchObject({
    name_es: 'Queso panela Lala',
    kcal: 240,
    protein_g: 18,
    owner: 'mio',
    default_portion_g: 30,
  });
  const row = await env.DB.prepare('SELECT owner_user_id, source, verified FROM foods WHERE id = ?')
    .bind(f.id)
    .first<any>();
  expect(row).toMatchObject({ owner_user_id: 'u1', source: 'user', verified: 0 });
});

it('el alimento nuevo aparece primero en la búsqueda del dueño y no para otros', async () => {
  const c1 = await login('u1');
  const c2 = await login('u2');
  await send(c1, 'POST', '/api/foods', panela);
  const h1 = await (await send(c1, 'GET', '/api/foods?q=panela')).json<any[]>();
  expect(h1[0]).toMatchObject({ name_es: 'Queso panela Lala', owner: 'mio' });
  const h2 = await (await send(c2, 'GET', '/api/foods?q=panela')).json<any[]>();
  expect(h2.some((x) => x.name_es === 'Queso panela Lala')).toBe(false);
});

it('valores imposibles → 400 datos_invalidos', async () => {
  const c = await login('u1');
  for (const bad of [
    { ...panela, name_es: 'x' },
    { ...panela, kcal: 1200 },
    { ...panela, protein_g: -1 },
    { ...panela, protein_g: 60, carbs_g: 30, fat_g: 20 }, // 110 g de macros en 100 g
  ]) {
    const res = await send(c, 'POST', '/api/foods', bad);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'datos_invalidos' });
  }
});

it('edita solo sus propios alimentos; los globales y ajenos dan 404', async () => {
  const c1 = await login('u1');
  const c2 = await login('u2');
  const f = await (await send(c1, 'POST', '/api/foods', panela)).json<any>();
  const ok = await send(c1, 'PUT', `/api/foods/${f.id}`, { ...panela, kcal: 250 });
  expect(ok.status).toBe(200);
  expect((await ok.json<any>()).kcal).toBe(250);
  expect((await send(c2, 'PUT', `/api/foods/${f.id}`, { ...panela, kcal: 1 })).status).toBe(404);
  expect((await send(c1, 'PUT', '/api/foods/usda_2707823', { ...panela, kcal: 1 })).status).toBe(404);
  const still = await env.DB.prepare('SELECT kcal FROM foods WHERE id = ?').bind(f.id).first<any>();
  expect(still.kcal).toBe(250);
});

it('la búsqueda refleja el nombre editado (FTS al día)', async () => {
  const c = await login('u1');
  const f = await (await send(c, 'POST', '/api/foods', panela)).json<any>();
  await send(c, 'PUT', `/api/foods/${f.id}`, { ...panela, name_es: 'Requesón de rancho', aliases: '' });
  expect((await (await send(c, 'GET', '/api/foods?q=requeson')).json<any[]>())[0]?.id).toBe(f.id);
  expect((await (await send(c, 'GET', '/api/foods?q=lala')).json<any[]>()).some((x) => x.id === f.id)).toBe(false);
});

it('un meal_item puede usar el alimento personal vía sync y se calculan sus nutrientes', async () => {
  const c = await login('u1');
  const f = await (await send(c, 'POST', '/api/foods', panela)).json<any>();
  const T = '2026-12-09T20:00:00.000Z';
  const r = await (
    await send(c, 'POST', '/api/sync', {
      cursor: null,
      mutations: [
        {
          id: 'm1',
          entity: 'meal',
          op: 'upsert',
          updated_at: T,
          data: { id: 'm1', local_date: '2026-12-09', eaten_at: T, slot: 'cena', input_mode: 'manual', updated_at: T },
        },
        {
          id: 'i1',
          entity: 'meal_item',
          op: 'upsert',
          updated_at: T,
          data: {
            id: 'i1',
            meal_id: 'm1',
            food_id: f.id,
            grams: 60,
            kcal: 0,
            protein_g: 0,
            carbs_g: 0,
            fat_g: 0,
            updated_at: T,
          },
        },
      ],
    })
  ).json<any>();
  expect(r.rejected).toEqual([]);
  const item = await env.DB.prepare("SELECT kcal, protein_g FROM meal_items WHERE id = 'i1'").first<any>();
  expect(item).toMatchObject({ kcal: 144, protein_g: 10.8 });
});
