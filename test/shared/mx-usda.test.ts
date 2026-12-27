import { it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { pickPortion, buildUsdaRow, buildMxUsdaSql, parseUsdaMap, type SurveyFood } from '../../scripts/mx-usda-lib';

const mapCsv = readFileSync('data/mx-usda-map.csv', 'utf8');
const JSON_PATH = 'data/usda/fndds-json/surveyDownload.json';

const nut = (number: string, amount: number) => ({ nutrient: { number }, amount });
const sample = (fdcId: number, portions: { portionDescription: string; gramWeight: number }[]): SurveyFood => ({
  fdcId,
  description: `Comida ${fdcId}`,
  foodPortions: portions,
  foodNutrients: [nut('208', 100), nut('203', 5), nut('205', 10), nut('204', 4), nut('307', 321)],
});

it('pickPortion: medida exacta × factor 1', () => {
  const f = sample(1, [
    { portionDescription: '1 item, any size', gramWeight: 125 },
    { portionDescription: 'Quantity not specified', gramWeight: 99 },
  ]);
  expect(pickPortion(f, '1 item, any size', 1)).toBe(125);
});

it('pickPortion: taza × 1.5', () => {
  const f = sample(2, [{ portionDescription: '1 cup', gramWeight: 245 }]);
  expect(pickPortion(f, '1 cup', 1.5)).toBe(367.5);
});

it('pickPortion: sin la medida lanza con el fdcId', () => {
  const f = sample(3, [{ portionDescription: '1 cup', gramWeight: 245 }]);
  expect(() => pickPortion(f, '1 chili', 1)).toThrow(/3/);
});

it('buildUsdaRow: id, source_ref, sodio real y micros vacíos si faltan', () => {
  const map = {
    fdc_id: '4',
    name_es: 'X',
    aliases: 'a|b',
    portion_label: '1 pieza',
    usda_portion: '1 cup',
    factor: '1',
  };
  const r = buildUsdaRow(sample(4, [{ portionDescription: '1 cup', gramWeight: 200 }]), map);
  expect(r.id).toBe('usda_4');
  expect(r.source).toBe('usda');
  expect(r.source_ref).toBe('4');
  expect(r.kcal).toBe('100');
  expect(r.sodium_mg).toBe('321');
  expect(r.fiber_g).toBe('');
  expect(r.default_portion_g).toBe('200');
  expect(r.portion_label).toBe('1 pieza');
});

it('buildMxUsdaSql con tres alimentos de ejemplo', () => {
  const csv =
    'fdc_id,name_es,aliases,portion_label,usda_portion,factor\n' +
    '10,Uno,u|v,1 plato,1 cup,1.5\n11,Dos,,1 pieza,1 item,1\n';
  const sql = buildMxUsdaSql(csv, [
    sample(10, [{ portionDescription: '1 cup', gramWeight: 100 }]),
    sample(11, [{ portionDescription: '1 item', gramWeight: 50 }]),
    sample(12, [{ portionDescription: '1 cup', gramWeight: 1 }]),
  ]);
  expect(sql).toContain("'usda_10'");
  expect(sql).toContain("'usda_11'");
  expect(sql).not.toContain("'usda_12'");
  expect(() => buildMxUsdaSql(csv, [sample(10, [])])).toThrow(/10/);
  expect(() => buildMxUsdaSql(csv, [sample(10, [{ portionDescription: '1 cup', gramWeight: 1 }])])).toThrow(/11/);
});

const migration = readFileSync('migrations/0024_mx_usda.sql', 'utf8');

it('la migración actualiza aliases del taco con queso', () => {
  expect(migration).toContain("UPDATE foods SET aliases = 'taco de res con queso taco de asada con queso'");
  expect(migration).toContain("UPDATE foods SET aliases = 'taco de cerdo con queso gringa taco de carnitas con queso'");
  expect(migration).toContain("UPDATE foods SET aliases = 'taco de pollo con queso tacos de tinga con queso'");
  expect(migration).toContain("strftime('%Y-%m-%dT%H:%M:%fZ','now')");
});

const GRAMS: Record<string, number> = {
  2707129: 367.5,
  2705512: 324,
  2708530: 100,
  2708529: 100,
  2708532: 100,
  2708521: 105,
  2708583: 125,
  2708586: 175,
  2710044: 143,
  2707343: 180,
  2708597: 140,
};

it('gramos de la porción de la migración coinciden con la tabla', () => {
  expect(parseUsdaMap(mapCsv)).toHaveLength(11);
  for (const [id, g] of Object.entries(GRAMS)) {
    const line = migration.split('\n').find((l) => l.startsWith('INSERT') && l.includes(`'usda_${id}'`))!;
    expect(line, id).toBeTruthy();
    expect(line, id).toContain(`'${id}'`);
    expect(line, id).toMatch(new RegExp(`, ${g}, '[^']+', 1, '2026-12-15T00:00:00Z'\\);$`));
  }
});

it.skipIf(!existsSync(JSON_PATH))('la migración comprometida coincide con la regenerada desde el JSON', () => {
  const foods = JSON.parse(readFileSync(JSON_PATH, 'utf8')).SurveyFoods as SurveyFood[];
  expect(buildMxUsdaSql(mapCsv, foods)).toBe(migration);
});
