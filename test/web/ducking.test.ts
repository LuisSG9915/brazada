import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachDucking } from '../../src/web/audio-engine/ducking';
import type { AudioEngineAdapter } from '../../src/web/audio-engine/types';
import { beginVoice } from '../../src/web/voice-activity';

const setVolume = vi.fn(async (_v: number, _ms?: number) => ({}) as never);
const engine = { setVolume } as unknown as AudioEngineAdapter;
const calls = () => setVolume.mock.calls.map(([v, ms]) => [Math.round(v * 1000) / 1000, ms ?? 0]);
let duck: ReturnType<typeof attachDucking>;
/** Una voz de `ms` y después `rest` de silencio. */
const say = (ms: number, rest = 0) => {
  const end = beginVoice();
  vi.advanceTimersByTime(ms);
  end();
  vi.advanceTimersByTime(rest);
};

beforeEach(() => {
  vi.useFakeTimers();
  setVolume.mockClear();
  duck = attachDucking(engine, 0.5);
});
afterEach(() => {
  duck.detach();
  vi.runAllTimers();
  vi.useRealTimers();
});

it('una voz aislada baja la música al 30 % y la devuelve 600 ms después', () => {
  say(1000, 590);
  expect(calls()).toEqual([[0.15, 150]]);
  vi.advanceTimersByTime(20);
  expect(calls()).toEqual([
    [0.15, 150],
    [0.5, 500],
  ]);
});

it('al contar repeticiones no sube y baja en cada número', () => {
  for (let i = 0; i < 6; i++) say(1000, 3000);
  // Sube tras la primera, que parecía aislada; desde la segunda se queda abajo.
  expect(calls()).toEqual([
    [0.15, 150],
    [0.5, 500],
    [0.15, 150],
  ]);
  vi.advanceTimersByTime(1900);
  expect(calls()).toHaveLength(3);
  vi.advanceTimersByTime(200);
  expect(calls().at(-1)).toEqual([0.5, 500]);
});

it('una voz 8 s después de la anterior vuelve a contar como aislada', () => {
  say(1000, 8000);
  setVolume.mockClear();
  say(1000, 700);
  expect(calls()).toEqual([
    [0.15, 150],
    [0.5, 500],
  ]);
});

it('cambiar el volumen mientras habla se aplica al terminar; sin voz, al momento', () => {
  const end = beginVoice();
  duck.setBase(0.8);
  expect(calls()).toEqual([[0.15, 150]]);
  end();
  vi.advanceTimersByTime(700);
  expect(calls().at(-1)).toEqual([0.8, 500]);
  duck.setBase(0.4);
  expect(calls().at(-1)).toEqual([0.4, 0]);
});

it('volumeNow dice con qué volumen debe empezar una pista', () => {
  expect(duck.volumeNow()).toBe(0.5);
  const end = beginVoice();
  expect(duck.volumeNow()).toBeCloseTo(0.15);
  end();
  expect(duck.volumeNow()).toBeCloseTo(0.15);
  vi.advanceTimersByTime(700);
  expect(duck.volumeNow()).toBe(0.5);
});

it('si ya había una voz al conectarse, baja de inmediato', () => {
  const end = beginVoice();
  setVolume.mockClear();
  const late = attachDucking(engine, 1);
  expect(calls()).toEqual([[0.3, 150]]);
  late.detach();
  end();
});

it('al soltarse no vuelve a tocar el volumen, tampoco para devolverlo', () => {
  const end = beginVoice();
  duck.detach();
  setVolume.mockClear();
  end();
  beginVoice()();
  vi.advanceTimersByTime(10_000);
  expect(setVolume).not.toHaveBeenCalled();
});
