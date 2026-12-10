import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { localDb } from '../../src/web/db/local';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { SugerenciaEntreno } from '../../src/web/screens/SugerenciaEntreno';
import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { todayLocal } from '../../src/web/today';

const swimResponse = {
  id: 'sug_1',
  for_date: '2026-12-10',
  accepted: null,
  source: 'ai',
  pool_length_m: 25,
  has_checkin: true,
  readiness: {
    sleep_h: 7.4,
    hooper: 11,
    acwr: 1.05,
    acute_7d: 800,
    chronic_28d: 760,
    pain: [{ region: 'hombro_der', level: 3 }],
    high_rpe_streak: 0,
    gym_upper_push_yesterday: false,
    last_workout: null,
    median_swim_m: 1500,
    has_gym_history: true,
  },
  constraints: {
    codes: ['sin_paletas'],
    labels_es: ['Hombro sensible: sin paletas, volumen −10 %'],
    volume_factor: 0.9,
    rpe_max: 9,
  },
  workout: {
    kind: 'swim',
    template_id: 'swim_aer_01',
    title: 'Aeróbico en series de 100 m',
    focus: 'aerobico',
    estimated_duration_min: 38,
    target_rpe: 5,
    total_distance_m: 1500,
    rationale_es: 'Hombro derecho en 3/10: sin paletas, volumen −10 %.',
    swim_blocks: [
      { block: 'calentamiento', reps: 3, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      { block: 'principal', reps: 10, distance_m: 100, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      { block: 'afloje', reps: 2, distance_m: 100, stroke: 'dorso', rest_s: 15, send_off_s: null, equipment: [] },
    ],
  },
};

const gymResponse = {
  ...swimResponse,
  id: 'sug_2',
  workout: {
    kind: 'gym',
    template_id: 'gym_casa_fuerza_core',
    title: 'Fuerza y core en casa',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'Sesión sin equipo en casa.',
    gym_exercises: [
      { exercise_id: 'ex_plancha', name: 'Plancha', images: ['/ex/Plank/0.jpg', '/ex/Plank/1.jpg'], sets: 3, reps: 40, rir: 2, rest_s: 45 },
      { exercise_id: 'fx_Dead_Bug', name: 'Dead bug', images: ['/ex/Dead_Bug/0.jpg', '/ex/Dead_Bug/1.jpg'], sets: 3, reps: 12, rir: 3, rest_s: 45 },
      { exercise_id: 'ex_bird_dog', name: 'Bird dog', images: [], sets: 3, reps: 12, rir: 3, rest_s: 45 },
    ],
  },
};

beforeEach(async () => {
  apiJson.mockReset();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  window.history.replaceState(null, '', '/entreno/sugerido');
});

it('auto-genera sugerencia cuando GET devuelve null y muestra estado y bloques de nado', async () => {
  apiJson
    .mockResolvedValueOnce({
      date: '2026-12-10',
      pool_length_m: 25,
      has_checkin: true,
      readiness: swimResponse.readiness,
      constraints: swimResponse.constraints,
      suggestion: null,
    })
    .mockResolvedValueOnce(swimResponse);

  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();
  expect(screen.getByText(/Hombro sensible: sin paletas/)).toBeTruthy();
  expect(screen.getByText('10×100 m')).toBeTruthy();
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/workout', expect.objectContaining({ method: 'POST' }));
});

it('permite cambiar a Ejercicios en Casa y regenerar mostrando imágenes del ejercicio', async () => {
  apiJson
    .mockResolvedValueOnce({
      date: '2026-12-10',
      pool_length_m: 25,
      has_checkin: true,
      readiness: swimResponse.readiness,
      constraints: swimResponse.constraints,
      suggestion: swimResponse,
    })
    .mockResolvedValueOnce(gymResponse);

  render(<SugerenciaEntreno />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();

  fireEvent.click(screen.getByRole('radio', { name: 'Ejercicios' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Casa' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar sugerencia' }));

  expect(await screen.findByText('Fuerza y core en casa')).toBeTruthy();
  expect(screen.getByText('Plancha')).toBeTruthy();
  expect(screen.getAllByAltText(/Plancha:/)[0].getAttribute('src')).toBe('/ex/Plank/0.jpg');
});

it('Usar este entreno guarda el borrador y NuevoEntreno ?draft=1 lo pre-llena ajustando largos a alberca de 50 m', async () => {
  apiJson.mockResolvedValue({
    date: '2026-12-10',
    pool_length_m: 50,
    has_checkin: true,
    readiness: swimResponse.readiness,
    constraints: swimResponse.constraints,
    suggestion: { ...swimResponse, id: 'sug_50', accepted: null, created_at: '2026-12-10T10:00:00Z' },
  });

  const onUseDraft = vi.fn();
  render(<SugerenciaEntreno onUseDraft={onUseDraft} />);
  expect(await screen.findByText('Aeróbico en series de 100 m')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Usar este entreno/ }));
  await waitFor(() => expect(onUseDraft).toHaveBeenCalledWith('/entreno/nuevo?draft=1'));
  expect(apiJson).toHaveBeenCalledWith('/api/suggestions/sug_50', {
    method: 'PATCH',
    body: JSON.stringify({ accepted: 1 }),
  });

  // Simular navegación a /entreno/nuevo?draft=1 con alberca de 50 m
  await localDb.table('profile').put({ id: 'profile', pool_length_m: 50 });
  window.history.replaceState(null, '', '/entreno/nuevo?draft=1');
  render(<NuevoEntreno />);

  expect(await screen.findByText(/Cargado desde tu sugerencia/)).toBeTruthy();
  // 100 m en alberca de 50 m = 2 largos por repetición
  expect((screen.getByLabelText('Repeticiones, serie 2') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('Largos por repetición, serie 2') as HTMLInputElement).value).toBe('2');
  expect((screen.getByLabelText('Notas') as HTMLTextAreaElement).value).toBe('Aeróbico en series de 100 m');
});

it('sin conexión genera sugerencia determinística local con datos de IndexedDB', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  const d = todayLocal();
  await localDb.table('wellness').put({
    id: d,
    local_date: d,
    sleep_h: 5.2,
    hooper: 21,
  });

  render(<SugerenciaEntreno />);
  expect(await screen.findByText(/Sin conexión: usando cálculo local/)).toBeTruthy();
  expect(screen.getAllByText(/Solo técnica o recuperación/).length).toBeGreaterThanOrEqual(1);
});
