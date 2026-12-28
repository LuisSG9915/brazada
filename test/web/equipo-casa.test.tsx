import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', async (orig) => ({ ...(await orig<any>()), apiJson: (...a: any[]) => apiJson(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { addDays } from '../../src/shared/dates';
import { NEEDS } from '../../src/shared/home-gear';
import type { SuggestedWorkout } from '../../src/shared/workout-templates';
import { localDb } from '../../src/web/db/local';
import { loadLibrary } from '../../src/web/picked-session';
import { FichaEjercicio } from '../../src/web/screens/FichaEjercicio';
import { SugerenciaEntreno, buildLocalFallback } from '../../src/web/screens/SugerenciaEntreno';
import { loadSwapOptions } from '../../src/web/swap-options';
import { todayLocal } from '../../src/web/today';
import { seededCatalog } from '../helpers/catalog';
import {
  PARITY_BODY_KG,
  PARITY_DATE,
  PARITY_LOG,
  PARITY_PROFILE,
  PARITY_RECENT,
  PARITY_RECENT_DATE,
  PARITY_RECENT_RESULT,
  PARITY_RESULT,
  PARITY_SWIM,
  PARITY_SWIM_RESULT,
  summary,
} from '../helpers/home-parity';

const saveProfile = (over: object = {}) =>
  localStorage.setItem('brazada.training_profile', JSON.stringify({ ...PARITY_PROFILE, ...over }));

beforeEach(async () => {
  apiJson.mockReset();
  apiJson.mockRejectedValue(new TypeError('offline'));
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.exercises.bulkPut(seededCatalog() as never);
  await localDb.table('body_metric').put({ id: 'b1', local_date: '2026-12-01', weight_kg: PARITY_BODY_KG });
  await localDb.table('workout').put({ id: 'w1', local_date: PARITY_LOG.date, kind: 'gym', duration_min: 45 });
  await localDb
    .table('gym_set')
    .bulkPut([1, 2, 3].map((ord) => ({ ...PARITY_LOG, id: `g${ord}`, workout_id: 'w1', ord })));
  saveProfile();
});
afterEach(cleanup);

it('sin conexión, en casa da lo mismo que el servidor', async () => {
  const { workout } = await buildLocalFallback(PARITY_DATE, { mode: 'auto', duration_min: 45 });
  expect(summary(workout)).toEqual(PARITY_RESULT);
});

it('la víspera de nadar, también', async () => {
  saveProfile(PARITY_SWIM);
  const { workout } = await buildLocalFallback(PARITY_DATE, { mode: 'auto', duration_min: 45 });
  expect(summary(workout)).toEqual(PARITY_SWIM_RESULT);
});

it('con pecho y espalda recientes, también', async () => {
  await localDb.table('workout').put({ id: 'w2', local_date: PARITY_RECENT_DATE, kind: 'gym', duration_min: 45 });
  await localDb.table('gym_set').bulkPut(PARITY_RECENT);
  const { workout } = await buildLocalFallback(PARITY_DATE, { mode: 'auto', duration_min: 45 });
  expect(summary(workout)).toEqual(PARITY_RECENT_RESULT);
});

it('«Cambiar» en casa solo ofrece lo que se puede hacer, con pesos que hay', async () => {
  const { workout } = await buildLocalFallback(PARITY_DATE, { mode: 'auto', duration_min: 45 });
  for (const current of workout.gym_exercises!) {
    const options = await loadSwapOptions(PARITY_DATE, workout, current);
    expect(options.filter((o) => NEEDS[o.exercise_id]).map((o) => o.exercise_id)).toEqual([]);
    for (const o of options)
      if (o.place === 'mancuernas' && o.est_weight_kg != null) expect([5, 8, 15]).toContain(o.est_weight_kg);
  }
});

