import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

/** Lo que pidió decir la rutina, y si en ese momento estaba permitido. */
const h = vi.hoisted(() => ({ said: [] as string[], ready: true }));
vi.mock('../../src/web/motivation', async (orig) => ({
  ...(await orig<any>()),
  motivationReady: () => h.ready,
  createMotivator: (allowed: () => boolean) => ({
    say: async (m: string) => {
      if (allowed()) h.said.push(m);
      return allowed();
    },
    newSet: () => {},
    newRest: () => {},
  }),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

const prefetched = vi.hoisted(() => [] as string[][]);
vi.mock('../../src/web/voz-clips', async (orig) => ({
  ...(await orig<any>()),
  prefetchClips: async (t: string[]) => void prefetched.push(t),
}));

import { MOTIVATION } from '../../src/shared/motivation';
import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const draft = (reps = 40, exercise_id = 'ex_plancha', sets = 2) => ({
  date: '2026-12-10',
  workout: {
    kind: 'gym',
    activity: 'casa',
    template_id: 'x',
    title: 'Fuerza en casa',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [{ exercise_id, name: 'Plancha', images: [], sets, reps, rir: 2, rest_s: 45 }],
  },
});
const open = async (d = draft()) => {
  await localDb.meta.put({ key: 'workout_draft', value: d });
  const v = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  return v;
};
const fake = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
const go = async (s: number) => {
  for (let i = 0; i < s * 4; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(250)));
};
const count = (m: string) => h.said.filter((x) => x === m).length;

beforeEach(async () => {
  h.said.length = 0;
  h.ready = true;
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('brazada.player_sound', 'voice');
  localStorage.setItem('brazada.player_motivation', '1');
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('arranque solo al abrir una rutina nueva, no al recuperarla', async () => {
  const v = await open();
  await vi.waitFor(() => expect(h.said).toEqual(['arranque']));
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await act(async () => void (await new Promise((r) => setTimeout(r, 1200))));
  v.unmount();
  h.said.length = 0;
  await open();
  await act(async () => void (await new Promise((r) => setTimeout(r, 200))));
  expect(h.said).not.toContain('arranque');
});

it('en una plancha de 40 s, esfuerzo hacia el segundo 16; en el descanso, después de las instrucciones', async () => {
  await open();
  fake();
  h.said.length = 0;
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await go(5 + 15);
  expect(count('esfuerzo')).toBe(0);
  await go(3);
  expect(count('esfuerzo')).toBeGreaterThan(0);
  await go(25);
  expect(screen.getByText('Descanso')).toBeTruthy();
  h.said.length = 0;
  await go(4);
  expect(count('descanso')).toBe(0);
  await go(10);
  expect(count('descanso')).toBeGreaterThan(0);
});

it('una meta corta por tiempo no lleva frase', async () => {
  await open(draft(20));
  fake();
  fireEvent.click(screen.getByRole('button', { name: /Empezar 20 s/ }));
  await go(24);
  expect(count('esfuerzo')).toBe(0);
});

it('cierre al completar la rutina', async () => {
  await open(draft(20, 'ex_plancha', 1));
  fake();
  fireEvent.click(screen.getByRole('button', { name: /Empezar 20 s/ }));
  await go(60);
  expect(count('cierre')).toBe(1);
});

it('terminar antes no lleva cierre, aunque falte poco', async () => {
  await open(draft(20, 'ex_plancha', 4));
  fake();
  for (let set = 0; set < 3; set++) {
    fireEvent.click(screen.getByRole('button', { name: /Empezar 20 s/ }));
    await go(27);
    fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));
    await go(1);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Salir de la rutina' }));
  fireEvent.click(screen.getByRole('button', { name: 'Terminar y revisar' }));
  await go(3);
  expect(screen.getByText(/Resumen/)).toBeTruthy();
  expect(count('cierre')).toBe(0);
}, 20_000);

for (const [name, setup] of [
  ['apagada', () => localStorage.removeItem('brazada.player_motivation')],
  ['con pitidos', () => localStorage.setItem('brazada.player_sound', 'beeps')],
  ['con silbato fuerte', () => localStorage.setItem('brazada.player_audio_profile', 'pool')],
  ['en modo suave', () => localStorage.setItem('brazada.gentle_mode', '1')],
  ['sin clips', () => (h.ready = false)],
] as const)
  it(`${name} no dice nada`, async () => {
    setup();
    await open();
    fake();
    fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
    await go(30);
    expect(h.said).toEqual([]);
  });

it('en pausa se calla', async () => {
  await open();
  fake();
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await go(8);
  h.said.length = 0;
  fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
  await go(30);
  expect(h.said).toEqual([]);
});

it('el ajuste empieza apagado, se recuerda, y no aparece en modo suave ni sin clips', async () => {
  localStorage.removeItem('brazada.player_motivation');
  await open();
  const box = screen.getByRole('checkbox', { name: 'Voz motivadora' }) as HTMLInputElement;
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(localStorage.getItem('brazada.player_motivation')).toBe('1');
  cleanup();
  h.ready = false;
  await open();
  expect(screen.queryByRole('checkbox', { name: 'Voz motivadora' })).toBeNull();
  cleanup();
  h.ready = true;
  localStorage.setItem('brazada.gentle_mode', '1');
  await open();
  expect(screen.queryByRole('checkbox', { name: 'Voz motivadora' })).toBeNull();
});

it('las instrucciones se descargan antes que las frases de ánimo', async () => {
  prefetched.length = 0;
  await open();
  await vi.waitFor(() => expect(prefetched.length).toBeGreaterThan(0));
  const list = prefetched.at(-1)!;
  const phrases: string[] = Object.values(MOTIVATION).flat();
  const first = list.findIndex((t) => phrases.includes(t));
  expect(first).toBeGreaterThan(list.indexOf('Sigue Plancha.'));
  expect(list.slice(first)).toEqual(phrases);
});
