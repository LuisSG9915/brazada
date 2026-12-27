import { parseCsv } from './seed-lib';

export type FedbExercise = {
  id: string;
  name: string;
  category: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  images: string[];
  level?: string;
};

export const PLACES = ['casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const;

const MUSCLE_ES: Record<string, string> = {
  abdominals: 'core',
  abductors: 'abductores',
  adductors: 'aductores',
  biceps: 'bíceps',
  calves: 'pantorrilla',
  chest: 'pecho',
  forearms: 'antebrazo',
  glutes: 'glúteo',
  hamstrings: 'femoral',
  lats: 'espalda',
  'lower back': 'espalda baja',
  'middle back': 'espalda',
  neck: 'cuello',
  quadriceps: 'cuádriceps',
  shoulders: 'hombro',
  traps: 'trapecio',
  triceps: 'tríceps',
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
      lines.push(
        `UPDATE exercises SET name = ${q(r.name_es)}, place = ${q(r.place)}, images = ${json(images)}, source_ref = ${q(e.id)} WHERE id = ${q(r.id)};`,
      );
    } else {
      lines.push(
        `INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images, source_ref) VALUES (${q(`fx_${e.id}`)}, NULL, ${q(r.name_es)}, ${json(musclesEs(e))}, ${q(r.place)}, ${json(images)}, ${q(e.id)});`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

/** Lugares vigentes desde la migración 0011, que reemplazó a `gimnasio`. */
export const PLACES_2 = ['casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'barra', 'maquinas', 'poleas'] as const;
const LEVEL_ES: Record<string, string> = { beginner: 'principiante', intermediate: 'intermedio', expert: 'experto' };
const LEVELS = Object.values(LEVEL_ES);
const AVOID = { hombro: 'AVOID_SHOULDER', rodilla: 'AVOID_KNEE', espalda: 'AVOID_BACK', salto: 'AVOID_JUMP' } as const;

type NewExercise = {
  id: string;
  name: string;
  place: string;
  mobility: boolean;
  level: string;
  avoid: string[];
  source: FedbExercise;
};

function readMap2(mapCsv: string, fedb: FedbExercise[]): NewExercise[] {
  const byId = new Map(fedb.map((e) => [e.id, e]));
  const names = new Set<string>();
  return parseCsv(mapCsv).map((r) => {
    const source = byId.get(r.fedb_id);
    if (!source) throw new Error(`fedb_id inexistente: ${r.fedb_id}`);
    if (names.has(r.name_es)) throw new Error(`nombre repetido: ${r.name_es}`);
    names.add(r.name_es);
    if (!(PLACES_2 as readonly string[]).includes(r.place)) throw new Error(`lugar inválido: ${r.place}`);
    if (r.tipo && r.tipo !== 'movilidad') throw new Error(`tipo inválido: ${r.tipo}`);
    const level = r.nivel || LEVEL_ES[source.level ?? ''];
    if (!LEVELS.includes(level)) throw new Error(`nivel inválido: ${r.nivel || source.level} (${r.fedb_id})`);
    if (!r.evita) throw new Error(`evita vacío: ${r.fedb_id}`);
    const avoid = r.evita === '-' ? [] : r.evita.split('|');
    for (const a of avoid) if (!(a in AVOID)) throw new Error(`evita inválido: ${a}`);
    return {
      id: `fx_${source.id}`,
      name: r.name_es,
      place: r.place,
      mobility: r.tipo === 'movilidad',
      level,
      avoid,
      source,
    };
  });
}

/** Migración 0054: solo ejercicios nuevos, sin tocar los existentes. */
export function buildExerciseSql2(mapCsv: string, fedb: FedbExercise[]): string {
  return (
    [
      '-- Generado por scripts/build-exercises.ts desde data/exercise-map-2.csv y free-exercise-db (dominio público).',
      ...readMap2(mapCsv, fedb).map(
        (x) =>
          `INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images, source_ref) VALUES (${q(x.id)}, NULL, ${q(x.name)}, ${json(musclesEs(x.source))}, ${q(x.place)}, ${json(x.source.images.map((p) => `/ex/${p}`))}, ${q(x.source.id)});`,
      ),
    ].join('\n') + '\n'
  );
}

/** Módulo con nivel, movilidad y contraindicaciones por id, compartido por el worker y la app. */
export function buildExerciseMeta(mapCsv: string, levelCsv: string, fedb: FedbExercise[]): string {
  const added = readMap2(mapCsv, fedb);
  const levels = new Map<string, string>();
  for (const [id, level] of [...parseCsv(levelCsv).map((r) => [r.id, r.nivel]), ...added.map((x) => [x.id, x.level])]) {
    if (!LEVELS.includes(level)) throw new Error(`nivel inválido: ${level} (${id})`);
    if (levels.has(id)) throw new Error(`id repetido: ${id}`);
    levels.set(id, level);
  }
  const list = (ids: string[]) => ids.map((id) => `  ${q(id)},\n`).join('');
  return `// Generado por scripts/build-exercises.ts desde data/exercise-map-2.csv y data/exercise-level.csv. No editar a mano.

export type Level = 'principiante' | 'intermedio' | 'experto';

const LEVEL: Record<string, Level> = {
${[...levels].map(([id, level]) => `  ${q(id)}: '${level}',\n`).join('')}};

/** Nivel de un ejercicio del catálogo; null en los propios. */
export const levelOf = (id: string): Level | null => (Object.hasOwn(LEVEL, id) ? LEVEL[id] : null);

const MOBILITY: ReadonlySet<string> = new Set([
${list(added.filter((x) => x.mobility).map((x) => x.id))}]);

/** Estiramiento o movilidad: no cuenta como fuerza. */
export const isMobility = (id: string): boolean => MOBILITY.has(id);
${Object.entries(AVOID)
  .map(
    ([k, name]) => `
/** Ejercicios que no convienen por ${k}. */
export const ${name}: ReadonlySet<string> = new Set([
${list(added.filter((x) => x.avoid.includes(k)).map((x) => x.id))}]);
`,
  )
  .join('')}`;
}
