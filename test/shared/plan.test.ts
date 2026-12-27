import { describe, it, expect } from 'vitest';
import {
  activePlan,
  planEnd,
  planWeek,
  weekEntry,
  weekFocus,
  weekNumberFor,
  type PlanRow,
} from '../../src/shared/plan';
import { defaultTrainingProfile, type TrainingProfile } from '../../src/shared/training-profile';

const plan = (o: Partial<PlanRow> = {}): PlanRow => ({
  id: 'p1',
  name: 'Plan',
  goal: null,
  start_date: '2026-12-07',
  weeks: 4,
  days_per_week: 3,
  status: 'activo',
  ...o,
});

const PERFIL: TrainingProfile = {
  activities: ['natacion', 'gimnasio'],
  equipment: { natacion: [], gimnasio: [], casa: [] },
  week: [
    { activity: 'natacion', minutes: 60, coach: false }, // lunes
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'gimnasio', minutes: 45, coach: false }, // miércoles
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'caminata', minutes: 30, coach: false }, // sábado: fuera del perfil → descanso
    { activity: 'descanso', minutes: 30, coach: false },
  ],
  onboarding_state: 'done',
  updated_at: '2026-12-01T00:00:00Z',
};

it('planEnd cubre weeks semanas desde el inicio', () => {
  expect(planEnd(plan({ weeks: 1 }))).toBe('2026-12-13');
  expect(planEnd(plan({ weeks: 4 }))).toBe('2027-01-03');
});

it('weekNumberFor numera las semanas del plan y devuelve null fuera', () => {
  const p = plan();
  expect(weekNumberFor(p, '2026-12-07')).toBe(1);
  expect(weekNumberFor(p, '2026-12-13')).toBe(1);
  expect(weekNumberFor(p, '2026-12-14')).toBe(2);
  expect(weekNumberFor(p, '2027-01-03')).toBe(4);
  expect(weekNumberFor(p, '2027-01-04')).toBeNull();
  expect(weekNumberFor(p, '2026-12-06')).toBeNull();
});

it('weekFocus reparte base, carga, consolidación y descarga', () => {
  expect(weekFocus(1, 4)).toBe('base');
  expect(weekFocus(2, 4)).toBe('carga');
  expect(weekFocus(3, 4)).toBe('consolidacion');
  expect(weekFocus(4, 4)).toBe('descarga');
  expect(weekFocus(1, 1)).toBe('base');
  expect(weekFocus(1, 2)).toBe('base');
  expect(weekFocus(2, 2)).toBe('descarga');
  expect(weekFocus(2, 8)).toBe('base'); // floor(8/3) = 2 semanas de base
  expect(weekFocus(3, 8)).toBe('carga');
  expect(weekFocus(7, 8)).toBe('consolidacion');
  expect(weekFocus(8, 8)).toBe('descarga');
});

it('activePlan toma el activo más reciente e ignora archivados y borrados', () => {
  expect(activePlan([])).toBeNull();
  const viejo = plan({ id: 'a', start_date: '2026-11-02' });
  const nuevo = plan({ id: 'b', start_date: '2026-12-07' });
  const archivado = plan({ id: 'c', start_date: '2027-01-01', status: 'archivado' });
  const borrado = plan({ id: 'd', start_date: '2027-02-01', deleted_at: '2026-12-01T00:00:00Z' });
  expect(activePlan([archivado, viejo, borrado, nuevo])?.id).toBe('b');
  expect(activePlan([archivado, borrado])).toBeNull();
});

it('planWeek arma la semana con sesiones del perfil, avance por entrenos y foco', () => {
  const v = planWeek(PERFIL, plan(), '2026-12-09', [
    { local_date: '2026-12-07', activity: 'natacion' },
    { local_date: '2026-12-09', activity: 'fuerza' },
    { local_date: '2026-12-08', activity: 'caminata' }, // no planeado: no cuenta
  ]);
  expect(v.week).toBe(1);
  expect(v.focus).toBe('base');
  expect(v.days).toHaveLength(7);
  expect(v.days[0]).toMatchObject({ date: '2026-12-07', done: true });
  expect(v.days[0].session?.activity).toBe('natacion');
  expect(v.days[2].session?.activity).toBe('gimnasio');
  expect(v.days[2].done).toBe(true);
  expect(v.days[5].session?.activity).toBe('descanso'); // caminata no está en activities
  expect(v.plannedCount).toBe(2);
  expect(v.doneCount).toBe(2);
});