it('las sesiones listas de casa se pueden hacer; en el gimnasio no se mira el inventario', async () => {
  const home = await loadLibrary(PARITY_DATE);
  const used = (l: typeof home) => l.sessions.flatMap((s) => s.workout?.gym_exercises ?? []).map((e) => e.exercise_id);
  expect(used(home).length).toBeGreaterThan(10);
  expect(used(home).filter((id) => NEEDS[id])).toEqual([]);
  expect(home.gear?.bench).toBe('no');
  saveProfile({
    activities: ['gimnasio'],
    equipment: { ...PARITY_PROFILE.equipment, gimnasio: ['mancuernas', 'barra', 'maquinas', 'poleas'] },
  });
  expect((await loadLibrary(PARITY_DATE)).gear).toBeNull();
});

it('las alternativas de la ficha en casa se pueden hacer', async () => {
  const few = ['fx_Push-Up_Wide', 'fx_Dumbbell_Bench_Press', 'ex_aperturas', 'ex_lagartijas', 'ex_press_banca'];
  await localDb.exercises.clear();
  await localDb.exercises.bulkPut(seededCatalog().filter((e) => few.includes(e.id)) as never);
  render(<FichaEjercicio id="ex_lagartijas" />);
  const section = (await screen.findByRole('heading', { name: 'Alternativas suaves' })).parentElement!;
  expect(within(section).getByRole('link', { name: /Lagartijas abiertas/ })).toBeTruthy();
  expect(within(section).queryByRole('link', { name: /banca|Aperturas|Press de pecho/ })).toBeNull();
});

it('sin conexión, si cambió el equipo se rehace la rutina sin aceptar y no la aceptada', async () => {
  const today = todayLocal();
  const { workout } = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  const [first, ...rest] = workout.gym_exercises!;
  const old: SuggestedWorkout = {
    ...workout,
    gym_exercises: [{ ...first!, exercise_id: 'fx_Dumbbell_Bench_Press', name: 'Press de banca viejo' }, ...rest],
  };
  const cached = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  const put = (accepted: number | null) =>
    localDb.meta.put({
      key: `suggestion:workout:${today}`,
      value: { ...cached, id: 's1', accepted, workout: old, gear_key: 'otro equipo' },
    });
  await put(1);
  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Press de banca viejo')).toBeTruthy();
  cleanup();
  await put(null);
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(new RegExp(first!.name))).toBeTruthy();
  expect(screen.queryByText('Press de banca viejo')).toBeNull();
});

it('sin conexión también es descanso cuando el plan ya cubrió sus días, y se rehace si cambia', async () => {
  const today = todayLocal();
  const plan = { id: 'pl', name: 'P', start_date: addDays(today, -2), weeks: 4, days_per_week: 3, status: 'activo' };
  await localDb.table('plan').put(plan);
  const first = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  expect(first.workout.kind).toBe('gym');
  await localDb.table('plan').put({ ...plan, days_per_week: 2 });
  const rest = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  expect(rest.today_plan?.activity).toBe('descanso');
  expect(rest.workout).toMatchObject({ kind: 'rest', rationale_es: expect.stringMatching(/toca descanso/) });

  await localDb.meta.put({ key: `suggestion:workout:${today}`, value: { ...first, requested: { mode: 'auto' } } });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/toca descanso/)).toBeTruthy();
});

it('al pasar de descanso a entreno sin conexión, conserva los límites que puso el servidor', async () => {
  const today = todayLocal();
  const plan = { id: 'pl', name: 'P', start_date: addDays(today, -2), weeks: 4, days_per_week: 2, status: 'activo' };
  await localDb.table('plan').put(plan);
  const rest = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  expect(rest.workout.kind).toBe('rest');
  const constraints = { ...rest.constraints, codes: ['deuda_sueno', 'hold_progress'], rpe_max: 5 };
  await localDb.meta.put({
    key: `suggestion:workout:${today}`,
    value: { ...rest, constraints, requested: { mode: 'auto' } },
  });
  // El mismo plan con más días: la semana del plan y su ajuste no cambian.
  await localDb.table('plan').put({ ...plan, days_per_week: 7 });
  render(<SugerenciaEntreno />);
  await waitFor(() => expect(document.body.textContent).toMatch(/dormido poco varios días/));
  expect(document.body.textContent).not.toMatch(/toca descanso/);
});

