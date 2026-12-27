import { describe, expect, it } from 'vitest';
import { tomorrowNote } from '../../src/shared/day-builders';
import type { GymSession } from '../../src/shared/gym-progression';
import { homeCatalog } from '../../src/shared/home-catalog';
import { muscleOf } from '../../src/shared/muscle-group';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { recentLoad } from '../../src/shared/recent-load';
import { easeUpperBody, hasUpperWork, shoulderCare } from '../../src/shared/shoulder-care';
import {
  buildDeterministicSuggestion,
  filterGymTemplates,
  isExerciseAllowed,
  type ShoulderCare,
} from '../../src/shared/workout-templates';
import { seededCatalog } from '../helpers/catalog';
import { homeGear, pairs } from '../helpers/gear';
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
  expect(allowed('fx_Dumbbell_One-Arm_Triceps_Extension', 'ligero')).toBe(false);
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

it('la espalda baja no cuenta como trabajo de hombro', () => {
  const ten = { date: '2026-12-09', sets: Array.from({ length: 10 }, () => ({ reps: 10, weight_kg: null, rir: 2 })) };
  const past = new Map([
    ['ex_superman', [ten]],
    ['ex_peso_muerto', [ten]],
  ]);
  expect(recentLoad(past, catalog, '2026-12-10').upperSets).toBe(0);
  const w = {
    kind: 'gym',
    gym_exercises: [{ exercise_id: 'ex_superman', name: 'Superman', sets: 3, reps: 12, rir: 2 }],
  };
  expect(hasUpperWork(w as never, byId)).toBe(false);
  expect(easeUpperBody(w as never, 'ligero', byId, 45)).toBe(w as never);
});

const homeSetup = (gear: ReturnType<typeof homeGear>) => {
  const starting = {
    date: '2026-12-01',
    sessions: new Map(),
    lifts: [],
    bodyKg: 75,
    sex: 'M',
    beginner: false,
    reduce: {},
  };
  return {
    prefs: { mode: 'casa' as const, allowedPlaces: gear.places },
    cat: homeCatalog(catalog, { gear, starting: starting as never, goal: 'mantener', minRir: 1 }),
    home: { catalog, gear },
  };
};
it.each([
  ['gimnasio', { prefs: { mode: 'gym' as const }, cat: catalog, home: undefined }, ['pecho', 'espalda', 'pierna']],
  [
    'casa con mancuernas',
    homeSetup(homeGear({ dumbbells: pairs([5, 2], [8, 2], [12, 2]) })),
    ['pecho', 'espalda', 'pierna'],
  ],
  // Sin nada para jalar no hay ejercicio de espalda alta.
  ['casa sin equipo', homeSetup(homeGear({}, [])), ['pecho', 'pierna']],
])(
  'pesas y natación alternadas, cuatro semanas en %s: todo sale cada semana, y con 8 series descansa',
  (_n, setup, must) => {
    const sessions = new Map<string, GymSession[]>();
    const log: { date: string; care: ShoulderCare; upper: boolean; muscles: Set<string | null> }[] = [];
    for (const date of daysFrom('2026-12-01', 14, 2)) {
      const recent = recentLoad(sessions, catalog, date);
      const care = shoulderCare({ swimsTomorrow: true, upperSets: recent.upperSets, codes: [] })!;
      const w = easeUpperBody(
        buildDeterministicSuggestion({
          date,
          ...day(),
          prefs: {
            duration_min: 60,
            goal: 'mantener',
            protectShoulders: care,
            noSwimFallback: true,
            ...setup.prefs,
          },
          poolLengthM: 25,
          catalog: setup.cat,
          ...(setup.home ? { home: setup.home } : {}),
          recent,
        }),
        care,
        byId,
        60,
      );
      logWorkout(sessions, w, date);
      log.push({
        date,
        care,
        upper: hasUpperWork(w, byId),
        muscles: new Set(w.gym_exercises!.map((e) => muscleOf(byId.get(e.exercise_id)!))),
      });
    }
    for (let i = 0; i + 4 <= log.length; i++) {
      const week = new Set(log.slice(i, i + 4).flatMap((d) => [...d.muscles]));
      for (const m of must) expect(week.has(m as never), `${m} ${log[i]!.date}`).toBe(true);
    }
    for (const d of log) if (d.care === 'completo') expect(d.upper).toBe(false);
  },
);
