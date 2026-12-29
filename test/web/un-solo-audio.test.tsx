import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';

const stopTracks = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/web/audio-engine', () => ({ stopTracks, getAudioEngine: vi.fn() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import type { Phase } from '../../src/shared/breath/phases';
import { buildSteps } from '../../src/shared/breath/intense';
import { useBreathRun } from '../../src/web/breath/use-run';
import { useIntenseRun } from '../../src/web/breath/use-intense-run';
import { clearLocalData } from '../../src/web/db/local';
import { ReproductorPiscina, type SwimDraft } from '../../src/web/screens/ReproductorPiscina';

beforeEach(() => stopTracks.mockClear());
afterEach(cleanup);

const PHASES: Phase[] = [
  { type: 'inhale', ms: 4000 },
  { type: 'exhale', ms: 6000 },
];
function Guiada() {
  const run = useBreathRun({ haptics: false, onFinish: () => {} });
  return (
    <button onClick={() => run.start([{ part: 'principal', base: PHASES, phases: PHASES, cycles: 4 }])}>empezar</button>
  );
}
function Intensa() {
  const run = useIntenseRun({ bell: false, haptics: false, onFinish: () => {} });
  return <button onClick={() => run.start(buildSteps('rondas', 30))}>empezar</button>;
}

for (const [name, Host] of [
  ['guiada', Guiada],
  ['intensa', Intensa],
] as const)
  it(`empezar una respiración ${name} para la pista, abrirla no`, () => {
    render(<Host />);
    expect(stopTracks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'empezar' }));
    expect(stopTracks).toHaveBeenCalledTimes(1);
  });

it('nadar para la pista', () => {
  const block = {
    block: 'principal',
    reps: 1,
    distance_m: 100,
    stroke: 'libre',
    rest_s: 10,
    send_off_s: null,
    equipment: [],
  };
  const draft = {
    date: '2026-12-14',
    workout: { kind: 'swim', title: 'Alberca', template_id: 'x', swim_blocks: [block] },
  } as unknown as SwimDraft;
  render(<ReproductorPiscina draft={draft} onDone={() => {}} />);
  expect(stopTracks).toHaveBeenCalledTimes(1);
});

it('cerrar sesión para la pista', async () => {
  await clearLocalData();
  expect(stopTracks).toHaveBeenCalledTimes(1);
});
