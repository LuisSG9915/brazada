import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

/** Un reproductor nativo de mentira que lleva su estado como el de Android. */
const h = vi.hoisted(() => {
  const x = {
    state: { status: 'idle', trackId: null as string | null, volume: 1, sleepAt: null, error: null },
    on: {} as Record<string, Set<(v: any) => void>>,
    controls: [] as any[],
    /** Lo que tarda el puente en contestar qué suena. */
    delay: 0,
    set(change: object) {
      x.state = { ...x.state, ...change };
      x.on.state?.forEach((fn) => fn(x.state));
      return x.state;
    },
  };
  return x;
});
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: (n: string) => n === 'AudioEngine',
  },
  registerPlugin: (name: string) =>
    name !== 'AudioEngine'
      ? {}
      : {
          addListener: async (e: string, fn: (v: any) => void) => {
            (h.on[e] ??= new Set()).add(fn);
            return { remove: async () => void h.on[e]!.delete(fn) };
          },
          play: async (o: any) => h.set({ status: 'playing', trackId: o.id, volume: o.volume }),
          pause: async () => (h.state.status === 'playing' ? h.set({ status: 'paused' }) : h.state),
          resume: async () => (h.state.trackId ? h.set({ status: 'playing' }) : h.state),
          stop: async () => h.set({ status: 'idle', trackId: null }),
          setVolume: async (o: any) => h.set({ volume: o.volume }),
          setSleepTimer: async () => h.state,
          getState: async () => {
            if (h.delay) await new Promise((r) => setTimeout(r, h.delay));
            return h.state;
          },
          setControls: async (c: any) => void h.controls.push(c),
        },
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const press = (action: string) => act(async () => h.on.command?.forEach((fn) => fn({ action })));
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('brazada.player_music', 'marea');
  h.controls.length = 0;
  h.delay = 0;
  h.set({ status: 'idle', trackId: null });
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: '2026-12-10',
      workout: {
        kind: 'gym',
        title: 'Fuerza en casa',
        template_id: 'x',
        target_rpe: 5,
        rationale_es: 'ok',
        gym_exercises: [
          { exercise_id: 'fx_Dumbbell_Squat', name: 'Sentadilla', images: [], sets: 2, reps: 10, rir: 2, rest_s: 45 },
        ],
      },
    },
  });
});
afterEach(cleanup);

it('en un descanso, pausar desde los audífonos detiene la cuenta y la música; seguir las reanuda', async () => {
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla' });
  await vi.waitFor(() => expect(h.state).toMatchObject({ status: 'playing', trackId: 'marea' }));
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  expect(await screen.findByText('Descanso')).toBeTruthy();
  await vi.waitFor(() =>
    expect(h.controls.at(-1)).toMatchObject({ title: expect.stringMatching(/^Descanso/), playing: true }),
  );

  await press('pause');
  await vi.waitFor(() => expect(h.state.status).toBe('paused'));
  await vi.waitFor(() => expect(h.controls.at(-1)).toMatchObject({ playing: false }));
  expect(screen.queryByText('Se pausó la música.')).toBeNull();
  const clock = () => document.body.textContent!.match(/0:\d\d/g)!.join();
  const stopped = clock();
  await act(async () => void (await new Promise((r) => setTimeout(r, 1300))));
  expect(clock()).toBe(stopped);

  await press('play');
  await vi.waitFor(() => expect(h.state.status).toBe('playing'));
  await act(async () => void (await new Promise((r) => setTimeout(r, 1300))));
  expect(clock()).not.toBe(stopped);
});

it('al salir de la rutina suelta los botones y la música', async () => {
  const v = render(<ReproductorRutina />);
  await vi.waitFor(() => expect(h.state.status).toBe('playing'));
  v.unmount();
  await vi.waitFor(() => expect(h.state.status).toBe('idle'));
  await vi.waitFor(() => expect(h.controls.at(-1)).toEqual({ off: true }));
});

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

it('salir mientras el reproductor contesta no deja la música sonando', async () => {
  h.delay = 80;
  const v = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla' });
  await wait(20);
  v.unmount();
  await wait(200);
  expect(h.state.status).toBe('idle');
});

it('pausar mientras el reproductor contesta no deja la música sonando', async () => {
  h.delay = 80;
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla' });
  await wait(20);
  await press('pause');
  await wait(200);
  expect(h.state.status).not.toBe('playing');
  await press('play');
  await wait(200);
  expect(h.state.status).toBe('playing');
});

it('si otra app cortó la música, «sonar» desde los audífonos la reanuda sin pausar el descanso', async () => {
  render(<ReproductorRutina />);
  await vi.waitFor(() => expect(h.state.status).toBe('playing'));
  fireEvent.click(await screen.findByRole('button', { name: /Terminé la serie/ }));
  await screen.findByText('Descanso');
  await act(async () => void h.set({ status: 'paused' }));
  expect(screen.getByText('Se pausó la música.')).toBeTruthy();
  await press('play');
  await vi.waitFor(() => expect(h.state.status).toBe('playing'));
  expect(h.controls.at(-1)).toMatchObject({ playing: true });
  expect(screen.queryByText('Se pausó la música.')).toBeNull();
});
