import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/preact';

const save = vi.hoisted(() => vi.fn(async (..._a: any[]) => {}));
const native = vi.hoisted(() => ({
  available: true,
  status: { supported: true, granted: true, enabled: true },
  on: {} as Record<string, ((x: any) => void) | undefined>,
  scan: vi.fn(async () => {}),
  connect: vi.fn(async (_o: any) => {}),
  disconnect: vi.fn(async () => {}),
}));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: (n: string) => n === 'HeartRate' && native.available,
  },
  registerPlugin: (name: string) =>
    name !== 'HeartRate'
      ? {}
      : {
          status: async () => native.status,
          prepare: async () => native.status,
          scan: native.scan,
          connect: native.connect,
          disconnect: native.disconnect,
          addListener: async (n: string, fn: (x: any) => void) => {
            native.on[n] = fn;
            return {
              remove: async () => {
                if (native.on[n] === fn) native.on[n] = undefined;
              },
            };
          },
        },
}));
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => save(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { clearLocalData, localDb } from '../../src/web/db/local';
import { HR_SENSOR_KEY, NO_STATS, addSample, sessionHr } from '../../src/web/heart-rate';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const draft = {
  date: '2026-12-10',
  suggestionId: 's',
  workout: {
    kind: 'gym',
    activity: 'casa',
    template_id: 't',
    title: 'Fuerza',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [
      {
        exercise_id: 'fx_Dumbbell_Squat',
        name: 'Sentadilla',
        images: [],
        sets: 2,
        reps: 10,
        rir: 2,
        rest_s: 300,
        weight_kg: 10,
      },
    ],
  },
};
const start = async () => {
  const v = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla' });
  return v;
};
const emit = (n: string, x: unknown) =>
  act(async () => {
    native.on[n]!(x);
  });
const beats = async (bpm: number, seconds: number) => {
  for (let i = 0; i < seconds; i++)
    await act(async () => {
      vi.advanceTimersByTime(1000);
      native.on.hr!({ bpm });
    });
};
const clock = () =>
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  native.available = true;
  native.status = { supported: true, granted: true, enabled: true };
  native.on = {};
  for (const f of [save, native.scan, native.connect, native.disconnect]) f.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.meta.put({ key: 'workout_draft', value: draft });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

it('la media pesa el tiempo; huecos largos no inventan pulso y poca cobertura no se guarda', () => {
  let s = addSample(NO_STATS, 100, 0);
  expect(s).toEqual({ sec: 0, sum: 0, max: 100 });
  for (let i = 0; i < 60; i++) s = addSample(s, 100, 1000);
  for (let i = 0; i < 30; i++) s = addSample(s, 160, 2000);
  expect(sessionHr(s, 200)).toEqual({ avg_hr: 130, max_hr: 160 });
  expect(sessionHr(s, 300)).toBeNull();
  expect(addSample(NO_STATS, 100, 600_000).sec).toBe(5);
  expect(sessionHr({ sec: 50, sum: 5000, max: 100 }, 60)).toBeNull();
});

it('sin plugin o sin Bluetooth compatible no aparece nada', async () => {
  native.available = false;
  const v = await start();
  expect(screen.queryByRole('button', { name: /pulso/i })).toBeNull();
  v.unmount();
  native.available = true;
  native.status = { supported: false, granted: false, enabled: false };
  await start();
  await act(async () => {});
  expect(screen.queryByRole('button', { name: /pulso/i })).toBeNull();
});

it('busca, elige el sensor, muestra el pulso y lo recuerda', async () => {
  const v = await start();
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar pulso' }));
  await waitFor(() => expect(native.scan).toHaveBeenCalledOnce());
  await emit('device', { id: 'AA', name: 'Banda' });
  await emit('device', { id: 'AA', name: 'Banda' });
  fireEvent.click(await screen.findByRole('button', { name: 'Banda' }));
  await waitFor(() => expect(native.connect).toHaveBeenCalledWith({ id: 'AA' }));
  await emit('state', { state: 'connected' });
  expect(screen.getByText(/Conectado a/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  await emit('hr', { bpm: 128 });
  expect(screen.getByRole('button', { name: 'Pulso: 128 latidos por minuto' })).toBeTruthy();
  await emit('state', { state: 'connecting' });
  expect(screen.getByRole('button', { name: 'Buscando sensor…' })).toBeTruthy();
  v.unmount();
  expect(native.disconnect).toHaveBeenCalled();
  native.connect.mockClear();
  await start();
  await waitFor(() => expect(native.connect).toHaveBeenCalledWith({ id: 'AA' }));
});

it('sin permiso no pide nada al abrir y lo explica al tocar', async () => {
  localStorage.setItem(HR_SENSOR_KEY, JSON.stringify({ id: 'AA', name: 'Banda' }));
  native.status = { supported: true, granted: false, enabled: false };
  await start();
  fireEvent.click(await screen.findByRole('button', { name: 'Sin pulso' }));
  expect(await screen.findByText(/Enciende el Bluetooth/)).toBeTruthy();
  expect(native.connect).not.toHaveBeenCalled();
});

it('en el descanso dice cuánto bajó; sobrevive a una recarga y guarda media y máximo', async () => {
  localStorage.setItem(HR_SENSOR_KEY, JSON.stringify({ id: 'AA', name: 'Banda' }));
  let v = await start();
  await waitFor(() => expect(native.connect).toHaveBeenCalled());
  clock();
  await emit('state', { state: 'connected' });
  await beats(150, 61);
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  await beats(150, 1);
  await beats(120, 1);
  expect(screen.getByText('Pulso 120 · bajó 30')).toBeTruthy();
  vi.useRealTimers();
  v.unmount();
  v = render(<ReproductorRutina />);
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Terminé la serie/ }));
  expect((await screen.findByText(/Pulso medio/)).textContent).toMatch(/Pulso medio 1(49|50), máximo 150 lpm/);
  fireEvent.click(screen.getByRole('button', { name: /Guardar entreno/ }));
  await waitFor(() => expect(save.mock.calls.find((c) => c[0] === 'workout')?.[1]).toMatchObject({ max_hr: 150 }));
});

