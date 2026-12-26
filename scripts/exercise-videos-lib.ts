import { parseCsv } from './seed-lib';

export type VideoCsvRow = {
  exercise_id: string;
  slug: string;
  source: 'wfv' | 'custom';
  source_ref: string;
  sha256: string;
  duration_s: number;
  hold_at_s?: number;
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const SOURCES = new Set(['wfv', 'custom']);

/** Nombre de objeto en R2 / ruta pública con hash corto de 8 chars. */
export const videoObjectKey = (slug: string, sha256: string): string =>
  `${slug}-${sha256.slice(0, 8)}.mp4`;

/** Parsea y valida data/exercise-videos.csv contra el catálogo conocido de ejercicios. */
export const parseExerciseVideosCsv = (csv: string, knownIds: ReadonlySet<string>): VideoCsvRow[] => {
  if (!csv.trim()) return [];
  const seen = new Set<string>();
  return parseCsv(csv).map((r, i) => {
    const id = r.exercise_id;
    if (!id || !knownIds.has(id)) {
      throw new Error(`exercise_id desconocido o vacío (fila ${i + 2}): "${id ?? ''}"`);
    }
    if (seen.has(id)) throw new Error(`exercise_id duplicado: ${id}`);
    seen.add(id);

    if (!r.slug || !SLUG_RE.test(r.slug)) throw new Error(`slug inválido para ${id}: "${r.slug ?? ''}"`);
    if (!SOURCES.has(r.source)) throw new Error(`source inválido para ${id}: "${r.source}"`);
    if (!r.sha256 || !SHA256_RE.test(r.sha256)) throw new Error(`sha256 inválido para ${id}: "${r.sha256 ?? ''}"`);

    if (!r.duration_s || !r.duration_s.trim()) throw new Error(`duration_s inválido para ${id}: "${r.duration_s ?? ''}"`);
    const duration_s = Number(r.duration_s);
    if (!Number.isFinite(duration_s) || duration_s <= 0) {
      throw new Error(`duration_s inválido para ${id}: "${r.duration_s}"`);
    }

    const row: VideoCsvRow = {
      exercise_id: id,
      slug: r.slug,
      source: r.source as 'wfv' | 'custom',
      source_ref: r.source_ref ?? '',
      sha256: r.sha256,
      duration_s,
    };

    if (r.hold_at_s !== undefined && r.hold_at_s !== '') {
      const hold_at_s = Number(r.hold_at_s);
      if (!r.hold_at_s.trim() || !Number.isFinite(hold_at_s) || hold_at_s < 0 || hold_at_s >= duration_s) {
        throw new Error(`hold_at_s inválido para ${id}: "${r.hold_at_s}" (duration_s=${duration_s})`);
      }
      row.hold_at_s = hold_at_s;
    }

    return row;
  });
};

const q = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** Genera el módulo TypeScript src/shared/exercise-videos.ts ordenado por exercise_id. */
export const buildExerciseVideosModule = (rows: VideoCsvRow[]): string => {
  const sorted = [...rows].sort((a, b) =>
    a.exercise_id < b.exercise_id ? -1 : a.exercise_id > b.exercise_id ? 1 : 0,
  );
  const entries = sorted.map((r) => {
    const url = `/ex-video/${videoObjectKey(r.slug, r.sha256)}`;
    const fields = [
      `slug: ${q(r.slug)}`,
      `url: ${q(url)}`,
      `duration_s: ${r.duration_s}`,
      `source: ${q(r.source)}`,
    ];
    if (r.hold_at_s !== undefined) fields.push(`hold_at_s: ${r.hold_at_s}`);
    return `  ${q(r.exercise_id)}: { ${fields.join(', ')} },`;
  });

  return `// Generado por scripts/build-exercise-videos.ts desde data/exercise-videos.csv. No editar a mano.

export type ExerciseVideoSource = 'wfv' | 'custom';

export type ExerciseVideo = {
  slug: string;
  url: string;
  duration_s: number;
  source: ExerciseVideoSource;
  hold_at_s?: number;
};

export const EXERCISE_VIDEOS: Record<string, ExerciseVideo> = {
${entries.join('\n')}
};

export const VIDEO_URLS: ReadonlySet<string> = new Set(
  Object.values(EXERCISE_VIDEOS).map((v) => v.url),
);

/** Metadatos del video de demostración para un ejercicio del catálogo, o undefined si no tiene. */
export const videoOf = (id: string): ExerciseVideo | undefined =>
  Object.hasOwn(EXERCISE_VIDEOS, id) ? EXERCISE_VIDEOS[id] : undefined;
`;
};
