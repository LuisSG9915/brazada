import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { defaultTrainingProfile, type DayActivity, type DayPlanEntry } from '../../src/shared/training-profile';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const context = vi.hoisted(() => ({ pain: [] as unknown[], volume: 1 }));
vi.mock('../../src/web/local-context', () => ({
  loadLocalContext: async () => ({
    readiness: { pain: context.pain },
    constraints_before_today: { volume_factor: context.volume },
  }),
}));

import { localDb } from '../../src/web/db/local';
import { WEEK_PLANS_KEY, loadWeekCheck, rememberWeekPlans, weekHasActivity } from '../../src/web/db/week-plan';
import { reviewEnd } from '../../src/web/week-review-seen';

const e = (activity: DayActivity, minutes = 60): DayPlanEntry => ({ activity, minutes, coach: false });
const REST = e('descanso');
const WEEK = [e('gimnasio'), REST, e('natacion'), REST, e('gimnasio'), e('carrera', 30), REST];
const setWeek = (week: DayPlanEntry[]) =>
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      ...defaultTrainingProfile(),
      activities: ['gimnasio', 'natacion', 'carrera', 'bici'],
      week,
      updated_at: 'x',
    }),
  );
const stored = async () =>
  ((await localDb.meta.get(WEEK_PLANS_KEY))?.value ?? {}) as Record<string, DayPlanEntry | null>;
let n = 0;
const train = (date: string, activity: string, over = {}) =>
  localDb.table('workout').put({
    id: `w${++n}`,
    local_date: date,
    kind: 'sport',
    activity,
    duration_min: 45,
    rpe: 5,
    source: 'manual',
    ...over,
  });
/** Una semana cumplida, con la natación el jueves. */
const movedWeek = async (monday: string) => {
  await train(monday, 'fuerza');
  await train(addDays(monday, 3), 'natacion');
  await train(addDays(monday, 4), 'fuerza');
  await train(addDays(monday, 5), 'carrera');
};
const doneWeek = async (monday: string) => {
  for (const [d, a] of [
    [0, 'fuerza'],
    [2, 'natacion'],
    [4, 'fuerza'],
    [5, 'carrera'],
  ] as const)
    await train(addDays(monday, d), a);
};

beforeEach(async () => {
  localStorage.clear();
  context.pain = [];
  context.volume = 1;
  await Promise.all(localDb.tables.map((t) => t.clear()));
  setWeek(WEEK);
});

it('el lunes se revisa la semana que terminó el domingo', () => {
  expect(reviewEnd('2026-12-27')).toBe('2026-12-27');
  expect(reviewEnd('2026-12-28')).toBe('2026-12-27');
  expect(reviewEnd('2026-12-29')).toBe('2026-12-29');
});

describe('lo que tocaba', () => {
  it('guarda esta semana y la siguiente; lo pasado queda fijo y lo que falta se actualiza', async () => {
    await rememberWeekPlans('2026-12-28');
    expect(Object.keys(await stored())).toHaveLength(14);
    setWeek(WEEK.map(() => e('bici', 20)));
    await rememberWeekPlans('2026-12-30');
    const s = await stored();
    expect(s['2026-12-28']).toEqual(e('gimnasio'));
    expect(s['2026-12-29']).toEqual(REST);
    expect(s['2026-12-30']).toEqual(e('bici', 20));
    expect(s['2027-01-10']).toEqual(e('bici', 20));
  });

  it('los días en que no se abrió la app conservan lo que tocaba', async () => {
    await rememberWeekPlans('2026-12-28');
    setWeek(WEEK.map(() => e('bici', 20)));
    await rememberWeekPlans('2027-01-03');
    const s = await stored();
    for (let d = 0; d < 6; d++) expect(s[addDays('2026-12-28', d)]).toEqual(WEEK[d]!);
  });

  it('sin semana configurada no guarda nada, y olvida lo de hace más de 28 días', async () => {
    localStorage.clear();
    await rememberWeekPlans('2026-12-28');
    expect(await stored()).toEqual({});
    setWeek(WEEK);
    await localDb.meta.put({ key: WEEK_PLANS_KEY, value: { '2026-11-01': REST, '2026-12-10': REST } });
    await rememberWeekPlans('2026-12-28');
    expect(Object.keys(await stored())).toHaveLength(15);
  });
});

