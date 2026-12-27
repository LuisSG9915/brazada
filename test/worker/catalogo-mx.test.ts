import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { ftsQuery, searchFoods } from '../../src/worker/foods/routes';

beforeEach(resetDb);

it('ftsQuery: grupos con OR entre palabra y singular, AND entre grupos', () => {
  expect(ftsQuery('2 tacos de bistec')).toBe('("tacos"* OR "taco"*) AND ("bistec"*)');
  expect(ftsQuery('" OR *')).toBe('("or"*)');
  expect(ftsQuery('***')).toBeNull();
});

const CASOS: Array<[string, string]> = [
  ['2 tacos de bistec', 'usda_2708530'],
  ['un plato de pozole', 'usda_2707129'],
  ['licuado de plátano', 'mx_licuado_platano'],
  ['torta', 'mx_torta_jamon'],
  ['torta de jamón', 'mx_torta_jamon'],
  ['molletes', 'mx_mollete'],
  ['tostadas de tinga', 'mx_tostada_tinga'],
  ['sopes', 'mx_sope_pollo'],
  ['huevos con jamón', 'mx_huevo_jamon'],
  ['huevo a la mexicana', 'mx_huevo_mexicana'],
  ['picadillo', 'mx_picadillo_papa'],
  ['pollo con mole', 'mx_mole_pollo'],
  ['enfrijoladas', 'mx_enfrijoladas'],
  ['enmoladas', 'mx_enmoladas'],
  ['sopa azteca', 'mx_sopa_tortilla'],
  ['esquites', 'mx_esquites'],
  ['frijoles charros', 'mx_frijoles_charros'],
  ['arroz con leche', 'mx_arroz_leche'],
  ['3 tamales', 'usda_2708570'],
  ['chilaquiles', 'usda_2708505'],
  ['quesadillas', 'usda_2708591'],
  ['tortillas', 'usda_2707823'],
  ['frijoles de olla', 'usda_173735'],
  ['arroz rojo', 'usda_2709085'],
  ['atún a la mexicana', 'mx_atun_mexicana'],
  ['atún guisado', 'mx_atun_mexicana'],
  ['una concha', 'usda_2707675'],
  ['1/2 taza de arroz rojo', 'usda_2709085'],
];

for (const [q, id] of CASOS) {
  it(`"${q}" trae ${id} como primer resultado`, async () => {
    const hits = await searchFoods(env.DB, 'u1', q, 1);
    expect(hits.map((h) => h.id)).toEqual([id]);
  });
}

// La IA usa solo el primer resultado: un nombre genérico debe dar el alimento que una persona esperaría.
const GENERICOS: Array<[string, string[]]> = [
  ['huevo', ['usda_173424', 'usda_171287']], // cocido o crudo: huevo solo
  ['huevos', ['usda_173424']],
  ['pollo', ['usda_171477', 'usda_172388']], // pechuga o muslo asados
  ['papa', ['usda_170438']],
  ['avena', ['usda_173904']],
  ['carne', ['usda_174034']],
  ['cerdo', ['usda_167820']],
  ['puerco', ['usda_167820']],
  ['crema', ['usda_2705614']],
  ['queso', ['usda_172223']],
  ['frijoles', ['usda_173735']],
  ['taco', ['usda_2708530']],
  ['tacos', ['usda_2708530']],
  ['quesadilla', ['usda_2708591']],
  ['atún', ['usda_173709']],
];

for (const [q, ids] of GENERICOS) {
  it(`genérico "${q}": el primer resultado es ${ids.join(' o ')}`, async () => {
    const hits = await searchFoods(env.DB, 'u1', q, 1);
    expect(hits).toHaveLength(1);
    expect(ids).toContain(hits[0].id);
  });
}

it('"frijoles puercos" y "frijoles con chorizo" siguen encontrando los frijoles charros', async () => {
  for (const q of ['frijoles puercos', 'frijoles con chorizo']) {
    expect((await searchFoods(env.DB, 'u1', q, 1))[0]?.id, q).toBe('mx_frijoles_charros');
  }
});

it('"burrito de machaca con huevo" no trae el burrito de huevo sin carne', async () => {
  expect((await searchFoods(env.DB, 'u1', 'burrito de machaca con huevo', 5)).map((h) => h.id)).not.toContain(
    'usda_2707343',
  );
});

it('"Aceite" trae un aceite como primer resultado', async () => {
  const hits = await searchFoods(env.DB, 'u1', 'Aceite', 1);
  expect(hits).toHaveLength(1);
  expect(hits[0].name_es.toLowerCase()).toContain('aceite');
});

it('una búsqueda solo de palabras ignoradas usa el texto original: trae lo que dice "Taza" y nada más', async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')"),
    env.DB.prepare(
      `INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, default_portion_g, portion_label, updated_at)
       VALUES ('own_taza','u1','user','Taza de avena',50,1,1,1,100,'1 taza','2026-12-09T12:00:00Z')`,
    ),
  ]);
  const hits = await searchFoods(env.DB, 'u1', 'taza', 50);
  expect(hits.map((h) => h.id)).toContain('own_taza');
  expect(hits.every((h) => /taza/i.test(h.name_es))).toBe(true);
  await expect(searchFoods(env.DB, 'u1', '2', 5)).resolves.toBeDefined();
});

it('un alimento propio cuyo nombre son solo palabras ignoradas se encuentra al escribir ese nombre', async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')"),
    env.DB.prepare(
      `INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, default_portion_g, portion_label, updated_at)
       VALUES ('own1','u1','user','Una taza',50,1,1,1,100,'1 taza','2026-12-09T12:00:00Z')`,
    ),
  ]);
  const hits = await searchFoods(env.DB, 'u1', 'una taza', 5);
  expect(hits[0]?.id).toBe('own1');
});
