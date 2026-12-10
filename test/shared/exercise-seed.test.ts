import { it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { buildExerciseSql, musclesEs } from '../../scripts/exercise-lib';
import { parseCsv } from '../../scripts/seed-lib';

const fedb = [
  { id: 'Rope_Jumping', name: 'Rope Jumping', category: 'cardio', primaryMuscles: ['quadriceps'], secondaryMuscles: ['calves'], images: ['Rope_Jumping/0.jpg', 'Rope_Jumping/1.jpg'] },
  { id: 'Barbell_Bench_Press_-_Medium_Grip', name: 'Bench', category: 'strength', primaryMuscles: ['chest'], secondaryMuscles: ['triceps', 'shoulders'], images: ['Barbell_Bench_Press_-_Medium_Grip/0.jpg'] },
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
  expect(sql).toContain(`UPDATE exercises SET name = 'Press de banca', place = 'gimnasio', images = '["/ex/Barbell_Bench_Press_-_Medium_Grip/0.jpg"]', source_ref = 'Barbell_Bench_Press_-_Medium_Grip' WHERE id = 'ex_press_banca';`);
  expect(sql).toContain(`INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images, source_ref) VALUES ('fx_Rope_Jumping', NULL, 'Salto con cuerda d''oro', '["cuádriceps","pantorrilla","cardio"]', 'casa', '["/ex/Rope_Jumping/0.jpg","/ex/Rope_Jumping/1.jpg"]', 'Rope_Jumping');`);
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
