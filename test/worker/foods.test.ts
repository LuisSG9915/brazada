import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { searchFoods } from '../../src/worker/foods/routes';

const NOW = '2026-12-09T12:00:00Z';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  return { cookie: `sid=s_${userId}` };
}
const get = (path: string, h: { cookie: string }) => SELF.fetch(`https://x${path}`, { headers: h });

beforeEach(resetDb);

it('el catálogo semilla tiene al menos 150 alimentos globales', async () => {
  const r = await env.DB.prepare('SELECT count(*) n FROM foods WHERE owner_user_id IS NULL').first<{ n: number }>();
  expect(r!.n).toBeGreaterThanOrEqual(150);
});

it('busca sin acentos: "tortílla" encuentra "Tortilla de maíz"', async () => {
  const h = await login('u1');
  const hits = await (await get('/api/foods?q=tort%C3%ADlla', h)).json<any[]>();
  expect(hits.map((x) => x.name_es)).toContain('Tortilla de maíz');
});

it('busca por prefijo y por varias palabras: "tortilla maiz"', async () => {
  const h = await login('u1');
  const hits = await (await get('/api/foods?q=tortilla%20maiz', h)).json<any[]>();
  expect(hits[0].name_es).toBe('Tortilla de maíz');
});

it('alias: "bolillo" encuentra el pan tipo bolillo', async () => {
  const h = await login('u1');
  const hits = await (await get('/api/foods?q=bolillo', h)).json<any[]>();
  expect(hits.some((x) => /bolillo/i.test(x.name_es))).toBe(true);
});

it('alimento propio de u1 aparece antes que el global; u2 no lo ve', async () => {
  const h1 = await login('u1');
  const h2 = await login('u2');
  await env.DB.prepare(
    "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('mine','u1','user','Tortilla de maíz de la abuela',230,6,46,3,?)",
  )
    .bind(NOW)
    .run();
  const hits1 = await (await get('/api/foods?q=tortilla', h1)).json<any[]>();
  expect(hits1[0]).toMatchObject({ id: 'mine', owner: 'mio' });
  const hits2 = await (await get('/api/foods?q=tortilla', h2)).json<any[]>();
  expect(hits2.find((x) => x.id === 'mine')).toBeUndefined();
});

it('caracteres especiales de FTS no rompen la búsqueda', async () => {
  const h = await login('u1');
  const res = await get('/api/foods?q=%22huevo%22%20OR%20*%20(', h);
  expect(res.status).toBe(200);
});

it('q vacío → 400', async () => {
  const h = await login('u1');
  expect((await get('/api/foods?q=', h)).status).toBe(400);
  expect((await get('/api/foods?q=%20%20', h)).status).toBe(400);
});

it('searchFoods respeta limit', async () => {
  const hits = await searchFoods(env.DB, 'u1', 'de', 3);
  expect(hits.length).toBeLessThanOrEqual(3);
});

it('frequent ordena por uso de los últimos 30 días y respeta usuario', async () => {
  const h = await login('u1');
  const ids = (
    await env.DB.prepare('SELECT id FROM foods WHERE owner_user_id IS NULL LIMIT 2').all<{ id: string }>()
  ).results.map((r) => r.id);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const stmts = [
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1',?,?,'comida','manual',?)",
    ).bind(today, NOW, NOW),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m_old','u1','2000-01-01',?,'comida','manual',?)",
    ).bind(NOW, NOW),
  ];
  const item = (id: string, meal: string, food: string, user = 'u1') =>
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,food_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,?,100,1,1,1,1,?)',
    ).bind(id, meal, user, food, NOW);
  stmts.push(item('i1', 'm1', ids[1]), item('i2', 'm1', ids[1]), item('i3', 'm1', ids[0]));
  for (let i = 0; i < 5; i++) stmts.push(item(`old${i}`, 'm_old', ids[0]));
  await env.DB.batch(stmts);
  const hits = await (await get('/api/foods/frequent', h)).json<any[]>();
  expect(hits.map((x) => x.id)).toEqual([ids[1], ids[0]]);
});

it('platillo calculado: "molletes" devuelve mx_mollete con porción casera', async () => {
  const h = await login('u1');
  const hits = await (await get('/api/foods?q=molletes', h)).json<any[]>();
  expect(hits[0].id).toBe('mx_mollete');
  expect(hits[0].owner).toBe('global');
  expect(hits[0].portion_label).toBe('1 pieza');
  expect(hits[0].default_portion_g).toBe(120);
});

it('platillos del USDA: "pozole" y "taco de bistec" ganan', async () => {
  const h = await login('u1');
  const pozole = await (await get('/api/foods?q=pozole', h)).json<any[]>();
  expect(pozole[0].id).toBe('usda_2707129');
  expect(pozole[0].portion_label).toBe('1 plato');
  expect(pozole[0].default_portion_g).toBe(367.5);
  const taco = await (await get('/api/foods?q=taco de bistec', h)).json<any[]>();
  expect(taco[0].id).toBe('usda_2708530');
});

it('el taco con queso sigue existiendo y aparece con "taco res queso"', async () => {
  const h = await login('u1');
  const hits = await (await get('/api/foods?q=taco res queso', h)).json<any[]>();
  expect(hits.map((x) => x.id)).toContain('usda_2708515');
});

it('porciones: "pozole" trae la medida extra "1 plato grande" 500 g; un alimento sin medidas no trae ninguna', async () => {
  const h = await login('u1');
  const pozole = await (await get('/api/foods?q=pozole', h)).json<any[]>();
  expect(JSON.parse(pozole[0].portions)).toEqual([{ label: '1 plato grande', grams: 500 }]);
  const arroz = await (await get('/api/foods?q=arroz blanco', h)).json<any[]>();
  expect(JSON.parse(arroz.find((x) => x.id === 'usda_168878').portions)).toEqual([
    { label: '1 cucharada', grams: 12 }, // sin '1/2 taza': el botón ½ taza ya sale de la porción por defecto
  ]);
  const tortilla = await (await get('/api/foods?q=tortilla de maiz', h)).json<any[]>();
  const t = tortilla.find((x) => x.name_es === 'Tortilla de maíz');
  expect(t.portions).toBe('[]');
});

it('porciones: el INSERT omite la medida que ya es la porción por defecto', async () => {
  const r = await env.DB.prepare(
    `SELECT count(*) n FROM food_portions p JOIN foods f ON f.id = p.food_id WHERE p.label = f.portion_label`,
  ).first<{ n: number }>();
  expect(r!.n).toBe(0);
});

it('porciones: resetDb conserva food_portions del catálogo', async () => {
  const r = await env.DB.prepare('SELECT count(*) n FROM food_portions').first<{ n: number }>();
  expect(r!.n).toBe(19);
});
