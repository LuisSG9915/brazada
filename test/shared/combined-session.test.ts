import { describe, expect, it } from 'vitest';
import {
  groupCardioSessions,
  applyCombination,
  combineBudget,
  isBeginner,
  needsLowImpact,
  nextCardioLevel,
  placesFor,
  resolveCombine,
  strengthCatalog,
  type CardioSession,
} from '../../src/shared/combined-session';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import type { CatalogExercise, SuggestedWorkout } from '../../src/shared/workout-templates';

const ex = (id: string, place: string, muscle_groups = ['core']): CatalogExercise => ({
  id,
  name: id,
  place,
  muscle_groups,
  images: [`/ex/${id}/0.jpg`, `/ex/${id}/1.jpg`],
});
const CATALOG: CatalogExercise[] = [
  ex('fx_Rope_Jumping', 'casa', ['cardio']),
  ex('fx_Bicycling_Stationary', 'maquinas', ['cardio']),
  ex('fx_Elliptical_Trainer', 'maquinas', ['cardio']),
  ex('fx_Rowing_Stationary', 'maquinas', ['cardio']),
  ex('fx_Air_Bike', 'casa'),
  ex('fx_Butt_Lift_Bridge', 'casa'),
  ex('fx_Hip_Circles_prone', 'casa'),
  ex('fx_Inchworm', 'casa'),
  ex('fx_Bodyweight_Squat', 'casa'),
  ex('fx_Dead_Bug', 'casa'),
  ex('fx_Glute_Kickback', 'casa'),
  ex('fx_Band_Pull_Apart', 'ligas', ['hombro']),
  ex('ex_rot_externa', 'ligas', ['hombro']),
  ex('fx_Monster_Walk', 'ligas'),
];
const workout = (ids = ['a', 'b', 'c', 'd', 'e'], sets = 3): SuggestedWorkout => ({
  kind: 'gym',
  template_id: 't',
  title: 'Pesas',
  focus: 'fuerza',
  estimated_duration_min: 33,
  target_rpe: 6,
  rationale_es: 'x',
  gym_exercises: ids.map((id) => ({ exercise_id: id, name: id, images: [], sets, reps: 10, rir: 2, rest_s: 60 })),
});
const state = (pain: { region: string; level: number }[] = []) =>
  deriveReadinessAndConstraints({
    date: '2026-12-10',
    workouts28d: [],
    yesterdayGymMuscles: [],
    wellness: pain.length ? ({ pain_regions: JSON.stringify(pain) } as any) : null,
  });
const apply = (
  over: Partial<Parameters<typeof applyCombination>[1]> = {},
  w = workout(),
  pain: { region: string; level: number }[] = [],
) =>
  applyCombination(w, {
    combine: 'cuerda',
    durationMin: 45,
    ...state(pain),
    catalog: CATALOG,
    sessions: [],
    holdProgress: false,
    ...over,
  });
const session = (s: number, rounds: number, rpe: number | null = 6, duration_min = 45): CardioSession => ({
  exercise_id: 'fx_Rope_Jumping',
  duration_min,
  rpe,
  seconds: Array(rounds).fill(s),
});

it('combineBudget reparte el tiempo', () => {
  expect(combineBudget(29, 'cuerda')).toEqual({ warmupMin: 0, rounds: 0, strengthMin: 29 });
  expect(combineBudget(30, 'cuerda')).toEqual({ warmupMin: 5, rounds: 6, strengthMin: 19 });
  expect(combineBudget(45, 'cuerda')).toEqual({ warmupMin: 5, rounds: 8, strengthMin: 32 });
  expect(combineBudget(60, 'cuerda')).toEqual({ warmupMin: 7, rounds: 10, strengthMin: 43 });
  expect(combineBudget(45)).toEqual({ warmupMin: 5, rounds: 0, strengthMin: 40 });
});

