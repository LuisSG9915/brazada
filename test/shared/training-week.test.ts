import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import {
  countsForWeek,
  countsWalks,
  nextTarget,
  trainingTarget,
  weekStreak,
  weekSummary,
  type WeekTargets,
  type WeekWorkout,
} from '../../src/shared/training-week';
import { defaultTrainingProfile, type TrainingProfile } from '../../src/shared/training-profile';
import type { PlanRow } from '../../src/shared/plan';

const MON = '2026-12-07'; // lunes
const day = (week: number, dow: number) => addDays(MON, week * 7 + dow);
let n = 0;
const w = (local_date: string, over: Partial<WeekWorkout> = {}): WeekWorkout => ({
  id: `w${++n}`,
  local_date,
  kind: 'gym',
  activity: 'fuerza',
  duration_min: 60,
  source: 'manual',
  ...over,
});
const weeks = (from: number, to: number, days: number[]) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i).flatMap((k) => days.map((d) => w(day(k, d))));
const T = (n_: number, by: 'dias' | 'entrenos' = 'dias'): WeekTargets => ({
  [MON]: { n: n_, by, source: 'perfil', walks: false },
});
const profile = (dows: number[], activity = 'gimnasio'): TrainingProfile => {
  const p = defaultTrainingProfile();
  return {
    ...p,
    activities: [activity],
    week: p.week.map((d, i) => (dows.includes(i) ? { ...d, activity } : d)),
    updated_at: 'x',
  } as TrainingProfile;
};
const plan = (over: Partial<PlanRow> = {}): PlanRow => ({
  id: 'p',
  name: 'x',
  goal: null,
  start_date: MON,
  weeks: 4,
  days_per_week: 2,
  status: 'activo',
  ...over,
});
const goal = (over = {}) =>
  ({ id: 'g', kind: 'weekly', target_value: 4, start_date: '2026-01-01', completed_at: null, ...over }) as never;
const target = (a: Partial<Parameters<typeof trainingTarget>[0]>) =>
  trainingTarget({
    plans: [],
    profile: profile([0, 2, 4]),
    goals: [],
    workouts: [],
    movement: null,
    date: day(0, 3),
    ...a,
  });

describe('cuántos días pide la semana', () => {
  it('perfil, plan, programa, meta semanal y sin configurar', () => {
    expect(target({})).toEqual({ n: 3, by: 'dias', source: 'perfil' });
    expect(target({ plans: [plan()] })).toEqual({ n: 2, by: 'dias', source: 'plan' });
    expect(target({ plans: [plan({ days_per_week: 6 })] })).toMatchObject({ n: 3 });
    expect(target({ profile: profile([]), plans: [plan({ days_per_week: 5 })] })).toMatchObject({ n: 5 });
    expect(
      target({
        plans: [plan({ program: 'cero_a_5k', program_days: '135', days_per_week: 3, start_date: '2026-10-01' })],
        profile: profile([0]),
      }),
    ).toMatchObject({ n: 3, source: 'plan' });
    expect(target({ profile: profile([]), goals: [goal()] })).toEqual({ n: 4, by: 'entrenos', source: 'meta' });
    expect(target({ profile: profile([]), goals: [goal({ completed_at: 'x' })] })).toEqual({
      n: 3,
      by: 'dias',
      source: 'base',
    });
  });
  it('un plan vencido o futuro no cuenta', () => {
    expect(target({ plans: [plan({ start_date: '2026-10-05' })] })).toMatchObject({ source: 'perfil' });
    expect(target({ plans: [plan({ start_date: day(1, 0) })] })).toMatchObject({ source: 'perfil' });
  });
  it('sin saber el perfil no se inventa; quien tiene meta de pasos tampoco recibe una de entrenos', () => {
    expect(target({ profile: null })).toBeNull();
    expect(target({ profile: null, plans: [plan()] })).toMatchObject({ n: 2 });
    expect(target({ profile: profile([]), movement: 'sedentario' })).toBeNull();
  });
});

