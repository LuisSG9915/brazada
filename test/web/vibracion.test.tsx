import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { REST_BREATH_KEY } from '../../src/web/components/RestBreath';
import { HAPTIC_PATTERNS } from '../../src/web/breath/haptics';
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
      {
        exercise_id: 'ex_prensa',
        name: 'Prensa',
        images: ['/p.jpg'],
        sets: 1,
        reps: 10,
        rir: 2,
        rest_s: 45,
        weight_kg: 80,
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

/* ── Respiración y vista previa ── */
const clock = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
};
/** Descanso de 45 s con el reloj simulado desde que empieza. */
const timedRest = async () => {
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Press' });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  await clock(0);
};
const inhales = () => patterns().filter((p) => p === HAPTIC_PATTERNS.inhale).length;

it('guía la respiración: recupera, inhala, exhala y prepárate; cada fase se siente una vez', async () => {
  await timedRest();
  expect(screen.getByText('Recupera el aire')).toBeTruthy();
  await clock(5_200);
  expect(screen.getByText(/^Inhala/)).toBeTruthy();
  expect(inhales()).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  await clock(20_000);
  expect(screen.getByText(/^Inhala/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
  await clock(1_000);
  expect(inhales()).toBe(1);
  await clock(3_500);
  expect(screen.getByText(/^Exhala/)).toBeTruthy();
  await clock(24_000);
  expect(screen.getByText('Prepárate')).toBeTruthy();
});

it('se puede cambiar o quitar, y se recuerda', async () => {
  await timedRest();
  fireEvent.click(screen.getByRole('button', { name: 'Sin guía' }));
  await clock(6_000);
  expect(screen.queryByText(/^Inhala/)).toBeNull();
  expect(localStorage.getItem(REST_BREATH_KEY)).toBe('off');
  fireEvent.click(screen.getByRole('button', { name: 'Suspiro' }));
  await clock(200);
  expect(screen.getByText(/^Inhala/)).toBeTruthy();
});

it('la vista previa sale cerrada en otra serie y abierta al cambiar de ejercicio, sin parar el reloj', async () => {
  await timedRest();
  const see = screen.getByRole('button', { name: 'Ver cómo se hace Press' });
  expect(see.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(see);
  expect(screen.getByRole('list', { name: 'Cómo hacer Press' })).toBeTruthy();
  await clock(10_000);
  expect(screen.getByText('Empiezas en 0:35')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));
  await clock(0);
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  await clock(0);
  expect(screen.getByRole('button', { name: 'Ocultar cómo se hace Prensa' }).getAttribute('aria-expanded')).toBe(
    'true',
  );
  expect(screen.getByRole('list', { name: 'Cómo hacer Prensa' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cambiar Prensa' })).toBeTruthy();
});

const scale = () => document.querySelector<HTMLElement>('.breath-dot')!.style.transform;
it('el círculo crece al inhalar y baja al exhalar', async () => {
  const size = () => Number(scale().match(/scale\((.+)\)/)?.[1]);
  await timedRest();
  await clock(7_900);
  const full = size();
  expect(full).toBeGreaterThan(0.95);
  await clock(4_500);
  expect(size()).toBeLessThan(full);
});

it('con movimiento reducido el círculo se queda quieto y el texto sigue', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  try {
    await timedRest();
    await clock(6_000);
    expect(scale()).toBe('');
    expect(screen.getByText(/^Inhala/)).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('en el cambio de superserie no hay guía, tampoco con +15 s', async () => {
  const [a, b] = draft.workout.gym_exercises;
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      ...draft,
      workout: {
        ...draft.workout,
        gym_exercises: [
          { ...a!, superset_next: true },
          { ...b!, sets: 2 },
        ],
      },
    },
  });
  await timedRest();
  expect(screen.getByText('Cambio')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  await clock(6_000);
  expect(screen.queryByText(/^Inhala|^Exhala/)).toBeNull();
  expect(screen.queryByText(/^Respiración:/)).toBeNull();
});
