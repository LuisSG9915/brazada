import 'fake-indexeddb/auto';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async (_t: string, _r: Record<string, unknown>) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));

import { defaultTrainingProfile } from '../../src/shared/training-profile';
import { apiJson } from '../../src/web/api';
import { Plan } from '../../src/web/screens/Plan';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';
import { mondayOf } from '../../src/shared/tdee';

const PERFIL = {
  activities: ['natacion', 'gimnasio'],
  equipment: { natacion: [], gimnasio: [], casa: [] },
  week: [
    { activity: 'natacion', minutes: 60, coach: false },
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'gimnasio', minutes: 45, coach: false },
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'descanso', minutes: 30, coach: false },
    { activity: 'descanso', minutes: 30, coach: false },
  ],
  onboarding_state: 'done',
  updated_at: '2026-12-01T00:00:00Z',
};

afterEach(cleanup);
beforeEach(async () => {
  save.mockClear();
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('sin plan activo muestra solo el formulario de crear', async () => {
  render(<Plan />);
  expect(await screen.findByRole('heading', { name: 'Crear un plan' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Archivar plan' })).toBeNull();
});

it('crear un plan lo guarda activo con nombre, objetivo, semanas y días', async () => {
  render(<Plan />);
  fireEvent.input(await screen.findByLabelText('Nombre'), { target: { value: 'Primavera en forma' } });
  fireEvent.change(screen.getByLabelText('Objetivo (opcional)'), { target: { value: 'rendimiento' } });
  fireEvent.input(screen.getByLabelText('Semanas (1–12)'), { target: { value: '6' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear plan' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'plan',
      expect.objectContaining({
        name: 'Primavera en forma',
        goal: 'rendimiento',
        weeks: 6,
        days_per_week: 3,
        status: 'activo',
        start_date: todayLocal(),
      }),
    ),
  );
});

it('muestra el plan activo: semana actual, foco, avance con entrenos hechos y archivar', async () => {
  const today = todayLocal();
  const monday = mondayOf(today);
  localStorage.setItem('brazada.training_profile', JSON.stringify(PERFIL));
  await localDb.table('plan').put({
    id: 'p1',
    name: 'Primavera',
    goal: 'rendimiento',
    start_date: addDays(monday, -7),
    weeks: 4,
    days_per_week: 3,
    status: 'activo',
    updated_at: '2026-12-01T00:00:00Z',
  });
  await localDb.table('workout').put({
    id: 'w1',
    local_date: monday,
    kind: 'swim',
    activity: 'natacion',
    duration_min: 60,
    updated_at: '2026-12-01T00:00:00Z',
  });
  render(<Plan />);
  expect(await screen.findByText('Primavera')).toBeTruthy();
  expect(screen.getByText(/Semana 2 de 4/)).toBeTruthy();
  expect(screen.getByText(/Rendimiento · del/)).toBeTruthy();
  expect(screen.getByText(/Semana de carga/)).toBeTruthy();
  // El avance llega con los entrenos de la semana desde la base local (asíncrono).
  await waitFor(() => expect(screen.getByText(/Avance:/).textContent).toMatch(/1 de 2 sesiones/)); // lunes hecho; miércoles pendiente
  expect(document.querySelector('.plan-day.done')).toBeTruthy();
  const link = screen.getByRole('link', { name: /Ver rutina/ });
  expect(link.getAttribute('href')).toBe(`/entreno/sugerido?date=${addDays(monday, 2)}&desde=plan`);
  fireEvent.click(screen.getByRole('button', { name: 'Archivar plan' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('plan', expect.objectContaining({ id: 'p1', status: 'archivado' })),
  );
});

it('un plan archivado no se muestra como activo', async () => {
  await localDb.table('plan').put({
    id: 'p1',
    name: 'Viejo',
    goal: null,
    start_date: addDays(todayLocal(), -14),
    weeks: 4,
    days_per_week: 3,
    status: 'archivado',
    updated_at: '2026-12-01T00:00:00Z',
  });
  render(<Plan />);
  expect(await screen.findByRole('heading', { name: 'Crear un plan' })).toBeTruthy();
  expect(screen.queryByText('Viejo')).toBeNull();
});

it('sin perfil de entrenamiento muestra avance por días y no dice Descanso', async () => {
  const today = todayLocal();
  await localDb.table('plan').put({
    id: 'p1',
    name: 'Libre',
    goal: null,
    start_date: today,
    weeks: 4,
    days_per_week: 2,
    status: 'activo',
    updated_at: '2026-12-01T00:00:00Z',
  });
  await localDb.table('workout').put({
    id: 'w1',
    local_date: today,
    kind: 'gym',
    activity: 'fuerza',
    duration_min: 40,
    updated_at: '2026-12-01T00:00:00Z',
  });
  render(<Plan />);
  await waitFor(() => expect(screen.getByText(/Avance:/).textContent).toMatch(/1 de 2 sesiones/));
  expect(screen.getByText(/Entreno registrado/)).toBeTruthy();
  expect(screen.queryByText('Descanso')).toBeNull();
});

describe('plan sin semana configurada', () => {
  const today = todayLocal();
  const PLAN = { id: 'p1', name: 'Mío', goal: null, start_date: today, weeks: 4, days_per_week: 3, status: 'activo' };
  const vacio = { ...defaultTrainingProfile(), onboarding_state: 'skipped', updated_at: 'x' };
  const api = (profile: unknown = vacio) =>
    vi.mocked(apiJson).mockImplementation((async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return { ...JSON.parse(String(init.body)), updated_at: 'y' };
      if (url === '/api/training-profile') {
        if (!profile) throw new TypeError('offline');
        return profile;
      }
      return {};
    }) as never);
  const sent = () =>
    vi
      .mocked(apiJson)
      .mock.calls.filter(([, i]) => (i as RequestInit)?.method === 'PUT')
      .map(([, i]) => JSON.parse(String((i as RequestInit).body)));
  const pick = async (activity = 'gimnasio') =>
    fireEvent.change(await screen.findByLabelText('¿Qué vas a hacer?'), { target: { value: activity } });
  beforeEach(async () => {
    vi.mocked(apiJson).mockReset();
    await localDb.table('plan').put(PLAN);
  });

  it('pregunta los días ahí mismo y los guarda en la semana del perfil', async () => {
    api();
    render(<Plan />);
    await pick();
    expect((screen.getAllByRole('checkbox', { checked: true }) as HTMLElement[]).length).toBe(3);
    fireEvent.click(screen.getByLabelText('martes'));
    fireEvent.change(screen.getByLabelText('Minutos'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar mis días' }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    const [p] = sent();
    expect(p.onboarding_state).toBe('done');
    expect(p.activities).toEqual(['gimnasio']);
    expect(p.week.map((d: any) => d.activity !== 'descanso')).toEqual([true, true, true, false, true, false, false]);
    expect(p.week[1]).toEqual({ activity: 'gimnasio', minutes: 45, coach: false });
    // Eligió cuatro: el plan también, o el cuarto saldría como libre.
    expect(save).toHaveBeenCalledWith('plan', expect.objectContaining({ id: 'p1', days_per_week: 4 }));
    await waitFor(() => expect(screen.queryByLabelText('¿Qué vas a hacer?')).toBeNull());
    expect(screen.getAllByText(/Ver rutina/).length).toBeGreaterThan(0);
  });

  it('si ya había elegido su semana en otro aparato, no la pisa', async () => {
    api();
    render(<Plan />);
    await pick();
    api(PERFIL);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar mis días' }));
    await waitFor(() => expect(screen.queryByLabelText('¿Qué vas a hacer?')).toBeNull());
    expect(sent()).toHaveLength(0);
  });

  it('si falla la conexión lo dice y conserva lo elegido', async () => {
    api();
    render(<Plan />);
    await pick('caminata');
    api(null);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar mis días' }));
    expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
    expect((screen.getByLabelText('¿Qué vas a hacer?') as unknown as HTMLSelectElement).value).toBe('caminata');
    expect(sent()).toHaveLength(0);
  });

  it('con semana configurada, o en un programa, no pregunta', async () => {
    api(PERFIL);
    const { unmount } = render(<Plan />);
    await screen.findByText('Mío');
    await waitFor(() => expect(screen.queryByLabelText('¿Qué vas a hacer?')).toBeNull());
    unmount();
    api();
    await localDb.table('plan').put({ ...PLAN, program: 'cero_a_5k', program_days: '024' });
    render(<Plan />);
    await screen.findAllByText(/De cero a correr/);
    expect(screen.queryByLabelText('¿Qué vas a hacer?')).toBeNull();
  });
});
