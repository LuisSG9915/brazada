// Uso: npx tsx scripts/build-mx-recipes.ts > migrations/0023_mx_recipes.sql
import { readFileSync } from 'node:fs';
import { buildMxSql } from './mx-lib';

process.stdout.write(buildMxSql(
  readFileSync(new URL('../data/mx-recipes.csv', import.meta.url), 'utf8'),
  readFileSync(new URL('../data/seed-foods.csv', import.meta.url), 'utf8'),
));