it('resolveCombine: la petición manda, el plan solo aplica a su propia actividad', () => {
  const day = (activity: any) => ({ activity, minutes: 45, coach: false, combine: 'cuerda' as const });
  const r = (o: object) => resolveCombine({ plan: day('gimnasio'), targetKind: 'gym', coach: false, ...o });
  expect(r({})).toBe('cuerda');
  expect(r({ requested: 'ninguno' })).toBeUndefined();
  expect(r({ requested: 'sin_impacto' })).toBe('sin_impacto');
  expect(r({ plan: day('casa'), targetKind: 'casa' })).toBe('cuerda');
  expect(r({ plan: day('casa') })).toBeUndefined();
  expect(r({ plan: null })).toBeUndefined();
  expect(r({ coach: true, requested: 'cuerda' })).toBeUndefined();
  for (const targetKind of ['swim', 'walk', 'sport', 'rest'] as const)
    expect(r({ targetKind, requested: 'cuerda' })).toBeUndefined();
});

describe('nextCardioLevel', () => {
  const lvl = (sessions: CardioSession[], holdProgress = false) => nextCardioLevel({ sessions, holdProgress });
  it('sin historial empieza en 0', () => expect(lvl([])).toBe(0));
  it('sube con dos sesiones completas seguidas del mismo nivel', () => {
    expect(lvl([session(20, 8), session(20, 8)])).toBe(1);
    expect(lvl([session(20, 8)])).toBe(0);
    expect(lvl([session(25, 8), session(20, 8)])).toBe(1);
  });
  it('RPE desconocido o alto y progresión congelada mantienen', () => {
    expect(lvl([session(30, 8, null), session(30, 8)])).toBe(2);
    expect(lvl([session(30, 8, 8), session(30, 8)])).toBe(2);
    expect(lvl([session(30, 8), session(30, 8)], true)).toBe(2);
  });
  it('incompleta o RPE ≥ 9 baja, aun congelada', () => {
    expect(lvl([session(30, 7), session(30, 8)])).toBe(1);
    expect(lvl([session(30, 8, 9), session(30, 8)], true)).toBe(1);
    expect(lvl([{ ...session(30, 6), seconds: [30, 30, 30, 30, 30, 30, 10, 10] }])).toBe(1);
  });
  it('las rondas esperadas dependen de la duración de aquel entreno', () => {
    expect(lvl([session(30, 6, 6, 30), session(30, 6, 6, 30)])).toBe(3);
    expect(lvl([session(30, 6, 6, 20), session(30, 6, 6, 20)])).toBe(3);
  });
  it('con rondas recetadas no importa cuánto duró el entreno', () => {
    const s = (seconds: number, done: number, rounds: number, duration_min: number) => ({
      ...session(seconds, done, 6, duration_min),
      rounds,
    });
    expect(lvl([s(20, 8, 8, 62), s(20, 8, 8, 62)])).toBe(1);
    expect(lvl([s(30, 8, 8, 61)])).toBe(2);
    expect(lvl([s(30, 6, 10, 44), s(30, 10, 10, 60)])).toBe(1);
  });
  it('respeta tope y piso', () => {
    expect(lvl([session(40, 10, 5, 60), session(40, 10, 5, 60)])).toBe(4);
    expect(lvl([session(12, 2, 10)])).toBe(0);
  });
});

it('needsLowImpact: cualquier dolor de pierna gana; luego fatiga', () => {
  for (const r of ['rodilla', 'tobillo', 'pantorrilla'])
    for (const side of ['izq', 'der']) {
      const s = state([{ region: `${r}_${side}`, level: 1 }]);
      expect(needsLowImpact(s.readiness, { ...s.constraints, codes: ['descarga'] })).toBe('dolor_pierna');
    }
  const { readiness, constraints } = state();
  expect(needsLowImpact(readiness, constraints)).toBeNull();
  expect(needsLowImpact(readiness, { ...constraints, codes: ['hold_progress'] })).toBeNull();
  for (const c of [
    'solo_recuperacion',
    'acwr_alto',
    'descarga',
    'deuda_sueno',
    'recarga_carbs',
    'sugerir_descanso',
  ] as const) {
    expect(needsLowImpact(readiness, { ...constraints, codes: [c] })).toBe('fatiga');
  }
  expect(needsLowImpact(readiness, { ...constraints, volume_factor: 0.84 })).toBe('fatiga');
  expect(needsLowImpact(readiness, { ...constraints, rpe_max: 6 })).toBe('fatiga');
  const back = state([{ region: 'espalda_baja', level: 5 }]);
  expect(needsLowImpact(back.readiness, { ...back.constraints, volume_factor: 1, rpe_max: 9 })).toBe('dolor_espalda');
});