describe('semanas cumplidas', () => {
  const run = (workouts: WeekWorkout[], targets: WeekTargets, today: string) => weekStreak(workouts, targets, today)!;
  it('lunes, miércoles y viernes durante seis semanas son seis', () => {
    expect(run(weeks(-5, 0, [0, 2, 4]), T(3), day(0, 6))).toMatchObject({ weeks: 6, done: 3, target: 3 });
  });
  it('la semana en curso suma al cumplirse y no rompe si falta', () => {
    const past = weeks(-3, -1, [0, 2, 4]);
    expect(run([...past, w(day(0, 0))], T(3), day(0, 1))).toMatchObject({ weeks: 3, done: 1 });
    expect(run([...past, ...weeks(0, 0, [0, 1, 2])], T(3), day(0, 2)).weeks).toBe(4);
    expect(run(past, T(3), day(0, 0))).toMatchObject({ weeks: 3, done: 0 });
  });
  it('perdona una semana floja, no dos seguidas ni dos cercanas', () => {
    const ok = [0, 2, 4];
    expect(run([...weeks(-6, -3, ok), ...weeks(-1, 0, ok)], T(3), day(0, 6)).weeks).toBe(6);
    expect(run([...weeks(-6, -4, ok), ...weeks(-1, 0, ok)], T(3), day(0, 6)).weeks).toBe(2);
    expect(run([...weeks(-6, -5, ok), ...weeks(-3, -3, ok), ...weeks(-1, 0, ok)], T(3), day(0, 6)).weeks).toBe(3);
  });
  it('dos entrenos el mismo día son un día; con meta semanal se cuentan entrenos', () => {
    const twice = [w(day(0, 0)), w(day(0, 0)), w(day(0, 1))];
    expect(run(twice, T(3), day(0, 3)).done).toBe(2);
    expect(run(twice, T(3, 'entrenos'), day(0, 3))).toMatchObject({ done: 3, weeks: 1 });
  });
  it('cada semana se mide con la meta que tenía', () => {
    const targets: WeekTargets = { [day(-2, 0)]: T(3)[MON]!, [MON]: T(5)[MON]! };
    expect(run(weeks(-4, -1, [0, 2, 4]), targets, day(0, 0)).weeks).toBe(4);
  });
  it('ni borrados ni fechas futuras; sin meta no hay racha', () => {
    expect(run([w(day(0, 0), { deleted_at: 'x' }), w(day(0, 5))], T(1), day(0, 2)).done).toBe(0);
    expect(weekStreak([w(day(0, 0))], {}, day(0, 2))).toBeNull();
  });
  it('las caminatas que detecta el reloj no cuentan si no son parte del plan', () => {
    const walk = (over = {}) =>
      w(day(0, 0), { kind: 'other', activity: 'caminata', source: 'health_connect', ...over });
    expect(countsForWeek(walk(), false)).toBe(false);
    expect(countsForWeek(walk({ source: 'manual' }), false)).toBe(true);
    expect(countsForWeek(walk({ source: undefined }), false)).toBe(true);
    expect(countsForWeek(walk(), true)).toBe(true);
    expect([countsWalks(profile([0])), countsWalks(profile([0], 'caminata')), countsWalks(null)]).toEqual([
      false,
      true,
      true,
    ]);
  });
});

