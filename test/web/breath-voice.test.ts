import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBreathVoice } from '../../src/web/breath/voice';
import { resetAudioContext } from '../../src/web/workout-audio';

let sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[];
let ctx: any;
let fetchMock: ReturnType<typeof vi.fn>;
const speak = vi.fn();

beforeEach(() => {
  sources = [];
  speak.mockClear();
  ctx = {
    state: 'running',
    currentTime: 5,
    destination: {},
    resume: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 0.7 })),
    createBufferSource: () => {
      const s = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      sources.push(s);
      return s;
    },
    createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
  };
  fetchMock = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  vi.stubGlobal('AudioContext', function Mock() {
    return ctx;
  } as any);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('speechSynthesis', { speaking: false, pending: false, cancel: vi.fn(), speak });
  resetAudioContext();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetAudioContext();
});

it('descarga los siete clips sin crear audio y habla al instante tras prepararse', async () => {
  const v = createBreathVoice();
  expect(await v.download()).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(7);
  expect(ctx.decodeAudioData).not.toHaveBeenCalled();
  expect(v.say('Inhala.')).toBe(0);
  await v.prepare();
  expect(v.say('Inhala.')).toBe(700);
  expect(sources[0].start).toHaveBeenCalled();
});

it('sin conexión avisa que falta, calla y nunca usa la voz del sistema', async () => {
  fetchMock.mockRejectedValue(new Error('sin red'));
  const v = createBreathVoice();
  expect(await v.download()).toBe(false);
  expect(await v.prepare()).toBe(false);
  expect(v.say('Inhala.')).toBe(0);
  expect(speak).not.toHaveBeenCalled();
  // Con señal otra vez, el siguiente intento sí la trae.
  fetchMock.mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  expect(await v.prepare()).toBe(true);
});

it('no dice una palabra que no cabe en la fase ni con el audio bloqueado', async () => {
  const v = createBreathVoice();
  await v.prepare();
  expect(v.say('Inhala.', 650)).toBe(0);
  ctx.state = 'suspended';
  expect(v.say('Inhala.')).toBe(0);
  expect(sources).toHaveLength(0);
});

it('stop corta lo que suena, y una palabra nueva corta la anterior', async () => {
  const v = createBreathVoice();
  await v.prepare();
  v.say('Inhala.');
  v.say('Exhala.');
  expect(sources[0].stop).toHaveBeenCalled();
  v.stop();
  expect(sources[1].stop).toHaveBeenCalled();
});