it('en pausa se ve pero no suma, y un dato viejo desaparece', async () => {
  localStorage.setItem(HR_SENSOR_KEY, JSON.stringify({ id: 'AA', name: 'Banda' }));
  await start();
  await waitFor(() => expect(native.connect).toHaveBeenCalled());
  clock();
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  await beats(110, 5);
  expect(screen.getByText('110 lpm')).toBeTruthy();
  const state = ((await localDb.meta.get('player:active'))!.value as any).state;
  expect(state.hr.sec).toBe(0);
  await act(async () => {
    vi.advanceTimersByTime(5100);
  });
  expect(screen.queryByText('110 lpm')).toBeNull();
});

it('al cambiar de cuenta se olvida el sensor', async () => {
  localStorage.setItem(HR_SENSOR_KEY, '{"id":"AA","name":"Banda"}');
  await clearLocalData();
  expect(localStorage.getItem(HR_SENSOR_KEY)).toBeNull();
});

it('cerrar la búsqueda sin elegir vuelve al sensor guardado, y una búsqueda vacía termina', async () => {
  localStorage.setItem(HR_SENSOR_KEY, JSON.stringify({ id: 'AA', name: 'Banda' }));
  await start();
  await waitFor(() => expect(native.connect).toHaveBeenCalledOnce());
  await emit('state', { state: 'connected' });
  clock();
  fireEvent.click(screen.getByRole('button', { name: 'Esperando pulso…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Buscar otro sensor' }));
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
  expect(native.scan).toHaveBeenCalledOnce();
  await act(async () => {
    vi.advanceTimersByTime(20_100);
  });
  expect(screen.getByText('No apareció ninguno.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Buscar de nuevo' }));
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
  expect(native.scan).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Buscando cerca…')).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  });
  expect(native.connect).toHaveBeenCalledTimes(2);
});
