import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async (_t: string, _r: Record<string, unknown>) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));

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