it('planWeek fuera del plan: semana null y días vacíos', () => {
  const v = planWeek(PERFIL, plan(), '2027-06-01', []);
  expect(v.week).toBeNull();
  expect(v.focus).toBeNull();
  expect(v.days).toEqual([]);
});

it('planWeek sin perfil: la meta son los días por semana y cuenta días con entreno', () => {
  const v = planWeek(null, plan(), '2026-12-09', [
    { local_date: '2026-12-08', activity: 'fuerza' },
    { local_date: '2026-12-08', activity: 'caminata' }, // mismo día: cuenta una vez
    { local_date: '2026-12-06', activity: 'fuerza' }, // antes del plan
  ]);
  expect(v.plannedCount).toBe(3);
  expect(v.doneCount).toBe(1);
  expect(v.days).toHaveLength(7);
  expect(v.days.every((d) => d.session === null)).toBe(true);
  expect(v.days.filter((d) => d.done).map((d) => d.date)).toEqual(['2026-12-08']);
});

it('planWeek usa bloques de 7 días desde el inicio, aunque empiece a media semana', () => {
  const p = plan({ start_date: '2026-12-16' }); // miércoles
  for (const d of ['2026-12-16', '2026-12-20', '2026-12-22']) {
    const v = planWeek(PERFIL, p, d, []);
    expect(v.week).toBe(1);
    expect(v.days[0].date).toBe('2026-12-16');
    expect(v.days[6].date).toBe('2026-12-22');
  }
  expect(planWeek(PERFIL, p, '2026-12-23', [])).toMatchObject({
    week: 2,
    days: [{ date: '2026-12-23' }, {}, {}, {}, {}, {}, {}],
  });
});

it('planWeek: days_per_week es el tope; las sesiones hechas tienen prioridad', () => {
  const p = plan({ days_per_week: 1 });
  const antes = planWeek(PERFIL, p, '2026-12-09', []);
  expect(antes.plannedCount).toBe(1);
  expect(antes.days[0].session?.activity).toBe('natacion');
  expect(antes.days[2].session).toBeNull();
  const despues = planWeek(PERFIL, p, '2026-12-09', [{ local_date: '2026-12-09', activity: 'fuerza' }]);
  expect(despues).toMatchObject({ plannedCount: 1, doneCount: 1 });
  expect(despues.days[0].session).toBeNull();
  expect(despues.days[2]).toMatchObject({ done: true });
});

describe('weekEntry: qué toca según la semana y el plan', () => {
  const profile = {
    ...defaultTrainingProfile(),
    updated_at: '2026-12-01T00:00:00.000Z',
    activities: ['gimnasio' as const],
    week: defaultTrainingProfile().week.map(() => ({ activity: 'gimnasio' as const, minutes: 60, coach: false })),
  };
  const row = (over: Partial<PlanRow> = {}): PlanRow =>
    ({
      id: 'p',
      name: 'P',
      start_date: '2026-12-07',
      weeks: 4,
      days_per_week: 2,
      status: 'activo',
      ...over,
    }) as PlanRow;
  it('lo que pasa de los días del plan es descanso; sin plan manda la semana', () => {
    expect(weekEntry([row()], profile, '2026-12-08', []).activity).toBe('gimnasio');
    expect(weekEntry([row()], profile, '2026-12-09', []).activity).toBe('descanso');
    expect(weekEntry([], profile, '2026-12-09', []).activity).toBe('gimnasio');
  });
  it('un día ya entrenado cuenta para el tope', () => {
    const done = ['2026-12-09', '2026-12-10'].map((d) => ({ id: d, local_date: d, activity: 'fuerza', rpe: null }));
    expect(weekEntry([row()], profile, '2026-12-08', done).activity).toBe('descanso');
  });
  it('un programa no cambia la semana del perfil: su sesión se abre aparte', () => {
    const p = row({ program: 'cero_a_5k', program_days: '024' } as Partial<PlanRow>);
    expect(weekEntry([p], profile, '2026-12-07', []).activity).toBe('gimnasio');
  });
});
