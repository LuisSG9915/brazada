import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({
  syncNow: vi.fn(async () => ({ sent: 0, received: 0 })),
  processPendingAi: vi.fn(async () => ({})),
}));
vi.mock('../../src/web/image', () => ({
  compressMealPhoto: vi.fn(async () => 'data:image/jpeg;base64,ZmFrZQ=='),
}));

import { Compartir, SHARE_CACHE, SHARED_IMAGE_URL } from '../../src/web/screens/Compartir';
import { takeMealPhoto } from '../../src/web/photo-handoff';
import { LocationProvider } from 'preact-iso';
import { localDb } from '../../src/web/db/local';

function mockCaches(initial?: Map<string, Response>) {
  const store = initial ?? new Map<string, Response>();
  const cacheObj = {
    match: vi.fn(async (key: string) => store.get(key)),
    put: vi.fn(async (key: string | Request, res: Response) => {
      store.set(typeof key === 'string' ? key : key.url, res);
    }),
    delete: vi.fn(async (key: string) => store.delete(key)),
  };
  const cachesMock = {
    open: vi.fn(async (name: string) => {
      expect(name).toBe(SHARE_CACHE);
      return cacheObj;
    }),
  };
  vi.stubGlobal('caches', cachesMock);
  return { store, cacheObj, cachesMock };
}

beforeEach(async () => {
  apiJson.mockReset();
  save.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:shared-preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('muestra estado vacío amable cuando no hay imagen en brazada-share', async () => {
  mockCaches();
  render(<Compartir />);
  expect(await screen.findByText(/No hay ninguna captura pendiente/)).toBeTruthy();
});

it('lee /__shared_image__, analiza como sueño, guarda y limpia el cache temporal', async () => {
  const img = new Response('img', { headers: { 'content-type': 'image/png' } });
  const { cacheObj } = mockCaches(new Map([[SHARED_IMAGE_URL, img]]));
  apiJson.mockResolvedValue({
    sleep_h: 7.5,
    bed_time: '23:15',
    wake_time: '06:45',
    deep_min: 95,
    rem_min: 110,
    light_min: 245,
    awake_min: 15,
    score: 84,
    resting_hr: 54,
    hrv_ms: 62,
    note: 'Buena noche',
  });
  const onDone = vi.fn();

  render(<Compartir onDone={onDone} />);
  expect(await screen.findByAltText('Captura compartida')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Es captura de sueño/ }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/wellness/parse-sleep', expect.objectContaining({ method: 'POST' })),
  );
  expect(await screen.findByText('Resumen de sueño')).toBeTruthy();
  expect(screen.getByText('7 h 30 min')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Guardar sueño' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'wellness',
    expect.objectContaining({ sleep_h: 7.5, resting_hr: 54, source: 'screenshot' }),
  );
  expect(cacheObj.delete).toHaveBeenCalledWith(SHARED_IMAGE_URL);
});

it('analiza como entreno, muestra resumen, guarda workout y limpia el cache temporal', async () => {
  const img = new Response('img', { headers: { 'content-type': 'image/png' } });
  const { cacheObj } = mockCaches(new Map([[SHARED_IMAGE_URL, img]]));
  apiJson.mockResolvedValue({
    activity: 'natacion',
    date: '2026-12-13',
    start_time: '07:00',
    duration_min: 45,
    distance_m: 1800,
    kcal_device: 410,
    avg_hr: 138,
    max_hr: 162,
    steps: null,
    avg_cadence_spm: null,
    ascent_m: null,
    descent_m: null,
    aerobic_te: 3.2,
    anaerobic_te: 0.4,
    vo2max: null,
    recovery_h: 18,
    hr_zones: [5, 10, 20, 8, 2],
    swolf: 42,
    stroke: 'crol',
    note: 'Alberca 25 m',
  });
  const onDone = vi.fn();

  render(<Compartir onDone={onDone} />);
  expect(await screen.findByAltText('Captura compartida')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Es captura de entreno/ }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/workouts/parse-screenshot', expect.objectContaining({ method: 'POST' })),
  );
  expect(await screen.findByText('Resumen de entreno')).toBeTruthy();
  expect(screen.getByText('45 min')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'workout',
    expect.objectContaining({
      kind: 'swim',
      activity: 'natacion',
      duration_min: 45,
      distance_m: 1800,
      kcal_device: 410,
      source: 'screenshot',
    }),
  );
  expect(cacheObj.delete).toHaveBeenCalledWith(SHARED_IMAGE_URL);
});

async function compartirComida(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  history.replaceState(null, '', '/compartir');
  const { cacheObj } = mockCaches(
    new Map([[SHARED_IMAGE_URL, new Response('img', { headers: { 'content-type': 'image/png' } })]]),
  );
  render(
    <LocationProvider>
      <Compartir />
    </LocationProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Es foto de comida' }));
  await waitFor(() => expect(location.pathname).not.toBe('/compartir'));
  expect(cacheObj.delete).toHaveBeenCalledWith(SHARED_IMAGE_URL);
}

it('foto de comida con señal: pasa a Nueva comida para analizarse, sin bandeja', async () => {
  await compartirComida(true);
  expect(location.pathname).toBe('/comida/nueva');
  expect(takeMealPhoto()).toBe('data:image/jpeg;base64,ZmFrZQ==');
  expect(await localDb.pending_ai.count()).toBe(0);
});

it('foto de comida sin señal: queda en la bandeja', async () => {
  await compartirComida(false);
  expect(takeMealPhoto()).toBeNull();
  expect(await localDb.pending_ai.count()).toBe(1);
});
