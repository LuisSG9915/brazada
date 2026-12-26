// Uso: npx tsx scripts/build-exercise-videos.ts
//  - lee las migraciones en migrations/*.sql en SQLite :memory: para validar ids del catálogo
//  - genera src/shared/exercise-videos.ts desde data/exercise-videos.csv
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildExerciseVideosModule, parseExerciseVideosCsv, videoObjectKey } from './exercise-videos-lib';

const sql = readdirSync('migrations')
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(`migrations/${f}`, 'utf8'))
  .join('\n');

const catalogRaw = execFileSync('sqlite3', ['-json', ':memory:'], {
  input: `${sql}\nSELECT id FROM exercises;\n`,
  encoding: 'utf8',
  maxBuffer: 10 * 1024 * 1024,
});
const knownIds = new Set((JSON.parse(catalogRaw) as Array<{ id: string }>).map((r) => r.id));

const csv = readFileSync('data/exercise-videos.csv', 'utf8');
const rows = parseExerciseVideosCsv(csv, knownIds);
writeFileSync('src/shared/exercise-videos.ts', buildExerciseVideosModule(rows));

const uniqueClips = new Set(rows.map((r) => videoObjectKey(r.slug, r.sha256)));
console.log(`src/shared/exercise-videos.ts escrito (${rows.length} ejercicios, ${uniqueClips.size} videos únicos)`);
