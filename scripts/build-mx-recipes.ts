// Uso: npx tsx scripts/build-mx-recipes.ts > migrations/0023_mx_recipes.sql
//      npx tsx scripts/build-mx-recipes.ts data/mx-recipes-2.csv > migrations/0027_mx_recipes_2.sql
import { readFileSync } from 'node:fs';
import { buildMxSql } from './mx-lib';

const source = process.argv[2];
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

process.stdout.write(
  buildMxSql(
    read(source ?? 'data/mx-recipes.csv'),
    read('data/seed-foods.csv'),
    // Las correcciones de alias ya las aplicó 0023. Los platillos son estimados (verified 0).
    source ? { source, aliasFixes: {}, estimated: true } : { estimated: true },
  ),
);
