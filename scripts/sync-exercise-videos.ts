// Uso: npx tsx scripts/sync-exercise-videos.ts [--dry-run] [--only <slug>] [--dir public/ex-video]
//  - lee data/exercise-videos.csv y valida contra migrations/*.sql
//  - descarga los MP4 de wfv faltantes desde WFV_REF, verifica SHA-256 de todos (wfv + custom)
//  - sube los objetos únicos al bucket R2 brazada-videos con wrangler (salvo --dry-run)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseExerciseVideosCsv, videoObjectKey, type VideoCsvRow } from './exercise-videos-lib';

/** Commit fijado de namnq/workout-free-videos desde el que se calcularon los SHA-256 del CSV. */
export const WFV_REF = '7b91c30325d1bda37258eba8727815705d5c22ef';

/** Bucket R2 de producción donde se alojan los clips MP4 bajo la clave <slug>-<hash8>.mp4. */
export const R2_BUCKET = 'brazada-videos';

export type UploadTarget = {
  key: string;
  source: 'wfv' | 'custom';
  source_ref: string;
  sha256: string;
};

/** Construye la URL raw de GitHub para descargar un clip MP4 de workout-free-videos. */
export function wfvDownloadUrl(ref: string, sourceRef: string): string {
  return `https://raw.githubusercontent.com/namnq/workout-free-videos/${ref}/media/video/${sourceRef}.mp4`;
}

/** Verifica que el digest SHA-256 en hex de buf coincida con expected. */
export function verifySha256(buf: Uint8Array, expected: string): boolean {
  const actual = createHash('sha256').update(buf).digest('hex');
  return actual === expected.toLowerCase();
}

/** Deduplica filas del CSV por objeto destino en R2 y detecta conflictos de hash o fuente. */
export function uniqueUploadTargets(rows: VideoCsvRow[]): UploadTarget[] {
  const seen = new Map<string, UploadTarget>();
  for (const row of rows) {
    const key = videoObjectKey(row.slug, row.sha256);
    const existing = seen.get(key);
    if (existing) {
      if (
        existing.sha256 !== row.sha256 ||
        existing.source !== row.source ||
        existing.source_ref !== row.source_ref
      ) {
        throw new Error(
          `Conflicto para ${key}: (${existing.source}:${existing.source_ref}:${existing.sha256}) vs (${row.source}:${row.source_ref}:${row.sha256})`,
        );
      }
      continue;
    }
    seen.set(key, {
      key,
      source: row.source,
      source_ref: row.source_ref,
      sha256: row.sha256,
    });
  }
  return [...seen.values()];
}

export type SyncCliOptions = {
  dryRun: boolean;
  only?: string;
  dir: string;
};

/** Parsea los flags del CLI de sincronización. */
export function parseSyncArgs(argv: string[]): SyncCliOptions {
  let dryRun = false;
  let only: string | undefined;
  let dir = 'public/ex-video';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--only') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('Falta el valor para --only <slug>');
      only = val;
    } else if (arg === '--dir') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('Falta el valor para --dir <ruta>');
      dir = val;
    } else {
      throw new Error(`Argumento desconocido: ${arg}`);
    }
  }

  return { dryRun, only, dir };
}

function loadKnownCatalogIds(): Set<string> {
  const sql = readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(`migrations/${f}`, 'utf8'))
    .join('\n');

  const raw = execFileSync('sqlite3', ['-json', ':memory:'], {
    input: `${sql}\nSELECT id FROM exercises;\n`,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return new Set((JSON.parse(raw) as Array<{ id: string }>).map((r) => r.id));
}

async function main(): Promise<void> {
  const opts = parseSyncArgs(process.argv.slice(2));
  const knownIds = loadKnownCatalogIds();
  const csv = readFileSync('data/exercise-videos.csv', 'utf8');
  const allRows = parseExerciseVideosCsv(csv, knownIds);

  const selectedRows = opts.only ? allRows.filter((r) => r.slug === opts.only) : allRows;
  if (opts.only && selectedRows.length === 0) {
    throw new Error(`Ninguna fila en data/exercise-videos.csv tiene slug "${opts.only}"`);
  }

  const targets = uniqueUploadTargets(selectedRows);
  mkdirSync(opts.dir, { recursive: true });

  // Paso 1: asegurar presencia local (descargar wfv faltantes) y validar SHA-256 de todos antes de subir.
  let downloaded = 0;
  const localFiles: Array<{ target: UploadTarget; file: string }> = [];

  for (const target of targets) {
    const file = join(opts.dir, target.key);
    if (!existsSync(file)) {
      if (target.source === 'custom') {
        throw new Error(`Falta el archivo local custom: ${file} (source_ref=${target.source_ref})`);
      }
      const url = wfvDownloadUrl(WFV_REF, target.source_ref);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Error ${res.status} al descargar ${url}`);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (!verifySha256(buf, target.sha256)) {
        throw new Error(`SHA-256 no coincide al descargar ${url} (esperado ${target.sha256})`);
      }
      writeFileSync(file, buf);
      downloaded++;
    } else {
      const buf = readFileSync(file);
      if (!verifySha256(buf, target.sha256)) {
        throw new Error(`SHA-256 no coincide en archivo local ${file} (esperado ${target.sha256})`);
      }
    }
    localFiles.push({ target, file });
  }

  // Paso 2: subir a R2 (o reportar en --dry-run).
  let uploaded = 0;
  for (const { target, file } of localFiles) {
    if (opts.dryRun) {
      console.log(`[dry-run] ${R2_BUCKET}/${target.key} <- ${file}`);
      continue;
    }
    execFileSync(
      'npx',
      [
        'wrangler',
        'r2',
        'object',
        'put',
        `${R2_BUCKET}/${target.key}`,
        '--file',
        file,
        '--content-type',
        'video/mp4',
        '--remote',
      ],
      { stdio: 'inherit' },
    );
    uploaded++;
  }

  console.log(
    `Sincronización completa: ${targets.length} objetos verificados, ${downloaded} descargados, ${
      opts.dryRun ? '0 subidos (dry-run)' : `${uploaded} subidos a ${R2_BUCKET}`
    }.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
