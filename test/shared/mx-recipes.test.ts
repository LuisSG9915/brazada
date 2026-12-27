import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSeedSql, parseCsv } from '../../scripts/seed-lib';
import { composeDish, parseRecipes, buildMxSql } from '../../scripts/mx-lib';

const seedCsv = readFileSync('data/seed-foods.csv', 'utf8');
const recipesCsv = readFileSync('data/mx-recipes.csv', 'utf8');
const foods = new Map(parseCsv(seedCsv).map((r) => [r.name_es, r]));
const recipes = parseRecipes(recipesCsv);
const dishes = recipes.map((r) => composeDish(r, foods));

// kcal por porción, ya calculadas con data/seed-foods.csv
const KCAL: Record<string, number> = {
  torta_jamon: 551,
  mollete: 296,
  sope_pollo: 252,
  mole_pollo: 309,
  licuado_platano: 242,
  esquites: 292,
  enfrijoladas: 494,
};

it('los platillos calculados se generan como estimados (verified 0) cuando se pide', () => {
  const sql = buildMxSql(recipesCsv, seedCsv, { estimated: true });
  expect(sql).toContain(", 0, '2026-12-15T00:00:00Z');");
  expect(buildSeedSql(seedCsv)).toMatch(/, 1, '2026-12-09T00:00:00Z'\);/);
});

it('hay 26 platillos con slugs únicos', () => {
  expect(recipes).toHaveLength(26);
  expect(new Set(recipes.map((r) => r.slug)).size).toBe(26);
});

it('kcal por porción coincide con el cálculo de referencia', () => {
  for (const [slug, kcal] of Object.entries(KCAL)) {
    const d = dishes.find((x) => x.id === `mx_${slug}`)!;
    expect(Math.abs((Number(d.kcal) * Number(d.default_portion_g)) / 100 - kcal), slug).toBeLessThanOrEqual(3);
  }
});

it('todo platillo: sin sodio, kcal plausible y macros coherentes con kcal', () => {
  for (const d of dishes) {
    const kcal = Number(d.kcal);
    expect(d.sodium_mg, d.id).toBe('');
    expect(kcal, d.id).toBeGreaterThanOrEqual(30);
    expect(kcal, d.id).toBeLessThanOrEqual(350);
    const atwater = 4 * Number(d.protein_g) + 4 * Number(d.carbs_g) + 9 * Number(d.fat_g);
    expect(Math.abs(atwater - kcal) / kcal, d.id).toBeLessThanOrEqual(0.15);
    expect(d.source).toBe('usda');
    expect(d.source_ref).toMatch(/^receta:/);
  }
});

it('la porción por defecto es el rendimiento de la receta', () => {
  const m = dishes.find((d) => d.id === 'mx_mollete')!;
  expect(m.default_portion_g).toBe('120');
  expect(m.portion_label).toBe('1 pieza');
});

it('el rendimiento no supera la suma de ingredientes por más de 3%', () => {
  for (const r of recipes) {
    const sum = r.ingredients.reduce((a, i) => a + i.grams, 0);
    expect(r.yield_g, r.slug).toBeLessThanOrEqual(sum * 1.03);
  }
});

it('ingrediente inexistente lanza con su nombre', () => {
  const r = { ...recipes[0], ingredients: [{ food: 'Unicornio asado', grams: 10 }] };
  expect(() => composeDish(r, foods)).toThrow(/Unicornio asado/);
});

it('un micronutriente falta si falta en cualquier ingrediente', () => {
  const base = {
    id: 'x',
    name_es: 'X',
    aliases: '',
    source: 'usda',
    source_ref: '1',
    kcal: '100',
    protein_g: '1',
    carbs_g: '1',
    fat_g: '1',
    fiber_g: '2',
    sodium_mg: '5',
    potassium_mg: '',
    magnesium_mg: '10',
    calcium_mg: '10',
    iron_mg: '1',
    default_portion_g: '100',
    portion_label: '1',
  };
  const map = new Map([
    ['A', base],
    ['B', { ...base, fiber_g: '' }],
  ]);
  const d = composeDish(
    {
      slug: 't',
      name_es: 'T',
      aliases: '',
      yield_g: 100,
      portion_label: '1 plato',
      ingredients: [
        { food: 'A', grams: 50 },
        { food: 'B', grams: 50 },
      ],
    },
    map,
  );
  expect(d.fiber_g).toBe('');
  expect(d.potassium_mg).toBe('');
  expect(d.magnesium_mg).toBe('10');
  expect(d.sodium_mg).toBe('');
});

it('buildSeedSql(seed-foods.csv) no cambia 0002', () => {
  expect(buildSeedSql(seedCsv)).toBe(readFileSync('migrations/0002_seed_foods.sql', 'utf8'));
});

it('buildMxSql coincide con migrations/0023_mx_recipes.sql', () => {
  expect(buildMxSql(recipesCsv, seedCsv)).toBe(readFileSync('migrations/0023_mx_recipes.sql', 'utf8'));
});

const recipes2Csv = readFileSync('data/mx-recipes-2.csv', 'utf8');

it('0027 sale de mx-recipes-2.csv y no repite las correcciones de alias', () => {
  const sql = buildMxSql(recipes2Csv, seedCsv, { source: 'data/mx-recipes-2.csv', aliasFixes: {} });
  expect(sql).toBe(readFileSync('migrations/0027_mx_recipes_2.sql', 'utf8'));
  expect(sql).not.toContain('UPDATE foods');
});

it('atún a la mexicana: unas 196 kcal y 24 g de proteína por plato', () => {
  const d = composeDish(parseRecipes(recipes2Csv)[0], foods);
  expect(d).toMatchObject({ id: 'mx_atun_mexicana', default_portion_g: '210', portion_label: '1 plato' });
  expect(Number(d.kcal) * 2.1).toBeCloseTo(196, -1);
  expect(Number(d.protein_g) * 2.1).toBeCloseTo(24, 0);
});