describe('revisar la semana', () => {
  /** Dos semanas con la app abierta cada lunes: del 4 al 10 y del 11 al 17 de enero de 2027. */
  const twoWeeks = async (first = movedWeek, second = movedWeek) => {
    await rememberWeekPlans('2027-01-04');
    await rememberWeekPlans('2027-01-11');
    await first('2027-01-04');
    await second('2027-01-11');
  };

  it('primer uso a media semana: se ve con la semana actual, lo dice y no propone', async () => {
    await train('2026-12-28', 'fuerza');
    const c = await loadWeekCheck('2026-12-30');
    expect(c).toMatchObject({ monday: '2026-12-28', sunday: '2027-01-03', exact: false, adjustment: null });
    expect(c.view!.rows.map((r) => r.status)).toEqual(['hecho', 'pendiente', 'pendiente', 'pendiente']);
  });

  it('con dos semanas reales propone; con una, no', async () => {
    await twoWeeks();
    expect(await loadWeekCheck('2027-01-17')).toMatchObject({
      exact: true,
      adjustment: { kind: 'mover', from: 2, to: 3 },
    });
    expect((await loadWeekCheck('2027-01-18')).adjustment).toMatchObject({ kind: 'mover' });
    await localDb.table('workout').clear();
    await localDb.meta.clear();
    await rememberWeekPlans('2026-12-29'); // la primera semana empezó sin el lunes
    await movedWeek('2026-12-28');
    await movedWeek('2027-01-04');
    expect(await loadWeekCheck('2027-01-10')).toMatchObject({ exact: true, adjustment: null });
  });

  it('con un plan vigente compara pero no propone', async () => {
    await twoWeeks();
    await localDb.table('plan').put({
      id: 'p1',
      name: 'Plan',
      goal: null,
      start_date: '2027-01-04',
      weeks: 4,
      days_per_week: 4,
      status: 'activo',
    });
    const c = await loadWeekCheck('2027-01-17');
    expect(c.view!.total).toBe(4);
    expect(c.adjustment).toBeNull();
  });

  it('subir: no en modo suave, con dolor ni con el cuerpo cansado', async () => {
    await twoWeeks(doneWeek, doneWeek);
    const kind = async () => (await loadWeekCheck('2027-01-17')).adjustment?.kind;
    expect(await kind()).toBe('subir');
    context.pain = [{ region: 'hombro', level: 3 }];
    expect(await kind()).toBe('nada');
    context.pain = [];
    context.volume = 0.8;
    expect(await kind()).toBe('nada');
    context.volume = 1;
    localStorage.setItem('brazada.gentle_mode', '1');
    expect(await kind()).toBe('nada');
  });

  it('sin semana configurada no hay vista', async () => {
    localStorage.clear();
    expect(await loadWeekCheck('2027-01-17')).toMatchObject({ view: null, adjustment: null });
    setWeek(WEEK.map(() => REST));
    expect((await loadWeekCheck('2027-01-17')).view).toBeNull();
  });
});

describe('hay algo que revisar', () => {
  it.each([
    ['una comida', 'meal', { id: 'm1', local_date: '2026-12-23' }],
    ['un entreno', 'workout', { id: 'w', local_date: '2026-12-21', kind: 'gym', duration_min: 30 }],
    ['una noche', 'wellness', { id: '2026-12-27', local_date: '2026-12-27', sleep_h: 7 }],
  ])('basta con %s', async (_n, table, row) => {
    expect(await weekHasActivity('2026-12-27')).toBe(false);
    await localDb.table(table).put(row);
    expect(await weekHasActivity('2026-12-27')).toBe(true);
    expect(await weekHasActivity('2026-12-28')).toBe(true);
    await localDb.table(table).put({ ...row, deleted_at: 'x' });
    expect(await weekHasActivity('2026-12-27')).toBe(false);
  });

  it('el lunes no cuenta lo de hoy ni un check-in sin sueño', async () => {
    await localDb.table('meal').put({ id: 'm1', local_date: '2026-12-28' });
    await localDb.table('wellness').put({ id: '2026-12-26', local_date: '2026-12-26', mood: 3 });
    expect(await weekHasActivity('2026-12-28')).toBe(false);
  });
});
