import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import type { WeekWorkout } from '../../src/shared/training-week';
import type { DayActivity, DayPlanEntry } from '../../src/shared/training-profile';
import { planVsDone, type PlannedDay } from '../../src/shared/week-plan';

const MONDAY = '2026-12-21';
const e = (activity: DayActivity, minutes = 60): DayPlanEntry => ({ activity, minutes, coach: false });
const REST = e('descanso');
/** Gimnasio lunes y viernes, natación miércoles, carrera sábado. */
const WEEK = [e('gimnasio'), REST, e('natacion'), REST, e('gimnasio'), e('carrera', 30), REST];
const planned = (week: (DayPlanEntry | null)[] = WEEK, monday = MONDAY): PlannedDay[] =>
  week.map((entry, i) => ({ date: addDays(monday, i), entry }));
let n = 0;
/** Entreno del día `d` (0 = lunes). */
const w = (d: number, activity: string, over: Partial<WeekWorkout> = {}, monday = MONDAY): WeekWorkout => ({
  id: `w${++n}`,
  local_date: addDays(monday, d),
  kind: activity === 'natacion' ? 'swim' : activity === 'fuerza' ? 'gym' : 'sport',
  activity,
  duration_min: 45,
  source: 'manual',
  ...over,
});
const check = (workouts: WeekWorkout[], o: { today?: string; walks?: boolean; week?: (DayPlanEntry | null)[] } = {}) =>
  planVsDone({ planned: planned(o.week), workouts, walks: o.walks ?? false, today: o.today ?? '2026-12-28' });
const status = (r: ReturnType<typeof planVsDone>) => r.rows.map((x) => x.status);

describe('planVsDone', () => {
  it('todo en su día', () => {
    const r = check([w(0, 'fuerza'), w(2, 'natacion'), w(4, 'fuerza'), w(5, 'carrera')]);
    expect(status(r)).toEqual(['hecho', 'hecho', 'hecho', 'hecho']);
    expect(r).toMatchObject({ done: 4, total: 4, extras: [] });
  });

  it('la misma actividad en un día que no la tenía cuenta como movida', () => {
    const r = check([w(0, 'fuerza'), w(3, 'natacion'), w(4, 'fuerza')]);
    expect(status(r)).toEqual(['hecho', 'movido', 'hecho', 'falta']);
    expect(r.rows[1]!.workout!.date).toBe('2026-12-24');
    expect(r.done).toBe(3);
  });

  it('otra actividad ese día también es entrenar', () => {
    const r = check([w(4, 'bici')]);
    expect(status(r)).toEqual(['falta', 'falta', 'otra', 'falta']);
    expect(r.rows[2]!.workout!.activity).toBe('bici');
    expect(r).toMatchObject({ done: 1, extras: [] });
  });

  it('un entreno cumple una sola sesión: la más cercana', () => {
    expect(status(check([w(1, 'fuerza')]))).toEqual(['movido', 'falta', 'falta', 'falta']);
    expect(status(check([w(3, 'fuerza')]))).toEqual(['falta', 'falta', 'movido', 'falta']);
  });

  it('el mismo entreno anotado dos veces cuenta una, y gana el que tiene esfuerzo', () => {
    const r = check([w(0, 'fuerza', { source: 'health_connect', rpe: null }), w(0, 'fuerza', { rpe: 6 })]);
    expect(status(r)).toEqual(['hecho', 'falta', 'falta', 'falta']);
    expect(r.rows[0]!.workout!.rpe).toBe(6);
    expect(r.extras).toEqual([]);
    expect(check([w(3, 'natacion'), w(3, 'natacion')]).extras).toEqual([]);
  });

  it('lo de un día que ya tenía esa actividad no tapa otro que faltó', () => {
    const r = check([w(0, 'fuerza'), w(4, 'fuerza'), w(1, 'fuerza')]);
    expect(status(r)).toEqual(['hecho', 'falta', 'hecho', 'falta']);
    expect(r.extras.map((x) => x.local_date)).toEqual(['2026-12-22']);
  });

  it('lo que falta por venir no es una falta; hoy tampoco', () => {
    expect(status(check([w(0, 'fuerza')], { today: '2026-12-24' }))).toEqual([
      'hecho',
      'falta',
      'pendiente',
      'pendiente',
    ]);
    expect(status(check([], { today: '2026-12-26' })).at(-1)).toBe('pendiente');
  });

  it('las caminatas que detecta el reloj no cuentan si caminar no es parte de su semana', () => {
    const watch = w(6, 'caminata', { source: 'health_connect' });
    expect(check([watch, w(4, 'caminata', { source: 'health_connect' })])).toMatchObject({ done: 0, extras: [] });
    expect(check([watch], { walks: true }).extras).toHaveLength(1);
    expect(check([w(6, 'caminata')]).extras).toHaveLength(1);
  });

  it('ignora lo borrado y lo que está fuera de la semana o después de hoy', () => {
    const r = check([w(0, 'fuerza', { deleted_at: 'x' }), w(-1, 'fuerza'), w(7, 'fuerza'), w(4, 'fuerza')], {
      today: '2026-12-23',
    });
    expect(r).toMatchObject({ done: 0, extras: [] });
  });

  it('los descansos y los días sin dato no salen', () => {
    const r = check([], { week: [null, REST, e('natacion'), null, REST, REST, REST] });
    expect(r.rows.map((x) => x.date)).toEqual(['2026-12-23']);
    expect(r.total).toBe(1);
  });
});