describe('resumen de la semana', () => {
  const s = (workout_id: string, exercise_id: string, over = {}) => ({
    workout_id,
    exercise_id,
    reps: 10,
    weight_kg: 20,
    ...over,
  });
  const groups: Record<string, string[]> = { banca: ['pecho'], remo: ['espalda'] };
  const of = (id: string) => groups[id];
  it('de lunes a hoy, con distancias por deporte y series por músculo principal', () => {
    const rows = [
      w(day(-1, 6)),
      w(day(0, 0), { id: 'a' }),
      w(day(0, 1), { kind: 'swim', activity: 'natacion', distance_m: 1500, duration_min: 40 }),
      w(day(0, 2), { kind: 'other', activity: 'carrera', distance_m: 5200, duration_min: 30 }),
      w(day(0, 5)),
    ];
    const r = weekSummary(
      rows,
      [
        s('a', 'banca'),
        s('a', 'banca'),
        s('a', 'raro'),
        s('a', 'remo', { block: 'calentamiento' }),
        s('a', 'remo', { deleted_at: 'x' }),
      ],
      of,
      day(0, 3),
    );
    expect(r.now).toEqual({ sessions: 3, minutes: 130 });
    expect(r.distances).toEqual([
      ['nado', 1500],
      ['carrera', 5200],
    ]);
    expect(r.muscles).toEqual([
      { id: 'pecho', name: 'Pecho', sets: 2, usual: 0 },
      { id: 'otros', name: 'Otros', sets: 1, usual: 0 },
    ]);
    expect(r.usual).toBeNull();
  });
  it('lo habitual promedia semanas completas, también las de cero, y pide al menos dos', () => {
    const past = [
      w(day(-4, 0)),
      ...weeks(-3, -3, [0, 1]).map((x, i) => ({ ...x, id: `h${i}` })),
      ...weeks(-1, -1, [0, 1, 2, 3]),
    ];
    expect(weekSummary(past, [s('h0', 'banca'), s('h0', 'banca'), s('h1', 'banca')], of, day(0, 3))).toMatchObject({
      now: { sessions: 0, minutes: 0 },
      usual: { sessions: 2, minutes: 120 },
      muscles: [{ id: 'pecho', sets: 0, usual: 1 }],
    });
    expect(weekSummary([w(day(-2, 0)), w(day(-1, 0))], [], of, day(0, 3)).usual).toBeNull();
  });
});

describe('la meta de la semana en curso', () => {
  const t = (
    n: number,
    source: 'plan' | 'perfil' | 'meta' | 'base' = 'perfil',
    by: 'dias' | 'entrenos' = 'dias',
    walks = false,
  ) => ({ n, by, source, walks });
  it('bajar aplica ya; subir espera al lunes', () => {
    expect(nextTarget(t(4), t(2))).toEqual(t(2));
    expect(nextTarget(t(4), t(6))).toEqual(t(4));
  });
  it('la general de 3 cede en cuanto la persona elige la suya', () => {
    expect(nextTarget(t(3, 'base'), t(5))).toEqual(t(5));
    expect(nextTarget(t(3, 'base'), t(5, 'plan'))).toEqual(t(5, 'plan'));
  });
  it('cumplir la meta semanal o terminar el programa no cambia la semana que ya se ganó', () => {
    expect(nextTarget(t(2, 'meta', 'entrenos'), t(3, 'base'))).toEqual(t(2, 'meta', 'entrenos'));
    expect(nextTarget(t(3, 'plan'), null)).toEqual(t(3, 'plan'));
    expect(nextTarget(undefined, null)).toBeNull();
  });
  it('lo que ya contaba esta semana sigue contando', () => {
    expect(nextTarget(t(3, 'perfil', 'dias', true), t(3))).toEqual(t(3, 'perfil', 'dias', true));
  });
  it('semanas anteriores a la primera guardada: meta prudente, para no perder la racha en un teléfono nuevo', () => {
    expect(weekStreak(weeks(-5, -1, [0, 2, 4]), { [MON]: t(5) }, day(0, 0))!.weeks).toBe(5);
    expect(weekStreak(weeks(-5, -1, [0, 2]), { [MON]: t(2) }, day(0, 0))!.weeks).toBe(5);
  });
  it('dejar de caminar no borra las semanas ganadas caminando', () => {
    const walks = weeks(-3, -1, [0, 2, 4]).map((x) => ({
      ...x,
      kind: 'other',
      activity: 'caminata',
      source: 'health_connect',
    }));
    expect(weekStreak(walks, { [day(-3, 0)]: t(3, 'perfil', 'dias', true), [MON]: t(3) }, day(0, 0))!.weeks).toBe(3);
  });
});
