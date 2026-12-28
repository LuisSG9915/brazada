import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

const sound = vi.hoisted(() => ({
  prepare: vi.fn(async () => true),
  start: vi.fn(),
  setMode: vi.fn(),
  update: vi.fn(),
  setMuted: vi.fn(),
  bell: vi.fn(),
  phaseChime: vi.fn(),
  stop: vi.fn(),
}));
vi.mock('../../src/web/breath/audio', () => ({ createBreathSound: () => sound }));

import { buildSteps, type IntenseId } from '../../src/shared/breath/intense';
import { IntenseSessionView } from '../../src/web/breath/IntenseSessionView';
import { useIntenseRun } from '../../src/web/breath/use-intense-run';

const vibrate = vi.fn((..._a: any[]) => true);
const onFinish = vi.fn();
let hidden = false;

function Host({ id, bell = true, haptics = true }: { id: IntenseId; bell?: boolean; haptics?: boolean }) {
  const run = useIntenseRun({ bell, haptics, onFinish });
  if (run.stage === 'idle' || run.stage === 'done')
    return (
      <button type="button" onClick={() => run.start(buildSteps(id, 30))}>
        {run.stage}
      </button>
    );
  return <IntenseSessionView run={run} id={id} />;
}

beforeEach(() => {
  hidden = false;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  vibrate.mockClear();
  onFinish.mockClear();
  for (const f of Object.values(sound)) f.mockClear();
  sound.prepare.mockResolvedValue(true);
  vi.useFakeTimers();
});
afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (navigator as any).vibrate;
  delete (document as any).visibilityState;
});

const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const button = (name: string) => screen.queryByRole('button', { name });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const phase = () => document.querySelector('.breath-phase')?.textContent;
const hint = () => document.querySelector('.breath-hint')?.textContent;
const spoken = () => document.querySelector('[role="status"]')?.textContent;
const setHidden = (v: boolean) =>
  act(() => {
    hidden = v;
    document.dispatchEvent(new Event('visibilitychange'));
  });
/** Empieza y deja la práctica en `sec` segundos. */
const begin = (props: Parameters<typeof Host>[0], sec = 0) => {
  const r = render(<Host {...props} />);
  click('idle');
  tick(3100); // la práctica arranca en un render aparte
  if (sec) tick(sec * 1000);
  return r;
};

it('la cuenta dura 3 s y «Parar» ya está', () => {
  render(<Host id="rondas" />);
  click('idle');
  expect(phase()).toBe('Prepárate');
  expect(button('Parar')).toBeTruthy();
  tick(2900);
  expect(phase()).toBe('Prepárate');
  tick(200);
  expect(phase()).toBe('Inhala');
  expect(screen.getByText('Ronda 1 de 3')).toBeTruthy();
});

it('«Respirar ya» solo está en una retención y la corta con un toque', () => {
  begin({ id: 'rondas' }, 80);
  expect(button('Respirar ya')).toBeNull();
  tick(15_000);
  expect(phase()).toBe('Sin aire');
  expect(hint()).toBe('Respira en cuanto lo necesites');
  click('Respirar ya');
  expect(phase()).toBe('Inhala');
  expect(button('Respirar ya')).toBeNull();
  expect(onFinish).not.toHaveBeenCalled();
});

it('«Parar» termina de inmediato, una sola vez', () => {
  begin({ id: 'apnea' }, 125);
  expect(phase()).toBe('Sostén');
  click('Parar');
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(onFinish.mock.calls[0][0]).toMatchObject({ completed: false, breaths: 0, holds: 1 });
  tick(60_000);
  expect(onFinish).toHaveBeenCalledTimes(1);
});

it('al pasar al fondo termina y no se reanuda', () => {
  begin({ id: 'rondas' }, 100);
  setHidden(true);
  expect(onFinish).toHaveBeenCalledTimes(1);
  const s = onFinish.mock.calls[0][0];
  expect(s).toMatchObject({ completed: false, breaths: 30, holds: 1 });
  expect(Math.abs(s.activeMs - 100_000)).toBeLessThan(500);
  setHidden(false);
  tick(5000);
  expect(button('done')).toBeTruthy();
  expect(onFinish).toHaveBeenCalledTimes(1);
});

it('si el teléfono se durmió sin avisar, cuenta solo hasta entonces', () => {
  let ahead = 0;
  const real = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => real() + ahead);
  begin({ id: 'rondas' }, 100);
  ahead = 300_000;
  tick(100);
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(Math.abs(onFinish.mock.calls[0][0].activeMs - 100_000)).toBeLessThan(500);
  expect(onFinish.mock.calls[0][0].completed).toBe(false);
  vi.mocked(performance.now).mockRestore();
});

it('al pasar al fondo durante la cuenta se cancela sin resultado', () => {
  render(<Host id="rondas" />);
  click('idle');
  tick(1000);
  setHidden(true);
  setHidden(false);
  tick(5000);
  expect(button('idle')).toBeTruthy();
  expect(onFinish).not.toHaveBeenCalled();
});

