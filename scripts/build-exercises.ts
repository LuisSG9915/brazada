// Uso: npx tsx scripts/build-exercises.ts [--images]
//  - escribe migrations/0006_exercise_images.sql
//  - con --images descarga las fotos a public/ex/<id>/<n>.jpg (free-exercise-db, dominio público)
// Requiere data/fedb/exercises.json (https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildExerciseSql, type FedbExercise } from './exercise-lib';
import { parseCsv } from './seed-lib';

const RAW = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
const fedb = JSON.parse(readFileSync('data/fedb/exercises.json', 'utf8')) as FedbExercise[];
const map = readFileSync('data/exercise-map.csv', 'utf8');
writeFileSync('migrations/0006_exercise_images.sql', buildExerciseSql(map, fedb));
console.log('migrations/0006_exercise_images.sql escrita');

if (process.argv.includes('--images')) {
  const byId = new Map(fedb.map((e) => [e.id, e]));
  let n = 0;
  for (const r of parseCsv(map)) {
    for (const img of byId.get(r.fedb_id)!.images) {
      const out = `public/ex/${img}`;
      if (existsSync(out)) continue;
      const res = await fetch(RAW + img);
      if (!res.ok) throw new Error(`${res.status} ${img}`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, Buffer.from(await res.arrayBuffer()));
      n++;
    }
  }
  console.log(`${n} imágenes descargadas`);
}
