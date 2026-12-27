import { expect, it } from 'vitest';
import { activePlan, dayEntryOf, trainingForDate, type PlanRow } from '../../src/shared/plan';
import {
  PROGRAM_DAYS_RE,
  PROGRAM_IDS,
  isProgramDay,
  programBlocked,
  programProgress,
  programSession,
  programTotal,
  programWorkoutId,
  spanEs,
} from '../../src/shared/programs';
import { defaultTrainingProfile } from '../../src/shared/training-profile';

const w = (session: number, rpe: number | null = 5, suffix = 'a', local_date = '2026-12-07') => ({
  id: programWorkoutId('p', session, suffix),
  rpe,
  local_date,
  activity: 'carrera',
});
const plan = (o: Partial<PlanRow> = {}): PlanRow => ({
  id: 'p',
  name: 'x',
  goal: null,
  start_date: '2026-12-07',
  weeks: 9,
  days_per_week: 3,
  status: 'activo',
  program: 'cero_a_5k',
  program_days: '135',
  ...o,
});

it('avanza por sesiones hechas; una muy dura se repite una sola vez', () => {
  const p = (ws: ReturnType<typeof w>[]) => programProgress('p', 'cero_a_5k', ws);
  expect(p([])).toEqual({ total: 27, done: 0, next: 1, repeat: false });
  expect(p([w(1), w(2, 9)])).toMatchObject({ done: 1, next: 2, repeat: true });
  expect(p([w(1), w(2, 9), w(2, 10, 'b')])).toMatchObject({ done: 2, next: 3, repeat: false });
  expect(p([{ ...w(1), deleted_at: 'x' } as never])).toMatchObject({ next: 1 });
  expect(programProgress('p', 'cero_a_5k', [{ id: 'otro_s1_a' }, { id: 'p_s0_a' }]).done).toBe(0);
  expect(p(Array.from({ length: 27 }, (_, i) => w(i + 1)))).toMatchObject({ done: 27, next: null });
});

it('todas las sesiones son válidas y correr nunca baja de una semana a otra', () => {
  for (const id of PROGRAM_IDS)
    for (let n = 1; n <= programTotal(id); n++) {
      const s = programSession(id, n);
      expect(s.estimated_duration_min).toBeGreaterThan(10);
      expect(s.estimated_duration_min).toBeLessThan(50);
      expect(s.rationale_es).not.toMatch(/undefined|NaN/);
      expect((s.interval_steps ?? s.gym_exercises)!.length).toBeGreaterThan(2);
    }
  const run = (n: number) =>
    programSession('cero_a_5k', n)
      .interval_steps!.filter((x) => x.name === 'Corre suave')
      .reduce((a, x) => a + x.work_s, 0);
  for (let n = 2; n <= 27; n++) expect(run(n)).toBeGreaterThanOrEqual(run(n - 1));
  expect(run(27)).toBe(1800);
  expect(
    programSession('cero_a_5k', 1)
      .interval_steps!.map((x) => x.work_s)
      .slice(0, 3),
  ).toEqual([300, 60, 90]);
  expect(spanEs(90)).toBe('1 min 30 s');
});

it('el dolor o la fatiga bloquean la sesión que no conviene', () => {
  expect(programBlocked('cero_a_5k', { codes: [] })).toBeNull();
  expect(programBlocked('cero_a_5k', { codes: [] }, ['pantorrilla_izq'])).toMatch(/pierna/);
  expect(programBlocked('primera_dominada', { codes: [] }, ['pantorrilla_izq'])).toBeNull();
  expect(programBlocked('primera_dominada', { codes: [] }, ['hombro_der'])).toMatch(/hombro/);
  expect(programBlocked('primera_dominada', { codes: ['sugerir_descanso'] })).toMatch(/descanso/);
});

it('días del programa', () => {
  for (const ok of ['135', '1', '1234567']) expect(PROGRAM_DAYS_RE.test(ok)).toBe(true);
  for (const bad of ['', '531', '11', '8', '1,3']) expect(PROGRAM_DAYS_RE.test(bad)).toBe(false);
  expect(isProgramDay('135', '2026-12-07')).toBe(true);
  expect(isProgramDay('135', '2026-12-08')).toBe(false);
});

it('el programa manda en sus días aunque no haya perfil; los demás siguen la semana del perfil', () => {
  const profile = {
    ...defaultTrainingProfile(),
    activities: ['natacion' as const],
    updated_at: '',
    week: Array.from({ length: 7 }, () => ({ activity: 'natacion' as const, minutes: 60, coach: false })),
  };
  const mon = trainingForDate(plan(), null, '2026-12-07', []);
  expect(mon).toMatchObject({ kind: 'program', done: false });
  expect(dayEntryOf(mon)).toMatchObject({ activity: 'carrera' });
  expect(trainingForDate(plan(), profile, '2026-12-07', [w(1)])).toMatchObject({ kind: 'program', done: true });
  expect(dayEntryOf(trainingForDate(plan(), profile, '2026-12-08', []))).toMatchObject({ activity: 'natacion' });
  // Un programa atrasado no caduca por calendario.
  expect(trainingForDate(plan(), null, '2027-06-07', [])).toMatchObject({ kind: 'program' });
  // Plan normal de 3 días: el cuarto es descanso.
  const normal = plan({ program: null, program_days: null });
  expect(dayEntryOf(trainingForDate(normal, profile, '2026-12-09', []))!.activity).toBe('natacion');
  expect(dayEntryOf(trainingForDate(normal, profile, '2026-12-10', []))!.activity).toBe('descanso');
});

it('un plan a futuro no tapa al vigente', () => {
  const now = plan({ id: 'a' }),
    later = plan({ id: 'b', start_date: '2027-01-04' });
  expect(activePlan([now, later], '2026-12-10')!.id).toBe('a');
  expect(activePlan([later], '2026-12-10')!.id).toBe('b');
});
