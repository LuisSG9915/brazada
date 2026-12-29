import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginVoice, isVoiceActive, subscribeVoice } from '../../src/web/voice-activity';
import { clipsFor, playCue } from '../../src/web/voz-clips';
import { getContext, resetAudioContext, speakCue, speakEs, stopSpeech } from '../../src/web/workout-audio';

let started: number;
let ctx: any;
let utterances: any[];
let clipSeconds: number;
let load: () => Promise<unknown>;
const seen: boolean[] = [];
let off: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  started = 0;
  utterances = [];
  clipSeconds = 1;
  seen.length = 0;
  const t0 = Date.now();
  load = async () => ({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) });
  ctx = {
    state: 'running',
    get currentTime() {
      return (Date.now() - t0) / 1000;
    },
    destination: {},
    resume: async () => {},
    decodeAudioData: async () => ({ duration: clipSeconds }),
    createBufferSource: () => ({ buffer: null, connect() {}, start: () => void started++, stop() {} }),
    createGain: () => ({ gain: { value: 1 }, connect() {} }),
  };
  vi.stubGlobal('AudioContext', function Mock() {
    return ctx;
  } as any);
  vi.stubGlobal('fetch', () => load());
  vi.stubGlobal('speechSynthesis', {
    speaking: false,
    pending: false,
    cancel() {},
    speak: (u: any) => utterances.push(u),
  });
  vi.stubGlobal('SpeechSynthesisUtterance', function Utt(this: any, text: string) {
    this.text = text;
  } as any);
  resetAudioContext();
  off = subscribeVoice((a) => seen.push(a));
});
afterEach(async () => {
  stopSpeech();
  await vi.advanceTimersByTimeAsync(20_000);
  off();
  expect(isVoiceActive()).toBe(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAudioContext();
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it('dos voces encimadas avisan una vez al empezar y una al terminar la última', () => {
  const a = beginVoice();
  const b = beginVoice();
  a();
  a();
  expect(isVoiceActive()).toBe(true);
  b();
  expect(seen).toEqual([true, false]);
});

it('una voz que nunca termina se da por terminada a los 15 s', async () => {
  beginVoice();
  await wait(14_900);
  expect(isVoiceActive()).toBe(true);
  await wait(200);
  expect(isVoiceActive()).toBe(false);
});

it('speakEs cuenta desde que se pide y hasta que acaba el clip', async () => {
  speakEs('3', 'voice');
  expect(isVoiceActive()).toBe(true);
  await wait(900);
  expect(isVoiceActive()).toBe(true);
  await wait(200);
  expect(seen).toEqual([true, false]);
});

it('stopSpeech la termina al momento', async () => {
  speakEs('3', 'voice');
  await wait(100);
  stopSpeech();
  expect(isVoiceActive()).toBe(false);
});

it('si el clip falla sigue activa con la voz del sistema, sin cortes, hasta que esa acaba', async () => {
  load = async () => ({ ok: false });
  speakEs('3', 'voice');
  await wait(100);
  expect(utterances).toHaveLength(1);
  expect(seen).toEqual([true]);
  utterances[0].onend();
  expect(seen).toEqual([true, false]);
});

it('si el sistema no avisa que terminó, no se queda activa para siempre', async () => {
  speakEs('Texto sin clip', 'voice');
  await wait(15_100);
  expect(isVoiceActive()).toBe(false);
});

it('la palabra de movimiento también cuenta mientras suena', async () => {
  clipSeconds = 0.5;
  speakCue('Bajamos.');
  await wait(100);
  expect(isVoiceActive()).toBe(true);
  await wait(500);
  expect(isVoiceActive()).toBe(false);
});

it('playCue con onlyIfIdle se calla si otra voz está pedida, aunque no haya cargado', async () => {
  load = () => new Promise(() => {});
  speakEs('3', 'voice');
  expect(await playCue(getContext()!, clipsFor('Bajamos.')![0]!, 1, true)).toBe(0);
  expect(started).toBe(0);
});

it('playCue dice cuántos segundos sonará, o 0 si se calló', async () => {
  clipSeconds = 0.7;
  const first = playCue(getContext()!, clipsFor('Bajamos.')![0]!, 1, true);
  await wait(10);
  expect(await first).toBe(0.7);
  const second = playCue(getContext()!, clipsFor('Subimos.')![0]!, 1, true);
  await wait(10);
  expect(await second).toBe(0);
  expect(started).toBe(1);
});
