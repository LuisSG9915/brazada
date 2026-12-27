import { it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { buildExerciseMeta, buildExerciseSql, buildExerciseSql2, musclesEs } from '../../scripts/exercise-lib';
import { parseCsv } from '../../scripts/seed-lib';
import { isMobility, levelOf } from '../../src/shared/exercise-meta';

const fedb = [
  {
    id: 'Rope_Jumping',
    name: 'Rope Jumping',
    category: 'cardio',
    primaryMuscles: ['quadriceps'],
    secondaryMuscles: ['calves'],
    images: ['Rope_Jumping/0.jpg', 'Rope_Jumping/1.jpg'],
  },
  {
    id: 'Barbell_Bench_Press_-_Medium_Grip',
    name: 'Bench',
    category: 'strength',
    primaryMuscles: ['chest'],
    secondaryMuscles: ['triceps', 'shoulders'],
    images: ['Barbell_Bench_Press_-_Medium_Grip/0.jpg'],
  },
];
const map = `fedb_id,id,name_es,place
Barbell_Bench_Press_-_Medium_Grip,ex_press_banca,Press de banca,gimnasio
Rope_Jumping,,Salto con cuerda d'oro,casa`;

it('musclesEs traduce y quita duplicados; cardio se agrega por categoría', () => {
  expect(musclesEs(fedb[0] as any)).toEqual(['cuádriceps', 'pantorrilla', 'cardio']);
  expect(musclesEs(fedb[1] as any)).toEqual(['pecho', 'tríceps', 'hombro']);
});

it('genera ALTER, UPDATE para ex_* existentes e INSERT para nuevos con imágenes /ex/…', () => {
  const sql = buildExerciseSql(map, fedb as any);
  expect(sql).toMatch(/ALTER TABLE exercises ADD COLUMN place TEXT;/);
  expect(sql).toMatch(/ALTER TABLE exercises ADD COLUMN images TEXT;/);
  expect(sql).toContain(
    `UPDATE exercises SET name = 'Press de banca', place = 'gimnasio', images = '["/ex/Barbell_Bench_Press_-_Medium_Grip/0.jpg"]', source_ref = 'Barbell_Bench_Press_-_Medium_Grip' WHERE id = 'ex_press_banca';`,
  );
  expect(sql).toContain(
    `INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images, source_ref) VALUES ('fx_Rope_Jumping', NULL, 'Salto con cuerda d''oro', '["cuádriceps","pantorrilla","cardio"]', 'casa', '["/ex/Rope_Jumping/0.jpg","/ex/Rope_Jumping/1.jpg"]', 'Rope_Jumping');`,
  );
});

it('id de free-exercise-db inexistente → error', () => {
  expect(() => buildExerciseSql('fedb_id,id,name_es,place\nNo_Existe,,X,casa', fedb as any)).toThrow(/No_Existe/);
});

it('lugar inválido → error', () => {
  expect(() => buildExerciseSql('fedb_id,id,name_es,place\nRope_Jumping,,X,playa', fedb as any)).toThrow(/playa/);
});

it('cada imagen referenciada por la migración existe en public/ex', () => {
  const sql = readFileSync('migrations/0006_exercise_images.sql', 'utf8');
  const paths = [...sql.matchAll(/"(\/ex\/[^"]+\.jpg)"/g)].map((m) => m[1]);
  expect(paths.length).toBeGreaterThan(250);
  const missing = paths.filter((p) => !existsSync(`public${p}`));
  expect(missing).toEqual([]);
});

it('la lista curada tiene al menos 150 ejercicios', () => {
  expect(parseCsv(readFileSync('data/exercise-map.csv', 'utf8')).length).toBeGreaterThanOrEqual(150);
});

const HEAD2 = 'fedb_id,name_es,place,tipo,nivel,evita\n';
const fedb2 = fedb.map((e) => ({ ...e, level: 'beginner' })) as any;

it('la segunda carga solo agrega filas y valida cada columna', () => {
  const sql = buildExerciseSql2(`${HEAD2}Rope_Jumping,Cuerda,casa,,,salto|rodilla`, fedb2);
  expect(sql).toContain("VALUES ('fx_Rope_Jumping', NULL, 'Cuerda'");
  expect(sql).not.toMatch(/UPDATE|ALTER|DELETE/);
  const bad: [string, RegExp][] = [
    ['No_Existe,X,casa,,,-', /No_Existe/],
    ['Rope_Jumping,X,gimnasio,,,-', /gimnasio/],
    ['Rope_Jumping,X,casa,,maestro,-', /maestro/],
    ['Rope_Jumping,X,casa,,,', /evita vacío/],
    ['Rope_Jumping,X,casa,,,codo', /codo/],
    ['Rope_Jumping,X,casa,,,-\nBarbell_Bench_Press_-_Medium_Grip,X,casa,,,-', /nombre repetido/],
  ];
  for (const [row, error] of bad) expect(() => buildExerciseSql2(HEAD2 + row, fedb2), row).toThrow(error);
  expect(() =>
    buildExerciseMeta(`${HEAD2}Rope_Jumping,X,casa,,,-`, 'id,nivel\nfx_Rope_Jumping,experto', fedb2),
  ).toThrow(/id repetido/);
});

const inserts = (sql: string) =>
  [...sql.matchAll(/INSERT INTO exercises \([^)]*\) VALUES \('([^']+)', NULL, '((?:[^']|'')+)'/g)].map((m) => ({
    id: m[1],
    name: m[2],
  }));

it('las migraciones no repiten ids ni nombres, y todo ejercicio tiene nivel', () => {
  const files = readdirSync('migrations')
    .sort()
    .map((f) => readFileSync(`migrations/${f}`, 'utf8'));
  const names = new Map<string, string>();
  for (const sql of files) {
    for (const x of inserts(sql)) {
      expect(names.has(x.id), x.id).toBe(false);
      names.set(x.id, x.name);
    }
    for (const m of sql.matchAll(/UPDATE exercises SET name = '((?:[^']|'')+)'.* WHERE id = '([^']+)'/g))
      names.set(m[2], m[1]);
  }
  expect(names.size).toBe(308);
  expect(new Set(names.values()).size).toBe(308);
  expect([...names.keys()].filter((id) => levelOf(id) == null)).toEqual([]);
});

it('los 147 nuevos traen dos fotos que existen y un lugar vigente', () => {
  const sql = readFileSync('migrations/0054_exercises_2.sql', 'utf8');
  expect(inserts(sql)).toHaveLength(147);
  expect(inserts(sql).filter((x) => isMobility(x.id))).toHaveLength(40);
  expect(sql).not.toContain("'gimnasio'");
  const paths = [...sql.matchAll(/"(\/ex\/[^"]+\.jpg)"/g)].map((m) => m[1]);
  expect(paths).toHaveLength(294);
  expect(paths.filter((p) => !existsSync(`public${p}`))).toEqual([]);
});
