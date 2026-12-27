import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
vi.mock('../../src/web/image', async (orig) => ({
  ...(await orig<any>()),
  compressScreenshot: vi.fn(async () => 'data:image/webp;base64,AAAA'),
}));

import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { localDb } from '../../src/web/db/local';

const WALK = {
  activity: 'caminata',
  date: '2026-12-09',
  start_time: '07:58',
  duration_min: 50.45,
  distance_m: 3010,
  kcal_device: 407,
  avg_hr: 151,
  max_hr: 189,
  steps: 3006,
  avg_cadence_spm: 59,
  ascent_m: 81.2,
  descent_m: 45.3,
  aerobic_te: 3.1,
  anaerobic_te: 1.3,
  vo2max: 41,
  recovery_h: 21,
  hr_zones: [17, 15, 4, 2, 0.5],
  swolf: null,
  stroke: null,
  note: null,
};

beforeEach(async () => {
  save.mockClear();
  localStorage.clear();
  apiJson.mockReset();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('captura de Huawei Health: prellena caminata y guarda los datos del reloj', async () => {
  apiJson.mockResolvedValue(WALK);
  render(<NuevoEntreno />);
  const input = screen.getByLabelText('Subir captura del reloj (Huawei Health, opcional)') as HTMLInputElement;
  Object.defineProperty(input, 'files', {
    value: [new File(['png'], 'w.png', { type: 'image/png' })],
    configurable: true,
  });
  fireEvent.change(input);

  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/workouts/parse-screenshot', expect.objectContaining({ method: 'POST' })),
  );
  await waitFor(() => expect((screen.getByLabelText('Distancia (km)') as HTMLInputElement).value).toBe('3.01'));
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('50');
  expect(screen.getByText(/VO2 máx: 41/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Guardarlo en ese día' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({
        local_date: '2026-12-09',
        kind: 'other',
        activity: 'caminata',
        duration_min: 50,
        distance_m: 3010,
        avg_hr: 151,
        kcal_device: 407,
        max_hr: 189,
        steps: 3006,
        vo2max: 41,
        recovery_h: 21,
        hr_zones: '[17,15,4,2,0.5]',
        rpe: 5,
        source: 'screenshot',
      }),
    ),
  );
});

it('la captura de una máquina, que el lector llama «otro», conserva la máquina elegida', async () => {
  await localDb.exercises.put({
    id: 'fx_Elliptical_Trainer',
    name: 'Elíptica',
    muscle_groups: ['cardio'],
    place: 'gimnasio',
    images: [],
  } as never);
  history.replaceState(null, '', '/entreno/nuevo?tab=otro&act=cardio&ejercicio=fx_Elliptical_Trainer');
  apiJson.mockResolvedValue({ ...WALK, activity: 'otro', distance_m: null, date: null });
  try {
    render(<NuevoEntreno />);
    await screen.findByText('Elíptica');
    const input = screen.getByLabelText('Subir captura del reloj (Huawei Health, opcional)') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['png'], 'w.png', { type: 'image/png' })],
      configurable: true,
    });
    fireEvent.change(input);
    await waitFor(() => expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('50'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        'workout',
        expect.objectContaining({ activity: 'cardio', title: 'Elíptica', avg_hr: 151 }),
      ),
    );
  } finally {
    history.replaceState(null, '', '/');
  }
});
