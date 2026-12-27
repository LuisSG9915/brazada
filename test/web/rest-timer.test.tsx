import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/preact';

const native = vi.hoisted(() => ({
  available: true,
  sync: vi.fn(async (_s: any) => ({ active: true, canAlert: true })),
  stop: vi.fn(async () => {}),
  display: 'granted',
  request: vi.fn(async () => ({ display: 'granted' })),
}));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: (n: string) => n === 'RestTimer' && native.available,
  },
  registerPlugin: (name: string) => (name === 'RestTimer' ? { sync: native.sync, stop: native.stop } : {}),
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: native.display }),
    requestPermissions: native.request,
  },
}));
const audio = vi.hoisted(() => ({ playGo: vi.fn() }));
vi.mock('../../src/web/workout-audio', async (orig) => ({ ...(await orig<any>()), playGo: audio.playGo }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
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
        sets: 3,
        reps: 10,
        rir: 2,
        rest_s: 45,
        weight_kg: 10,
      },
    ],
  },
};
const visibility = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: v });
  document.dispatchEvent(new Event('visibilitychange'));
};
const last = () => native.sync.mock.calls.at(-1)![0];
const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
const pass = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
};

async function toRest() {
  await localDb.meta.put({ key: 'workout_draft', value: draft });
  const view = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla' });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  await flush();
  return view;
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  native.available = true;
  native.display = 'granted';
  native.sync.mockClear();
  native.stop.mockClear();
  native.request.mockClear();
  audio.playGo.mockClear();
  native.sync.mockImplementation(async () => ({ active: true, canAlert: true }));
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  visibility('visible');
});

it('manda el descanso con la serie y el peso que siguen; +15 s y pausa lo actualizan', async () => {
  await toRest();
  expect(last()).toMatchObject({ state: 'rest', title: 'Descanso', alert: true, mute: false });
  expect(last().remainingMs).toBeGreaterThan(44_000);
  expect(last().text).toBe('Sentadilla · Serie 2 de 3 · 10 kg');
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  await flush();
  expect(last().remainingMs).toBeGreaterThan(59_000);
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  await flush();
  expect(last()).toMatchObject({ state: 'paused', title: 'Descanso en pausa · 1:00' });
});

it('oculta y con aviso nativo: la web calla y la serie espera a que vuelvas', async () => {
  await toRest();
  visibility('hidden');
  await pass(50_000);
  expect(audio.playGo).not.toHaveBeenCalled();
  expect(last().state).toBe('rest');
  await act(async () => {
    visibility('visible');
  });
  await flush();
  expect(audio.playGo).not.toHaveBeenCalled();
  expect(screen.getByText('Serie 2 de 3')).toBeTruthy();
  expect(last().state).toBe('work');
});

it('sin aviso nativo posible, la web avisa como antes aunque esté oculta', async () => {
  native.sync.mockImplementation(async () => ({ active: true, canAlert: false }));
  await toRest();
  visibility('hidden');
  await pass(46_000);
  expect(audio.playGo).toHaveBeenCalled();
});

it('un APK sin el plugin no lo llama y sigue avisando', async () => {
  native.available = false;
  await toRest();
  await pass(46_000);
  expect(native.sync).not.toHaveBeenCalled();
  expect(audio.playGo).toHaveBeenCalled();
});

it('al salir de la rutina quita la notificación', async () => {
  const view = await toRest();
  native.stop.mockClear();
  vi.useRealTimers();
  view.unmount();
  await vi.waitFor(() => expect(native.stop).toHaveBeenCalled());
});

it('ofrece pedir el permiso solo si todavía se puede', async () => {
  native.display = 'prompt';
  await toRest();
  fireEvent.click(screen.getByRole('button', { name: 'Avisarme con el teléfono bloqueado' }));
  await flush();
  expect(native.request).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Avisarme con el teléfono bloqueado' })).toBeNull();
});

it('el aviso con el teléfono bloqueado lleva si vibra, aparte del silencio', async () => {
  (navigator as any).vibrate = () => true;
  await toRest();
  expect(last()).toMatchObject({ mute: false, vibrate: true });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Vibrar' }));
  await flush();
  expect(last()).toMatchObject({ mute: false, vibrate: false });
  delete (navigator as any).vibrate;
});
