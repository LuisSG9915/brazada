import { describe, expect, it } from 'vitest';
import { tomorrowNote } from '../../src/shared/day-builders';
import type { GymSession } from '../../src/shared/gym-progression';
import { muscleOf } from '../../src/shared/muscle-group';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { recentLoad } from '../../src/shared/recent-load';
import { easeUpperBody, shoulderCare } from '../../src/shared/shoulder-care';
import {
  buildDeterministicSuggestion,
  filterGymTemplates,
  isExerciseAllowed,
  type ShoulderCare,
} from '../../src/shared/workout-templates';
import { seededCatalog } from '../helpers/catalog';
import { daysFrom, logWorkout } from '../helpers/weeks';

const catalog = seededCatalog();
const byId = new Map(catalog.map((e) => [e.id, e]));
const day = (level = 0) =>
  deriveReadinessAndConstraints({
    date: '2026-12-01',
    workouts28d: [],
    yesterdayGymMuscles: [],
    wellness: { sleep_h: 8, pain_regions: JSON.stringify([{ region: 'hombro_der', level }]) } as never,
  });
const allowed = (id: string, care: ShoulderCare) =>
  isExerciseAllowed(byId.get(id)!, day().constraints, 'cualquiera', true, undefined, care);

describe('cuánto cuidar el hombro la víspera de nadar', () => {
  const care = (o: Partial<Parameters<typeof shoulderCare>[0]> = {}) =>
    shoulderCare({ swimsTomorrow: true, upperSets: 0, codes: [], ...o });
  it('según lo hecho en la semana, el dolor y la carga', () => {
    expect(care({ swimsTomorrow: false, upperSets: 20 })).toBeUndefined();
    expect(care({ upperSets: 7 })).toBe('ligero');
    expect(care({ upperSets: 8 })).toBe('completo');
    expect(care({ codes: day(2).constraints.codes })).toBe('completo');
    expect(care({ codes: ['prehab_hombro'] })).toBe('completo');
  });
});

it('ligero deja pecho y espalda, sin nada por encima de la cabeza ni fondos', () => {
  for (const id of [
    'ex_press_banca',
    'ex_lagartijas',
    'ex_remo_mancuerna',
    'ex_jalon_pecho',
    'ex_rot_externa',
    'ex_sentadilla',
  ])
    expect(allowed(id, 'ligero'), id).toBe(true);
  const risky = /press (militar|de hombro|arnold)|sobre la cabeza|fondos|parada de manos|thruster|turco|azote/i;
  expect(catalog.filter((e) => risky.test(e.name) && allowed(e.id, 'ligero')).map((e) => e.name)).toEqual([]);
  for (const id of ['ex_press_banca', 'ex_remo_mancuerna']) expect(allowed(id, 'completo'), id).toBe(false);
});

it('ligero tampoco arma un día solo de empuje o de tracción', () => {
  const ids = filterGymTemplates(
    day().constraints,
    { mode: 'gym', duration_min: 60, goal: 'mantener', protectShoulders: 'ligero' },
    catalog,
  ).map((o) => o.template.id);
  expect(ids).toContain('gym_fullbody_nadador');
  expect(ids).not.toContain('gym_empuje_tren_sup');
  expect(ids).not.toContain('gym_traccion_espalda');
});

it('easeUpperBody: dos series con reserva en pecho y espalda; pierna y cuidado del hombro siguen igual', () => {
  const ex = (exercise_id: string) => ({
    exercise_id,
    name: exercise_id,
    images: [],
    sets: 4,
    reps: 10,
    rir: 1,
    rest_s: 90,
  });
  const w = {
    kind: 'gym',
    gym_exercises: ['ex_press_banca', 'ex_remo_barra', 'ex_sentadilla', 'ex_rot_externa'].map(ex),
  };
  const out = easeUpperBody(w as never, 'ligero', byId, 60);
  expect(out.gym_exercises!.map((e) => [e.sets, e.rir])).toEqual([
    [2, 3],
    [2, 3],
    [4, 1],
    [4, 1],
  ]);
  expect(easeUpperBody(w as never, 'completo', byId, 60)).toBe(w as never);
  expect(easeUpperBody(w as never, undefined, byId, 60)).toBe(w as never);
});

it('el aviso no dice «mejor piernas y core» si la rutina trae pecho o espalda', () => {
  const swim = { activity: 'natacion' as const, minutes: 60, coach: false };
  expect(tomorrowNote(swim, 'gimnasio')).toBe('Mañana nadas: hoy mejor piernas y core.');
  expect(tomorrowNote(swim, 'gimnasio', true)).toBe(
    'Mañana nadas: hoy pecho y espalda van con pocas series y sin llegar al límite.',
  );
});

it('pesas y natación alternadas, cuatro semanas: pecho y espalda salen cada semana, y al llegar a 8 series descansan', () => {
  const sessions = new Map<string, GymSession[]>();
  const log: { date: string; care: ShoulderCare; muscles: Set<string | null> }[] = [];
  for (const date of daysFrom('2026-12-01', 14, 2)) {
    const recent = recentLoad(sessions, catalog, date);
    const care = shoulderCare({ swimsTomorrow: true, upperSets: recent.upperSets, codes: [] })!;
    const w = easeUpperBody(
      buildDeterministicSuggestion({
        date,
        ...day(),
        prefs: { mode: 'gym', duration_min: 60, goal: 'mantener', protectShoulders: care, noSwimFallback: true },
        poolLengthM: 25,
        catalog,
        recent,
      }),
      care,
      byId,
      60,
    );
    logWorkout(sessions, w, date);
    log.push({ date, care, muscles: new Set(w.gym_exercises!.map((e) => muscleOf(byId.get(e.exercise_id)!))) });
  }
  for (let i = 0; i + 4 <= log.length; i++) {
    const week = new Set(log.slice(i, i + 4).flatMap((d) => [...d.muscles]));
    expect(week.has('pecho'), log[i]!.date).toBe(true);
    expect(week.has('espalda'), log[i]!.date).toBe(true);
    expect(week.has('pierna'), log[i]!.date).toBe(true);
  }
  for (const d of log)
    if (d.care === 'completo') expect(d.muscles.has('pecho') || d.muscles.has('espalda')).toBe(false);
});
