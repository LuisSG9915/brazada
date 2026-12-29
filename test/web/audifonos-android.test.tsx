import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/preact';

const native = vi.hoisted(() => ({ on: true, audio: false }));
vi.mock('@capacitor/core', async (orig) => {
  const real = await orig<any>();
  return {
    ...real,
    Capacitor: {
      ...real.Capacitor,
      isNativePlatform: () => native.on,
      isPluginAvailable: (n: string) => n === 'AudioEngine' && native.audio,
    },
  };
});
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorPiscina, type SwimDraft } from '../../src/web/screens/ReproductorPiscina';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { loadMediaKeys, saveMediaKeys } from '../../src/web/workout-audio';

const NAME = /Controlar con audífonos/;
const gym = {
  kind: 'gym',
  title: 'Fuerza',
  template_id: 'x',
  target_rpe: 5,
  rationale_es: 'ok',
  gym_exercises: [{ exercise_id: 'ex_plancha', name: 'Plancha', images: [], sets: 1, reps: 40, rir: 2, rest_s: 45 }],
};
const swim = {
  date: '2026-12-14',
  workout: {
    kind: 'swim',
    title: 'Alberca',
    template_id: 'x',
    swim_blocks: [
      { block: 'principal', reps: 1, distance_m: 100, stroke: 'libre', rest_s: 10, send_off_s: null, equipment: [] },
    ],
  },
} as unknown as SwimDraft;

beforeEach(async () => {
  native.audio = false;
  localStorage.clear();
  await localDb.meta.clear();
  await localDb.meta.put({ key: 'workout_draft', value: { date: '2026-12-10', workout: gym } });
});
afterEach(cleanup);

for (const on of [true, false])
  it(`en ${on ? 'la app de Android, sin controles del sistema, no se ofrece' : 'el navegador sí se ofrece'}`, async () => {
    native.on = on;
    render(<ReproductorRutina />);
    await screen.findByRole('heading', { level: 2, name: 'Plancha' });
    expect(Boolean(screen.queryByRole('checkbox', { name: NAME }))).toBe(!on);
    cleanup();
    render(<ReproductorPiscina draft={swim} onDone={() => {}} />);
    expect(Boolean(screen.queryByRole('button', { name: NAME }))).toBe(!on);
  });

it('quien ya lo tenía activado en Android no carga el audio silencioso, que pausaría otras apps para nada', () => {
  saveMediaKeys(true);
  native.on = true;
  expect(loadMediaKeys()).toBe(false);
  native.on = false;
  expect(loadMediaKeys()).toBe(true);
});

it('en Android con el reproductor nativo sí se ofrece, en rutinas y en alberca', async () => {
  Object.assign(native, { on: true, audio: true });
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  expect(screen.getByRole('checkbox', { name: NAME })).toBeTruthy();
  cleanup();
  render(<ReproductorPiscina draft={swim} onDone={() => {}} />);
  expect(screen.getByRole('button', { name: NAME })).toBeTruthy();
});
