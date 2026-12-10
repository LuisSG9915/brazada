// Uso: npx tsx scripts/build-seed.ts > migrations/0002_seed_foods.sql
import { readFileSync } from 'node:fs';
import { buildSeedSql } from './seed-lib';

process.stdout.write(buildSeedSql(readFileSync(new URL('../data/seed-foods.csv', import.meta.url), 'utf8')));
