import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/preact';
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('offline');
  }),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));
import { addDays } from '../../src/shared/dates';
import { mondayOf } from '../../src/shared/tdee';
import { defaultTrainingProfile } from '../../src/shared/training-profile';
import { TrainingWeekCard } from '../../src/web/components/TrainingWeekCard';
import { WeekStreakBadge } from '../../src/web/components/StreakBadge';
import { localDb } from '../../src/web/db/local';
import { TARGETS_KEY, loadTrainingWeek } from '../../src/web/db/training-week';
import { cacheGentleMode } from '../../src/web/gentle-mode';
import { todayLocal } from '../../src/web/today';
import { TP_CACHE_KEY } from '../../src/web/training-profile';
import { setUnits } from '../../src/web/units';
import { loadGoals } from '../../src/web/db/goals';
import { setSyncStatus } from '../../src/web/sync-status';

const today = todayLocal();
const MON = mondayOf(today);
let n = 0;
const W = (date: string, over = {}) => {
  const id = `w${++n}`;
  return localDb
    .table('workout')
    .put({ id, local_date: date, kind: 'gym', activity: 'fuerza', duration_min: 60, source: 'manual', ...over })
    .then(() => id);
};
const setProfile = (days: number) => {
  const p = defaultTrainingProfile();
  localStorage.setItem(
    TP_CACHE_KEY,
    JSON.stringify({
      ...p,
      activities: ['gimnasio'],
      week: p.week.map((d, i) => (i < days ? { ...d, activity: 'gimnasio' } : d)),
      updated_at: 'x',
    }),
  );
};
const card = () => screen.findByRole('region', { name: 'Esta semana' });
const saved = async () => (await localDb.meta.get(TARGETS_KEY))?.value;

beforeEach(async () => {
  cleanup();
  localStorage.clear();
  setUnits('metric');
  cacheGentleMode(false);
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('muestra sesiones, tiempo, meta, racha, lo habitual y series por músculo', async () => {
  setProfile(1);
  await localDb.exercises.put({
    id: 'ex_press_banca',
    name: 'Press de banca',
    muscle_groups: ['pecho'],
    place: 'barra',
    images: [],
  } as any);
  for (const k of [-3, -2, -1]) await W(addDays(MON, 7 * k));
  const id = await W(today, { duration_min: 75 });
  await localDb.table('gym_set').bulkPut(
    [1, 2].map((i) => ({
      id: `s${i}`,
      workout_id: id,
      ord: i,
      exercise_id: 'ex_press_banca',
      reps: 8,
      weight_kg: 60,
    })),
  );
  render(<TrainingWeekCard />);
  const c = await card();
  await waitFor(() => expect(c.textContent).toContain('Pecho2'));
  expect(c.textContent).toContain('Sesiones1');
  expect(c.textContent).toContain('1 h 15 min');
  expect(c.textContent).toContain('Semana cumplida');
  expect(c.textContent).toContain('Racha: 4 semanas cumplidas');
  expect(c.textContent).toContain('Lo habitual: 1 sesión y 60 min por semana');
});

it('quien solo nada ve su distancia y nada de músculos', async () => {
  setUnits('imperial');
  await W(today, { kind: 'swim', activity: 'natacion', distance_m: 914 });
  render(<TrainingWeekCard />);
  const c = await card();
  await waitFor(() => expect(c.textContent).toContain('1,000 yd'));
  expect(c.textContent).not.toContain('músculo');
});

it('pesas del reloj sin series lo dicen; sin entrenos ofrece empezar', async () => {
  await W(today, { source: 'health_connect' });
  render(<TrainingWeekCard />);
  expect(await screen.findByText('Tus pesas de esta semana no tienen series registradas.')).toBeTruthy();
  cleanup();
  await localDb.table('workout').clear();
  render(<TrainingWeekCard />);
  expect(await screen.findByText('Aún no hay entrenos esta semana.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ver qué toca hoy' }).getAttribute('href')).toBe('/entreno/sugerido');
});

it('en modo suave no hay meta, racha ni comparación', async () => {
  setProfile(1);
  cacheGentleMode(true);
  for (const k of [-3, -2, -1, 0]) await W(addDays(MON, 7 * k));
  render(<TrainingWeekCard />);
  const c = await card();
  await waitFor(() => expect(c.textContent).toContain('Sesiones1'));
  expect(c.textContent).not.toMatch(/cumplida|habitual|días con entreno/);
  const v = render(<WeekStreakBadge weeks={4} />);
  expect(v.container.textContent).toBe('');
});

it('bajar los días aplica ya, subirlos espera al lunes, y sin perfil no se guarda nada', async () => {
  await loadTrainingWeek(today);
  expect(await saved()).toBeUndefined();
  setProfile(4);
  expect((await loadTrainingWeek(today)).streak?.target).toBe(4);
  setProfile(6);
  expect((await loadTrainingWeek(today)).streak?.target).toBe(4);
  setProfile(2);
  expect((await loadTrainingWeek(today)).streak?.target).toBe(2);
  expect(await saved()).toEqual({ [MON]: { n: 2, by: 'dias', source: 'perfil', walks: false } });
  localStorage.removeItem(TP_CACHE_KEY);
  expect((await loadTrainingWeek(today)).streak?.target).toBe(2);
});

it('la insignia dice semanas y no aparece en cero', () => {
  render(<WeekStreakBadge weeks={3} />);
  expect(screen.getByRole('link', { name: 'Constancia: 3 semanas cumplidas' }).textContent).toBe('3semanas cumplidas');
  cleanup();
  expect(render(<WeekStreakBadge weeks={0} />).container.textContent).toBe('');
});

it('cumplir la meta semanal no deshace la semana ni la racha', async () => {
  setProfile(0);
  await localDb.table('goal').put({
    id: 'g',
    kind: 'weekly',
    target_value: 1,
    target_weeks: 3,
    start_value: 0,
    start_date: addDays(MON, -21),
    completed_at: null,
  });
  for (const k of [-2, -1, 0]) await W(addDays(MON, 7 * k));
  expect((await loadTrainingWeek(today)).streak).toMatchObject({ weeks: 3, target: 1, by: 'entrenos' });
  expect((await loadGoals(today)).justReached).toHaveLength(1);
  expect((await loadTrainingWeek(today)).streak).toMatchObject({ weeks: 3, target: 1, by: 'entrenos' });
});

it('se actualiza cuando termina una sincronización', async () => {
  render(<TrainingWeekCard />);
  await screen.findByText('Aún no hay entrenos esta semana.');
  await W(today);
  setSyncStatus({ lastOkAt: Date.now() } as never);
  await waitFor(() => expect(screen.queryByText('Aún no hay entrenos esta semana.')).toBeNull());
});

it('una sesión solo de estiramientos o bloques no dice que faltan series', async () => {
  const id = await W(today);
  await localDb
    .table('gym_set')
    .put({ id: 'b', workout_id: id, ord: 1, exercise_id: 'x', reps: null, block: 'cardio', duration_s: 30 });
  render(<TrainingWeekCard />);
  const c = await card();
  await waitFor(() => expect(c.textContent).toContain('Sesiones1'));
  expect(c.textContent).not.toContain('series registradas');
});
