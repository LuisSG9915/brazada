// Uso: npx tsx scripts/build-exercises.ts [--images]
//  - escribe migrations/0054_exercises_2.sql y src/shared/exercise-meta.ts
//  - con --images descarga las fotos a public/ex/<id>/<n>.jpg (free-exercise-db, dominio público)
// La migración 0006 salió de data/exercise-map.csv con buildExerciseSql y ya está aplicada: no se vuelve a escribir.
// Requiere data/fedb/exercises.json (https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildExerciseMeta, buildExerciseSql2, type FedbExercise } from './exercise-lib';
import { parseCsv } from './seed-lib';

const RAW = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
const fedb = JSON.parse(readFileSync('data/fedb/exercises.json', 'utf8')) as FedbExercise[];
const map = readFileSync('data/exercise-map.csv', 'utf8');
const map2 = readFileSync('data/exercise-map-2.csv', 'utf8');
writeFileSync('migrations/0054_exercises_2.sql', buildExerciseSql2(map2, fedb));
writeFileSync(
  'src/shared/exercise-meta.ts',
  buildExerciseMeta(map2, readFileSync('data/exercise-level.csv', 'utf8'), fedb),
);
console.log('migrations/0054_exercises_2.sql y src/shared/exercise-meta.ts escritos');

if (process.argv.includes('--images')) {
  const byId = new Map(fedb.map((e) => [e.id, e]));
  let n = 0;
  for (const r of [...parseCsv(map), ...parseCsv(map2)]) {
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
