// Uso: node scripts/usda-find.mjs "regex1" "regex2" ...  → busca descripciones en SR Legacy y FNDDS
import { readFileSync } from 'node:fs';
const files = {
  sr: 'data/usda/sr/FoodData_Central_sr_legacy_food_csv_2018-04/food.csv',
  fn: 'data/usda/fndds/FoodData_Central_survey_food_csv_2024-10-31/food.csv',
};
const rows = [];
for (const [src, f] of Object.entries(files)) {
  for (const line of readFileSync(f, 'utf8').split('\n').slice(1)) {
    const m = line.match(/^"(\d+)","[^"]*","((?:[^"]|"")*)"/);
    if (m) rows.push({ src, id: m[1], d: m[2].replace(/""/g, '"') });
  }
}
for (const q of process.argv.slice(2)) {
  const re = new RegExp(q, 'i');
  const hits = rows.filter((r) => re.test(r.d)).slice(0, 6);
  console.log(`## ${q}\n` + hits.map((h) => `  ${h.src} ${h.id} ${h.d}`).join('\n'));
}
