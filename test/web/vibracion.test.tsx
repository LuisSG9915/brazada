import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { REST_END, REST_START, loadVibrate, playGo, playTick, saveVibrate, vibrate } from '../../src/web/workout-audio';

const motor = vi.fn((..._a: unknown[]) => true);
const patterns = () => motor.mock.calls.map((c) => c[0]);
const draft = {
  date: '2026-12-10',
  suggestionId: 's',
  workout: {
    kind: 'gym',
    activity: 'gimnasio',
    template_id: 't',
    title: 'Fuerza',
    focus: 'x',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [
      {
        exercise_id: 'ex_press_banca',
        name: 'Press',
        images: [],
        sets: 2,
        reps: 10,
        rir: 2,
        rest_s: 45,
        weight_kg: 40,
      },
    ],
  },
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  motor.mockClear();
  (navigator as any).vibrate = motor;
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.meta.put({ key: 'workout_draft', value: draft });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (navigator as any).vibrate;
});

it('en silencio vibra; con «Vibrar» apagado no vibra en ningún modo', () => {
  expect(loadVibrate()).toBe(true);
  playTick('mute');
  playGo('mute');
  playGo('mute', 'pool');
  expect(motor).toHaveBeenCalledTimes(3);
  saveVibrate(false);
  motor.mockClear();
  playTick('mute');
  playGo('voice');
  playGo('beeps', 'pool');
  vibrate(35);
  expect(motor).not.toHaveBeenCalled();
});

const rest = async () => {
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Press' });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  await screen.findByRole('region', { name: 'Descanso' });
};

it('vibra al empezar el descanso, una sola vez aunque se pause o se agregue tiempo', async () => {
  localStorage.setItem('brazada.player_sound', 'mute');
  await rest();
  expect(patterns().filter((p) => p === REST_START)).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
  expect(patterns().filter((p) => p === REST_START)).toHaveLength(1);
});

it('al terminar el descanso vibra más fuerte, y es lo último que suena', async () => {
  localStorage.setItem('brazada.player_sound', 'mute');
  await rest();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  // El intervalo se crea con el reloj ya simulado al cambiar el tiempo.
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  await act(async () => {
    vi.advanceTimersByTime(61_000);
  });
  expect(patterns()).toContain(REST_END);
  expect(REST_END.reduce((a, b) => a + b, 0)).toBeGreaterThan(1000);
  expect(patterns().at(-1)).toBe(REST_END);
});

it('sin motor de vibración no hay interruptor y se explica', async () => {
  delete (navigator as any).vibrate;
  await rest();
  expect(screen.queryByRole('checkbox', { name: 'Vibrar' })).toBeNull();
  expect(screen.getByText('Este teléfono o navegador no deja vibrar.')).toBeTruthy();
});
