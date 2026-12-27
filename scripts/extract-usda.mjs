// Genera data/seed-foods.csv a partir de data/seed-map.csv y los CSV de USDA FoodData Central
// (SR Legacy 2018-04 y FNDDS 2024-10-31) descomprimidos en data/usda/. Uso: node scripts/extract-usda.mjs
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseCsv } from './seed-lib.ts';

const SOURCES = [
  'data/usda/sr/FoodData_Central_sr_legacy_food_csv_2018-04/food_nutrient.csv',
  'data/usda/fndds/FoodData_Central_survey_food_csv_2024-10-31/food_nutrient.csv',
];
// SR Legacy usa ids nuevos (1008…); FNDDS usa números de nutriente (208…).
const NUTRIENTS = {
  1008: 'kcal',
  208: 'kcal',
  1003: 'protein_g',
  203: 'protein_g',
  1004: 'fat_g',
  204: 'fat_g',
  1005: 'carbs_g',
  205: 'carbs_g',
  1079: 'fiber_g',
  291: 'fiber_g',
  1093: 'sodium_mg',
  307: 'sodium_mg',
  1092: 'potassium_mg',
  306: 'potassium_mg',
  1090: 'magnesium_mg',
  304: 'magnesium_mg',
  1087: 'calcium_mg',
  301: 'calcium_mg',
  1089: 'iron_mg',
  303: 'iron_mg',
};
const COLS = [
  'id',
  'name_es',
  'aliases',
  'source',
  'source_ref',
  'kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fiber_g',
  'sodium_mg',
  'potassium_mg',
  'magnesium_mg',
  'calcium_mg',
  'iron_mg',
  'default_portion_g',
  'portion_label',
];

const map = parseCsv(readFileSync('data/seed-map.csv', 'utf8'));
const dup = map.map((r) => r.fdc_id).filter((id, i, a) => a.indexOf(id) !== i);
if (dup.length) throw new Error(`fdc_id duplicados: ${dup.join(', ')}`);
const wanted = new Map(map.map((r) => [r.fdc_id, {}]));

for (const file of SOURCES) {
  const rl = createInterface({ input: createReadStream(file) });
  for await (const line of rl) {
    const m = line.match(/^"\d+","(\d+)","(\d+)","([^"]*)"/);
    if (!m || !wanted.has(m[1]) || !NUTRIENTS[m[2]]) continue;
    wanted.get(m[1])[NUTRIENTS[m[2]]] = Number(m[3]);
  }
}

const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const out = [COLS.join(',')];
const missing = [];
for (const r of map) {
  const n = wanted.get(r.fdc_id);
  if (n.kcal == null || n.protein_g == null || n.carbs_g == null || n.fat_g == null) {
    missing.push(r.fdc_id);
    continue;
  }
  const row = {
    id: `usda_${r.fdc_id}`,
    name_es: r.name_es,
    aliases: r.aliases,
    source: 'usda',
    source_ref: r.fdc_id,
    ...n,
    default_portion_g: r.default_portion_g,
    portion_label: r.portion_label,
  };
  out.push(COLS.map((c) => esc(row[c])).join(','));
}
if (missing.length) throw new Error(`sin macros en USDA: ${missing.join(', ')}`);
writeFileSync('data/seed-foods.csv', out.join('\n') + '\n');
console.log(`${out.length - 1} alimentos escritos en data/seed-foods.csv`);