it('sin conexión y sin check-in, cuenta el perfil de salud y lo que ya entrenó hoy', async () => {
  const today = todayLocal();
  const first = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  expect(first.workout.kind).toBe('gym');
  await localDb.meta.put({ key: `suggestion:workout:${today}`, value: { ...first, requested: { mode: 'auto' } } });

  await localDb.table('profile').put({ id: 'profile', conditions: '["embarazo"]', birth_date: '1992-01-01' });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/^Embarazo: pregunta a tu profesional/)).toBeTruthy();
  expect(document.body.textContent).toMatch(/Por lo que marcaste en tu perfil/);
  cleanup();

  // Hacer la rutina sugerida no la cambia; otro entreno muy duro, sí.
  const hard = { id: 'hoy', local_date: today, duration_min: 90, rpe: 9, load_srpe: 810 };
  await localDb.table('workout').put({ ...hard, kind: 'gym' });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(first.workout.title)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ya entrenaste fuerte/);
  cleanup();
  await localDb.table('workout').put({ ...hard, kind: 'other', activity: 'carrera' });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/hoy ya entrenaste fuerte/)).toBeTruthy();
});

it('el dolor de ayer sin contestar sigue contando sin conexión, y al decir cómo sigue se rehace', async () => {
  const today = todayLocal();
  await localDb.table('wellness').put({
    id: addDays(today, -1),
    local_date: addDays(today, -1),
    pain_regions: '[{"region":"espalda_baja","level":8}]',
  });
  // El reloj ya creó el día de hoy.
  await localDb
    .table('wellness')
    .put({ id: today, local_date: today, sleep_h: 8, hrv_ms: 60, source: 'health_connect' });
  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Ayer marcaste: espalda baja/)).toBeTruthy();
  expect(await screen.findByText('Descanso o recuperación activa')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ya no duele' }));
  await waitFor(() => expect(screen.queryByText('Descanso o recuperación activa')).toBeNull());
  expect(screen.queryByText(/Ayer marcaste/)).toBeNull();
  const row = await localDb.table('wellness').get(today);
  expect(row).toMatchObject({ pain_regions: '[]', sleep_h: 8, hrv_ms: 60, source: 'health_connect' });
  expect((await buildLocalFallback(today, { mode: 'auto', duration_min: 45 })).workout.kind).toBe('gym');
});

it('sin conexión, un «No» en el check-in rápido también termina el descanso y conserva la descarga del servidor', async () => {
  const today = todayLocal();
  const pain = [{ region: 'espalda_baja', level: 8 }];
  await localDb.table('wellness').put({ id: today, local_date: today, pain_regions: JSON.stringify(pain) });
  const rest = await buildLocalFallback(today, { mode: 'auto', duration_min: 45 });
  expect(rest.workout.kind).toBe('rest');
  const constraints = {
    ...rest.constraints,
    codes: [...rest.constraints.codes, 'descarga' as const],
    labels_es: [...rest.constraints.labels_es, 'Semana de descarga: 3 semanas seguidas de carga alta'],
    volume_factor: 0.6,
  };
  await localDb.meta.put({
    key: `suggestion:workout:${today}`,
    value: { ...rest, constraints, requested: { mode: 'auto' } },
  });
  await localDb
    .table('wellness')
    .put({ id: today, local_date: today, pain_regions: '[]', sleep_quality: 2, fatigue: 2 });
  render(<SugerenciaEntreno />);
  // Según el día toca otra rutina, y un ejercicio con registro previo también dice «Semana de descarga».
  const limits = await screen.findByLabelText('Restricciones activas');
  expect(within(limits).getByText(/Semana de descarga/)).toBeTruthy();
  expect(screen.queryByText('Descanso o recuperación activa')).toBeNull();
  expect(document.body.textContent).not.toMatch(/Dolor fuerte/);
});
