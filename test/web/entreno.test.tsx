import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { totalDistance } from '../../src/web/screens/NuevoEntreno';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(async () => [{ id: 'ex_press_banca', name: 'Press de banca', muscle_groups: ['pecho'] }]), apiFetch: vi.fn() }));

import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { CheckIn } from '../../src/web/screens/CheckIn';

beforeEach(() => save.mockClear());

it('6 × 100 m + 4 × 50 m → 800 m', () => {
  expect(totalDistance([{ reps: 6, distance_m: 100 }, { reps: 4, distance_m: 50 }])).toBe(800);
});

it('natación rápida guarda el workout con tiempo en movimiento', async () => {
  render(<NuevoEntreno />);
  const set = (label: string, v: string) => fireEvent.input(screen.getByLabelText(label), { target: { value: v } });
  set('Duración (min)', '52');
  set('Tiempo nadando (min)', '43');
  set('Distancia (m)', '2000');
  set('SWOLF', '41');
  fireEvent.input(screen.getByLabelText('Esfuerzo (RPE)'), { target: { value: '6' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({
    kind: 'swim', duration_min: 52, moving_min: 43, distance_m: 2000, swolf: 41, rpe: 6, stroke: 'crol', local_date: expect.any(String), id: expect.any(String),
  })));
});

it('natación detallada: la distancia sale de las series y se guardan los sets', async () => {
  render(<NuevoEntreno />);
  fireEvent.click(screen.getByRole('tab', { name: 'Series' }));
  fireEvent.input(screen.getByLabelText('Duración (min)'), { target: { value: '45' } });
  fireEvent.input(screen.getByLabelText('Repeticiones serie 1'), { target: { value: '6' } });
  fireEvent.input(screen.getByLabelText('Metros serie 1'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Agregar serie' }));
  fireEvent.input(screen.getByLabelText('Repeticiones serie 2'), { target: { value: '4' } });
  fireEvent.input(screen.getByLabelText('Metros serie 2'), { target: { value: '50' } });
  expect(screen.getByText(/800 m/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({ distance_m: 800 })));
  const sets = save.mock.calls.filter((c: any[]) => c[0] === 'swim_set').map((c: any[]) => c[1]);
  expect(sets).toEqual([expect.objectContaining({ ord: 1, reps: 6, distance_m: 100 }), expect.objectContaining({ ord: 2, reps: 4, distance_m: 50 })]);
});

it('check-in con peso guarda wellness y body_metric', async () => {
  render(<CheckIn />);
  for (const [name, v] of [['Calidad del sueño', '3'], ['Fatiga', '4'], ['Estrés', '2'], ['Dolor muscular', '5']]) {
    fireEvent.click(screen.getByRole('radio', { name: `${name}: ${v}` }));
  }
  fireEvent.input(screen.getByLabelText('Horas de sueño'), { target: { value: '7.25' } });
  fireEvent.input(screen.getByLabelText('Peso (kg, opcional)'), { target: { value: '79.8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({ sleep_quality: 3, fatigue: 4, stress: 2, soreness: 5, sleep_h: 7.25, local_date: expect.any(String) })));
  expect(save).toHaveBeenCalledWith('body_metric', expect.objectContaining({ weight_kg: 79.8 }));
});

it('check-in sin peso no crea body_metric', async () => {
  render(<CheckIn />);
  fireEvent.click(screen.getByRole('radio', { name: 'Fatiga: 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('wellness', expect.anything()));
  expect(save.mock.calls.some((c: any[]) => c[0] === 'body_metric')).toBe(false);
});

it('check-in guarda dolor por región', async () => {
  render(<CheckIn />);
  fireEvent.input(screen.getByLabelText('Hombro derecho'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({ pain_regions: JSON.stringify([{ region: 'hombro_der', level: 4 }]) })));
});
