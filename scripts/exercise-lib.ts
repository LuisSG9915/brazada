import { parseCsv } from './seed-lib';

export type FedbExercise = {
  id: string; name: string; category: string; primaryMuscles: string[]; secondaryMuscles: string[]; images: string[];
};

export const PLACES = ['casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const;

const MUSCLE_ES: Record<string, string> = {
  abdominals: 'core', abductors: 'abductores', adductors: 'aductores', biceps: 'bíceps', calves: 'pantorrilla',
  chest: 'pecho', forearms: 'antebrazo', glutes: 'glúteo', hamstrings: 'femoral', lats: 'espalda',
  'lower back': 'espalda baja', 'middle back': 'espalda', neck: 'cuello', quadriceps: 'cuádriceps',
  shoulders: 'hombro', traps: 'trapecio', triceps: 'tríceps',
};

export function musclesEs(e: FedbExercise): string[] {
  const out = [...e.primaryMuscles, ...e.secondaryMuscles].map((m) => MUSCLE_ES[m] ?? m);
  if (e.category === 'cardio') out.push('cardio');
  return [...new Set(out)];
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const json = (v: unknown) => q(JSON.stringify(v));

/** Migración: columnas nuevas, ejercicios existentes (ex_*) con imágenes y nuevos (fx_*) desde free-exercise-db. */
export function buildExerciseSql(mapCsv: string, fedb: FedbExercise[]): string {
  const byId = new Map(fedb.map((e) => [e.id, e]));
  const lines = [
    '-- Generado por scripts/build-exercises.ts desde data/exercise-map.csv y free-exercise-db (dominio público).',
    'ALTER TABLE exercises ADD COLUMN place TEXT;',
    'ALTER TABLE exercises ADD COLUMN images TEXT;',
    'ALTER TABLE exercises ADD COLUMN source_ref TEXT;',
    "UPDATE exercises SET place = 'casa' WHERE id IN ('ex_bird_dog', 'ex_burpees');",
    "UPDATE exercises SET place = 'ligas' WHERE id = 'ex_ligas_streamline';",
  ];
  for (const r of parseCsv(mapCsv)) {
    const e = byId.get(r.fedb_id);
    if (!e) throw new Error(`fedb_id inexistente: ${r.fedb_id}`);
    if (!(PLACES as readonly string[]).includes(r.place)) throw new Error(`lugar inválido: ${r.place}`);
    const images = e.images.map((p) => `/ex/${p}`);
    if (r.id) {
      lines.push(`UPDATE exercises SET name = ${q(r.name_es)}, place = ${q(r.place)}, images = ${json(images)}, source_ref = ${q(e.id)} WHERE id = ${q(r.id)};`);
    } else {
      lines.push(
        `INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images, source_ref) VALUES (${q(`fx_${e.id}`)}, NULL, ${q(r.name_es)}, ${json(musclesEs(e))}, ${q(r.place)}, ${json(images)}, ${q(e.id)});`,
      );
    }
  }
  return lines.join('\n') + '\n';
}