it('completa: campana final y resumen', () => {
  begin({ id: 'kapalabhati' }, 240);
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(onFinish.mock.calls[0][0]).toEqual({ activeMs: 240_000, breaths: 90, holds: 0, completed: true });
  expect(sound.bell).toHaveBeenLastCalledWith('end');
});

it('suena y vibra al cambiar de paso, sin fondo sonoro', () => {
  begin({ id: 'rondas' }, 1);
  expect(sound.start).toHaveBeenCalledWith('campana');
  const bells = sound.bell.mock.calls.length;
  const buzzes = vibrate.mock.calls.length;
  tick(60_000); // mismo paso
  expect(sound.bell).toHaveBeenCalledTimes(bells);
  expect(vibrate).toHaveBeenCalledTimes(buzzes);
  tick(30_000); // retención
  expect(sound.bell).toHaveBeenCalledTimes(bells + 1);
  expect(vibrate).toHaveBeenCalledTimes(buzzes + 1);
  expect(sound.update).not.toHaveBeenCalled();
  expect(sound.setMode).not.toHaveBeenCalled();
});

it('con todo apagado no suena ni vibra', () => {
  begin({ id: 'rondas', bell: false, haptics: false }, 125);
  click('Parar');
  expect(sound.prepare).not.toHaveBeenCalled();
  expect(sound.bell).not.toHaveBeenCalled();
  expect(sound.phaseChime).not.toHaveBeenCalled();
  expect(vibrate).not.toHaveBeenCalled();
});

it('Apnea avisa la toma de aire 4 s antes de retener, también con sonido y vibración', () => {
  begin({ id: 'apnea' }, 115);
  expect(phase()).toBe('Respira normal');
  expect(hint()).toBe('No respires de más para aguantar');
  const buzzes = vibrate.mock.calls.length;
  tick(1500);
  expect(phase()).toBe('Inhala cómodo');
  expect(hint()).toBe('Sin llenar al máximo');
  expect(spoken()).toContain('Inhala cómodo');
  expect(sound.phaseChime).toHaveBeenCalledWith('inhale');
  expect(vibrate).toHaveBeenCalledTimes(buzzes + 1);
  tick(4000);
  expect(phase()).toBe('Sostén');
  expect(screen.getByText('Retención 1 de 6')).toBeTruthy();
});

it('el cierre pide quedarse, sin invitar a otra toma de aire', () => {
  begin({ id: 'apnea' }, 658);
  expect(phase()).toBe('Respira normal');
  expect(hint()).toBe('Quédate donde estás');
});

it('audio bloqueado: avisa y el reloj sigue', async () => {
  sound.prepare.mockResolvedValue(false);
  begin({ id: 'rondas' });
  await act(async () => {});
  expect(button('Audio bloqueado — toca para activar')).toBeTruthy();
  tick(91_000);
  expect(phase()).toBe('Sin aire');
});

it('no hay pausa, más tiempo, cambio de ritmo ni voz', () => {
  begin({ id: 'conectada' }, 5);
  for (const n of [/pausa/i, /\+2 min/, /más rápido/i, /más lento/i, /voz|toda/i])
    expect(screen.queryByRole('button', { name: n })).toBeNull();
});

it('el lector anuncia cada paso, no los segundos ni las respiraciones', () => {
  begin({ id: 'rondas' }, 2);
  const first = spoken();
  expect(first).toContain('Ronda 1 de 3');
  tick(50_000);
  expect(spoken()).toBe(first);
  tick(40_000);
  expect(spoken()).toContain('Sin aire');
});

it('con movimiento reducido el círculo no se mueve y queda el contador', () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') }));
  begin({ id: 'kapalabhati' }, 4.5);
  expect((document.querySelector('.breath-circle') as HTMLElement).style.transform).toBe('');
  expect(phase()).toBe('Exhala corto');
  expect(hint()).toBe('5 de 30');
});

it('si el audio se apaga a mitad, lo dice en el siguiente paso', async () => {
  begin({ id: 'rondas' }, 60);
  await act(async () => {});
  expect(button('Audio bloqueado — toca para activar')).toBeNull();
  sound.prepare.mockResolvedValue(false);
  tick(31_000);
  await act(async () => {});
  expect(phase()).toBe('Sin aire');
  expect(button('Audio bloqueado — toca para activar')).toBeTruthy();
});

it('si el reloj interno se detuvo mientras el teléfono dormía, también termina', () => {
  begin({ id: 'rondas' }, 100);
  vi.setSystemTime(Date.now() + 300_000); // solo avanza la hora del teléfono
  tick(100);
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(Math.abs(onFinish.mock.calls[0][0].activeMs - 100_000)).toBeLessThan(500);
});

it('el foco empieza en «Parar» y vuelve ahí al soltar', () => {
  begin({ id: 'rondas' }, 95);
  expect(document.activeElement).toBe(button('Parar'));
  button('Respirar ya')!.focus();
  click('Respirar ya');
  expect(document.activeElement).toBe(button('Parar'));
});