describe('applyCombination', () => {
  it('arma calentamiento, pesas y cuerda', () => {
    const w = apply();
    expect(w.combine).toBe('cuerda');
    expect(w.warmup_block!.duration_min).toBe(5);
    expect(w.warmup_block!.exercises.every((e) => e.images.length > 0)).toBe(true);
    expect(w.cardio_block).toMatchObject({
      exercise_id: 'fx_Rope_Jumping',
      rounds: 8,
      work_s: 20,
      rest_s: 40,
      duration_min: 8,
      level: 0,
      impact: true,
    });
    expect(w.gym_exercises!.some((e) => e.exercise_id === 'fx_Rope_Jumping')).toBe(false);
    expect(w.target_rpe).toBe(7);
    expect(w.estimated_duration_min).toBe(5 + 8 + 33);
  });
  it('con menos de 30 min, descanso o natación no toca nada', () => {
    const w = workout();
    expect(apply({ durationMin: 29 }, w)).toEqual(w);
    const rest = { ...w, kind: 'rest' as const };
    expect(apply({}, rest)).toEqual(rest);
  });
  it('sin combinar agrega solo el calentamiento', () => {
    const w = apply({ combine: undefined });
    expect(w.warmup_block).toBeDefined();
    expect(w.cardio_block).toBeUndefined();
    expect('combine' in w).toBe(false);
    expect(w.target_rpe).toBe(6);
  });
  it('sin catálogo no agrega bloques', () => {
    const w = apply({ catalog: [] });
    expect(w.warmup_block).toBeUndefined();
    expect(w.cardio_block).toBeUndefined();
    expect('combine' in w).toBe(false);
  });
  it('el calentamiento no repite ejercicios de las pesas', () => {
    const w = apply({}, workout(['fx_Inchworm', 'fx_Dead_Bug', 'c']));
    expect(w.warmup_block!.exercises.map((e) => e.exercise_id)).not.toEqual(expect.arrayContaining(['fx_Inchworm']));
    expect(w.warmup_block!.exercises.map((e) => e.exercise_id)).not.toEqual(expect.arrayContaining(['fx_Dead_Bug']));
  });
  it('recorta pesas al tiempo disponible con mínimo 3', () => {
    expect(apply({}, workout(['a', 'b', 'c', 'd', 'e', 'f'], 4)).gym_exercises!.map((e) => e.exercise_id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(apply({ durationMin: 30 }, workout(['a', 'b', 'c', 'd'], 5)).gym_exercises).toHaveLength(3);
  });
  it('dolor leve de pantorrilla quita el salto, la elíptica y la sentadilla', () => {
    const w = apply({ catalog: CATALOG.filter((e) => e.id !== 'fx_Bicycling_Stationary') }, workout(), [
      { region: 'pantorrilla_izq', level: 1 },
    ]);
    expect(w.cardio_block).toMatchObject({ exercise_id: 'fx_Air_Bike', impact: false, substitution: 'dolor_pierna' });
    const ids = w.warmup_block!.exercises.map((e) => e.exercise_id);
    expect(ids).not.toContain('fx_Bodyweight_Squat');
    expect(ids).not.toContain('fx_Inchworm');
  });
  it('en casa sin máquinas avisa que el sustituto no es cardio real', () => {
    const casa = { allowedPlaces: new Set(['casa']) };
    const w = apply(casa, workout(), [{ region: 'tobillo_der', level: 2 }]);
    expect(w.cardio_block!.exercise_id).toBe('fx_Air_Bike');
    expect(w.cardio_block!.notes).toContain('no es cardio real');
    expect(
      apply(casa, workout(), [
        { region: 'tobillo_der', level: 2 },
        { region: 'espalda_baja', level: 2 },
      ]).cardio_block!.exercise_id,
    ).toBe('fx_Butt_Lift_Bridge');
  });
  it('la fatiga usa bici en nivel 0 y el historial es por ejercicio', () => {
    const s = state();
    const w = apply({
      constraints: { ...s.constraints, codes: ['descarga'] },
      sessions: [{ ...session(40, 8), exercise_id: 'fx_Bicycling_Stationary' }],
    });
    expect(w.cardio_block).toMatchObject({ exercise_id: 'fx_Bicycling_Stationary', level: 0, substitution: 'fatiga' });
    const bici = [1, 2].map(() => ({ ...session(40, 8), exercise_id: 'fx_Bicycling_Stationary' }));
    expect(apply({ sessions: bici }).cardio_block!.level).toBe(0);
  });
  it('explica la subida', () => {
    const w = apply({ sessions: [session(20, 8), session(20, 8)] });
    expect(w.cardio_block).toMatchObject({ work_s: 25, rest_s: 35 });
    expect(w.cardio_block!.progression_note).toContain('25 s');
  });
  it('cardio sin impacto elegido no se marca como sustitución', () => {
    expect(apply({ combine: 'sin_impacto' }).cardio_block!.substitution).toBeUndefined();
  });
});

it('placesFor traduce el lugar elegido sin perfil', () => {
  expect(placesFor('cualquiera')).toBeUndefined();
  expect(placesFor('casa')).toEqual(new Set(['casa']));
  expect(placesFor('gimnasio')!.has('maquinas')).toBe(true);
  expect(placesFor('ligas')).toEqual(new Set(['casa', 'ligas']));
});

it('strengthCatalog quita saltos con dolor de pierna, espalda adolorida o fatiga, y nunca deja cardio', () => {
  const ex = (id: string, name: string, muscle: string) => ({
    id,
    name,
    muscle_groups: [muscle],
    place: 'casa',
    images: [],
  });
  const catalog = [
    ex('ex_burpees', 'Burpees', 'cuádriceps'),
    ex('fx_Star_Jump', 'Salto de estrella', 'cuádriceps'),
    ex('ex_plancha', 'Plancha', 'core'),
    ex('fx_Rope_Jumping', 'Salto con cuerda', 'cardio'),
  ];
  const ids = (s: ReturnType<typeof state>, codes = s.constraints.codes) =>
    strengthCatalog(catalog, s.readiness, { ...s.constraints, codes }).map((e) => e.id);
  expect(ids(state())).toEqual(['ex_burpees', 'fx_Star_Jump', 'ex_plancha']);
  expect(ids(state([{ region: 'tobillo_izq', level: 1 }]))).toEqual(['ex_plancha']);
  expect(ids(state([{ region: 'espalda_baja', level: 5 }]))).toEqual(['ex_plancha']);
  expect(ids(state(), ['descarga'])).toEqual(['ex_plancha']);
});

it('principiante: menos de 8 entrenos de pesas en 28 días, sin contar alberca', () => {
  const gym = (n: number) => Array.from({ length: n }, () => ({ kind: 'gym' }));
  expect(isBeginner([])).toBe(true);
  expect(isBeginner([...gym(7), { kind: 'swim' }, { kind: 'swim' }])).toBe(true);
  expect(isBeginner(gym(8))).toBe(false);
});

it('las pesas nunca llevan estiramientos, ni ejercicios de experto si es principiante', () => {
  const { readiness, constraints } = state();
  const catalog = [
    ex('fx_Childs_Pose', 'casa'),
    ex('fx_Front_Barbell_Squat', 'barra', ['cuádriceps']),
    ex('fx_Dead_Bug', 'casa'),
  ];
  expect(strengthCatalog(catalog, readiness, constraints).map((e) => e.id)).toEqual([
    'fx_Front_Barbell_Squat',
    'fx_Dead_Bug',
  ]);
  expect(strengthCatalog(catalog, readiness, constraints, true).map((e) => e.id)).toEqual(['fx_Dead_Bug']);
});

it('20 minutos seguidos de caminadora no son un intervalo', () => {
  const row = (workout_id: string, duration_s: number) => ({
    workout_id,
    exercise_id: 'fx_Bicycling_Stationary',
    duration_s,
    duration_min: 40,
    rpe: 5,
    rounds: null,
  });
  expect(groupCardioSessions([row('a', 1200), row('c', 60), row('b', 30), row('b', 40)])).toEqual([
    expect.objectContaining({ seconds: [30, 40] }),
  ]);
});

it('pidió cuerda y no tiene: cardio sin impacto, y dice por qué', () => {
  const catalog = CATALOG.filter((e) => e.id !== 'fx_Rope_Jumping' && e.place === 'casa');
  expect(apply({ catalog }).cardio_block).toMatchObject({
    exercise_id: 'fx_Air_Bike',
    impact: false,
    substitution: 'sin_cuerda',
  });
});
