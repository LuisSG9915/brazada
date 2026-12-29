import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import type { WeekWorkout } from '../../src/shared/training-week';
import { defaultTrainingProfile, type DayActivity, type DayPlanEntry } from '../../src/shared/training-profile';
import { trainingProfileInput } from '../../src/shared/training-profile-schema';
import { planVsDone, weekAdjustment, withAdjustment, type PlannedDay } from '../../src/shared/week-plan';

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

  it('en casa a mano y fuerza del reloj el mismo día son el mismo entreno', () => {
    const week = [e('casa'), REST, REST, REST, e('gimnasio'), REST, REST];
    const r = check([w(0, 'casa', { rpe: 6 }), w(0, 'fuerza', { source: 'health_connect' })], { week });
    expect(status(r)).toEqual(['hecho', 'falta']);
    expect(r.extras).toEqual([]);
    // Los dos a mano sí son dos.
    expect(status(check([w(0, 'casa'), w(0, 'fuerza')], { week }))).toEqual(['hecho', 'movido']);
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

describe('weekAdjustment', () => {
  const PREV = '2026-12-14';
  const SUNDAY = '2026-12-27';
  const NEXT_MONDAY = '2026-12-28';
  /** Una semana ya comparada, con el esfuerzo de cada entreno. */
  const view = (
    monday: string,
    workouts: [number, string, number | null][],
    week: DayPlanEntry[] = WEEK,
    today = addDays(monday, 7),
  ) =>
    planVsDone({
      planned: planned(week, monday),
      workouts: workouts.map(([d, activity, rpe]) => w(d, activity, { rpe }, monday)),
      walks: false,
      today,
    });
  const both = (workouts: [number, string, number | null][], week: DayPlanEntry[] = WEEK) => ({
    current: view(MONDAY, workouts, week),
    previous: view(PREV, workouts, week),
  });
  const adjust = (o: Partial<Parameters<typeof weekAdjustment>[0]>) =>
    weekAdjustment({ current: null, previous: null, week: WEEK, today: NEXT_MONDAY, canRaise: true, ...o });

  const moved: [number, string, number | null][] = [
    [0, 'fuerza', 5],
    [3, 'natacion', 5],
    [4, 'fuerza', 5],
    [5, 'carrera', 5],
  ];
  const all: [number, string, number | null][] = moved.map(([d, a, r]) => [d === 3 ? 2 : d, a, r]);
  const efforts = (list: (number | null)[]) =>
    all.map(([d, a], i) => [d, a, list[i] ?? null] as [number, string, number | null]);

  it('sin dos semanas reales no dice nada, aunque los datos cumplan una regla', () => {
    for (const data of [moved, all, []]) {
      expect(adjust({ current: view(MONDAY, data) })).toBeNull();
      expect(adjust({ previous: view(PREV, data) })).toBeNull();
    }
  });

  it('solo domingo y lunes', () => {
    for (const today of ['2026-12-29', '2027-01-02']) expect(adjust({ ...both(moved), today })).toBeNull();
    expect(adjust({ ...both(moved), today: SUNDAY })?.kind).toBe('mover');
    expect(adjust({ ...both(moved) })?.kind).toBe('mover');
  });

  it('mover: el mismo cambio dos semanas seguidas', () => {
    expect(adjust(both(moved))).toEqual({ kind: 'mover', from: 2, to: 3, entry: e('natacion') });
    expect(adjust({ current: view(MONDAY, moved), previous: view(PREV, all) })?.kind).not.toBe('mover');
    const friday = moved.map(([d, a, r]) => [d === 3 ? 1 : d, a, r] as [number, string, number | null]);
    expect(adjust({ current: view(MONDAY, moved), previous: view(PREV, friday) })?.kind).not.toBe('mover');
  });

  it('mover: no si ese día ya no es descanso', () => {
    const week = WEEK.with(3, e('bici'));
    expect(adjust({ ...both(moved), week })?.kind).not.toBe('mover');
  });

  const FIVE = [e('gimnasio'), e('bici'), e('natacion'), REST, e('gimnasio'), e('carrera', 30), REST];
  it('bajar: dos faltas o más en cada semana, el día que más faltó y de los últimos', () => {
    const data = both(
      [
        [0, 'fuerza', 5],
        [2, 'natacion', 5],
        [1, 'bici', 5],
      ],
      FIVE,
    );
    expect(adjust({ ...data, week: FIVE })).toEqual({
      kind: 'bajar',
      day: 5,
      entry: e('carrera', 30),
      before: 5,
      after: 4,
    });
    const once = view(
      PREV,
      [
        [0, 'fuerza', 5],
        [1, 'bici', 5],
        [2, 'natacion', 5],
        [5, 'carrera', 5],
      ],
      FIVE,
    );
    expect(adjust({ current: data.current, previous: once, week: FIVE })?.kind).toBe('nada');
  });

  it('bajar: prefiere el día que faltó las dos semanas', () => {
    const current = view(
      MONDAY,
      [
        [0, 'fuerza', 5],
        [1, 'bici', 5],
        [5, 'carrera', 5],
      ],
      FIVE,
    ); // miércoles y viernes
    const previous = view(
      PREV,
      [
        [0, 'fuerza', 5],
        [1, 'bici', 5],
        [4, 'fuerza', 5],
      ],
      FIVE,
    ); // miércoles y sábado
    expect(adjust({ current, previous, week: FIVE })).toMatchObject({ kind: 'bajar', day: 2 });
  });

  it('bajar: nunca deja menos de dos días', () => {
    const TWO = [e('gimnasio'), REST, REST, e('natacion'), REST, REST, REST];
    expect(adjust({ ...both([], TWO), week: TWO })).toEqual({ kind: 'nada' });
  });

  it('el domingo, la sesión de ese día está pendiente y no es una falta', () => {
    const week = WEEK.with(6, e('bici'));
    const data: [number, string, number | null][] = [
      [0, 'fuerza', 5],
      [2, 'natacion', 5],
      [4, 'fuerza', 5],
    ];
    const current = view(MONDAY, data, week, SUNDAY); // faltó el sábado; el domingo sigue pendiente
    expect(adjust({ current, previous: view(PREV, [], week), week, today: SUNDAY })).toEqual({ kind: 'nada' });
  });

  it('el domingo no propone cambiar el domingo; el lunes sí', () => {
    const week = WEEK.with(6, e('natacion', 15));
    const data: [number, string, number | null][] = [...all, [6, 'natacion', 5]];
    expect(adjust({ ...both(data, week), week, today: SUNDAY })).toBeNull();
    expect(adjust({ ...both(data, week), week })).toMatchObject({ kind: 'subir', day: 6, minutes: 30 });
  });

  it('subir: la sesión más corta, 15 minutos más y hasta 90', () => {
    expect(adjust(both(all))).toEqual({ kind: 'subir', day: 5, entry: e('carrera', 30), minutes: 45 });
    const long = [e('gimnasio', 90), REST, e('natacion', 75), REST, e('gimnasio', 90), e('carrera', 90), REST];
    expect(adjust({ ...both(all, long), week: long })).toMatchObject({ kind: 'subir', day: 2, minutes: 90 });
    const max = long.with(2, e('natacion', 90));
    expect(adjust({ ...both(all, max), week: max })).toEqual({ kind: 'nada' });
    const coach = WEEK.with(5, { ...e('carrera', 30), coach: true });
    expect(adjust({ ...both(all, coach), week: coach })).toMatchObject({ kind: 'subir', day: 0 });
  });

  it('subir: un esfuerzo ausente nunca cuenta como fácil', () => {
    const kind = (now: (number | null)[], before = now) =>
      adjust({ current: view(MONDAY, efforts(now)), previous: view(PREV, efforts(before)) })?.kind;
    expect(kind([null, null, null, null])).toBe('nada');
    expect(kind([5, null, null, null])).toBe('nada');
    expect(kind([5, 6, null, null])).toBe('subir');
    // Suficiente en una semana y no en la otra.
    expect(kind([5, 5, 5, 5], [5, null, null, null])).toBe('nada');
    // El promedio solo usa los que hay: con nulos como cero saldría 3.5.
    expect(kind([7, 7, null, null])).toBe('nada');
    expect(kind([6, 7, null, null])).toBe('nada');
  });

  it('subir: no si algo lo desaconseja', () => {
    expect(adjust({ ...both(all), canRaise: false })).toEqual({ kind: 'nada' });
  });

  it('mover gana a bajar', () => {
    const data: [number, string, number | null][] = [[3, 'natacion', 5]];
    expect(adjust(both(data))?.kind).toBe('mover');
  });

  it('si la persona ya cambió ese día, no insiste', () => {
    expect(adjust({ ...both(all), week: WEEK.with(5, e('carrera', 45)) })).toBeNull();
    expect(adjust({ ...both(moved), week: WEEK.with(2, REST).with(3, e('natacion')) })).toBeNull();
  });

  it('lo que propone siempre lo acepta el servidor', () => {
    const profile = {
      ...defaultTrainingProfile(),
      activities: ['gimnasio', 'natacion', 'carrera'],
      onboarding_state: 'done',
    };
    for (const minutes of [15, 30, 45, 60, 75]) {
      const week = WEEK.with(5, e('carrera', minutes));
      const a = adjust({ ...both(all, week), week })!;
      expect(a.kind).toBe('subir');
      expect(trainingProfileInput.safeParse({ ...profile, week: withAdjustment(week, a) }).success).toBe(true);
    }
    const a = adjust(both(moved))!;
    expect(trainingProfileInput.safeParse({ ...profile, week: withAdjustment(WEEK, a) }).success).toBe(true);
  });

  it('una sesión pendiente no le quita el entreno a una que ya pasó', () => {
    const week = [e('gimnasio'), REST, e('natacion'), REST, e('gimnasio'), REST, e('carrera')];
    // Corrió el miércoles en vez de nadar; el domingo aún no corre.
    const current = view(
      MONDAY,
      [
        [0, 'fuerza', 5],
        [2, 'carrera', 5],
      ],
      week,
      SUNDAY,
    );
    expect(current.rows.map((r) => r.status)).toEqual(['hecho', 'otra', 'falta', 'pendiente']);
    const previous = view(
      PREV,
      [
        [0, 'fuerza', 5],
        [6, 'carrera', 5],
      ],
      week,
    );
    expect(adjust({ current, previous, week, today: SUNDAY })).toEqual({ kind: 'nada' });
  });

  it('bajar cuenta los días de la semana de ahora: si ya la recortó, no insiste', () => {
    const three = [e('gimnasio'), REST, e('natacion'), REST, e('gimnasio'), REST, REST];
    const data = both([[0, 'fuerza', 5]], three);
    expect(adjust({ ...data, week: three })).toMatchObject({ kind: 'bajar', before: 3, after: 2 });
    expect(adjust({ ...data, week: three.with(2, REST) })).toEqual({ kind: 'nada' });
  });

  it('withAdjustment cambia solo lo suyo y no toca la original', () => {
    const before = structuredClone(WEEK);
    const move = withAdjustment(WEEK, { kind: 'mover', from: 2, to: 3, entry: e('natacion') });
    expect(move).toEqual(WEEK.with(2, REST).with(3, e('natacion')));
    expect(withAdjustment(WEEK, { kind: 'bajar', day: 5, entry: e('carrera', 30), before: 4, after: 3 })).toEqual(
      WEEK.with(5, { activity: 'descanso', minutes: 30, coach: false }),
    );
    expect(withAdjustment(WEEK, { kind: 'subir', day: 5, entry: e('carrera', 30), minutes: 45 })).toEqual(
      WEEK.with(5, e('carrera', 45)),
    );
    expect(withAdjustment(WEEK, { kind: 'nada' })).toEqual(WEEK);
    expect(WEEK).toEqual(before);
  });
});
