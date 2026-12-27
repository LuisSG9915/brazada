import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { it, expect } from 'vitest';
import { strengthCatalog } from '../../src/shared/combined-session';
import { swapExercise, swapOptions, type SwapContext } from '../../src/shared/exercise-swap';
import { isTimedExercise } from '../../src/shared/progression';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import {
  GYM_TEMPLATES,
  type CatalogExercise,
  type SuggestedGymExercise,
  type SuggestedWorkout,
} from '../../src/shared/workout-templates';

/** El catálogo real, tal como lo dejan las migraciones. */
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = OFF');
db.exec(
  'CREATE TABLE exercises (id TEXT PRIMARY KEY, owner_user_id TEXT, name TEXT, muscle_groups TEXT, place TEXT, images TEXT, source_ref TEXT)',
);
for (const f of readdirSync('migrations')
  .filter((x) => /_(seed_exercises|exercise_images|training_profiles|exercises_2|exercise_names)\.sql$/.test(x))
  .sort()) {
  db.exec(
    readFileSync(`migrations/${f}`, 'utf8')
      .split('\n')
      .filter((l) => /^(INSERT INTO|UPDATE) exercises /.test(l))
      .join('\n'),
  );
}
const rows = (
  db.prepare('SELECT id, name, muscle_groups, place, images FROM exercises').all() as Record<string, string | null>[]
).map((r): CatalogExercise => ({
  id: r.id!,
  name: r.name!,
  muscle_groups: JSON.parse(r.muscle_groups!),
  place: r.place,
  images: JSON.parse(r.images ?? '[]'),
}));

const state = deriveReadinessAndConstraints({
  date: '2026-12-24',
  wellness: null,
  workouts28d: [],
  yesterdayGymMuscles: [],
});
const ctx = (over: Partial<SwapContext> = {}): SwapContext => ({
  catalog: strengthCatalog(rows, state.readiness, state.constraints),
  constraints: state.constraints,
  known: new Set(),
  ...over,
});
const gym = (id: string, over: Partial<SuggestedGymExercise> = {}): SuggestedGymExercise => ({
  exercise_id: id,
  name: rows.find((r) => r.id === id)!.name,
  images: [],
  sets: 3,
  reps: 10,
  rir: 2,
  rest_s: 90,
  weight_kg: 40,
  notes: 'nota',
  ...over,
});
const routine = (...list: SuggestedGymExercise[]) =>
  ({ kind: 'gym', title: 'x', gym_exercises: list }) as unknown as SuggestedWorkout;
const place = (id: string) => rows.find((r) => r.id === id)!.place;
const ids = (cur: SuggestedGymExercise, c = ctx(), w = routine(cur)) =>
  swapOptions(cur, w, c).map((o) => o.exercise_id);

it('propone lo mismo con otro equipo y conserva la dosis, no el peso', () => {
  const [first] = swapOptions(gym('ex_press_banca'), routine(gym('ex_press_banca')), ctx());
  expect(first).toMatchObject({ sets: 3, reps: 10, rir: 2, rest_s: 90, swapped_from: 'ex_press_banca' });
  expect(place(first!.exercise_id)).not.toBe('barra');
  expect(first!.weight_kg).toBeUndefined();
  expect(first!.notes).toBeUndefined();
});

it('un jalón se cambia por otro tirón y una prensa por otra pierna', () => {
  expect(rows.find((r) => r.id === ids(gym('ex_jalon_pecho'))[0])!.muscle_groups[0]).toBe('espalda');
  for (const id of ids(gym('ex_prensa')))
    expect(rows.find((r) => r.id === id)!.muscle_groups.join()).toMatch(/cuádriceps|glúteo/);
});

it('respeta el equipo, lo que ya está en la rutina y las molestias de hoy', () => {
  const cur = gym('ex_press_banca');
  const home = ids(cur, ctx({ allowedPlaces: new Set(['casa', 'mancuernas']) }));
  expect(home.length).toBeGreaterThan(0);
  for (const id of home) expect(['casa', 'mancuernas']).toContain(place(id) ?? 'casa');
  const top = ids(cur)[0]!;
  expect(ids(cur, ctx(), routine(cur, gym(top)))).not.toContain(top);
  expect(
    ids(
      cur,
      ctx({ constraints: { ...state.constraints, codes: ['sin_empuje_hombro'] } as SwapContext['constraints'] }),
    ).filter((id) => rows.find((r) => r.id === id)!.muscle_groups.includes('pecho')),
  ).toEqual([]);
});

it('segundos por segundos y repeticiones por repeticiones', () => {
  const plank = ids(gym('ex_plancha', { reps: 40 }));
  expect(plank.length).toBeGreaterThan(0);
  for (const id of plank) expect(isTimedExercise(rows.find((r) => r.id === id)!)).toBe(true);
});

it('lo ya cambiado ofrece primero el de la rutina, y al elegirlo deja de ser un cambio', () => {
  const now = gym('fx_Dumbbell_Bench_Press', { swapped_from: 'ex_press_banca' });
  const [first] = swapOptions(now, routine(now), ctx());
  expect(first!.exercise_id).toBe('ex_press_banca');
  expect(first!.swapped_from).toBeUndefined();
});

it('no llena la lista con el mismo equipo ni ofrece balísticos por ejercicios controlados', () => {
  const places = ids(gym('ex_jalon_pecho')).map(place);
  for (const p of new Set(places)) expect(places.filter((x) => x === p).length).toBeLessThanOrEqual(2);
  expect(ids(gym('ex_hip_thrust'))).not.toContain('ex_kettlebell_swing');
});

it('todos los ejercicios de las rutinas tienen al menos un sustituto con el gimnasio completo', () => {
  const all = new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((s) => s.candidates)));
  const c = ctx();
  const alone = [...all].filter((id) => c.catalog.some((e) => e.id === id) && ids(gym(id), c).length === 0);
  expect(alone).toEqual([]);
});

it('con series hechas, el original se queda con ellas y el nuevo toma las que faltan', () => {
  const [a, b, x] = [gym('ex_press_banca'), gym('ex_prensa'), gym('fx_Dumbbell_Bench_Press')];
  const shape = (w: SuggestedWorkout) => w.gym_exercises!.map((e) => [e.exercise_id, e.sets]);
  expect(shape(swapExercise(routine(a, b), 0, 1, x))).toEqual([
    ['ex_press_banca', 1],
    ['fx_Dumbbell_Bench_Press', 2],
    ['ex_prensa', 3],
  ]);
  expect(shape(swapExercise(routine(a, b), 1, 0, x))).toEqual([
    ['ex_press_banca', 3],
    ['fx_Dumbbell_Bench_Press', 3],
  ]);
  expect(shape(swapExercise(routine(a, b), 0, 3, x))).toEqual([
    ['ex_press_banca', 3],
    ['ex_prensa', 3],
  ]);
});
