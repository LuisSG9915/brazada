import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/preact';

const sounded = vi.hoisted(() => [] as { url: string; at: number }[]);
// Hasta que se generen los clips, cada frase motivadora tiene uno de mentira; el reproductor es el de verdad.
vi.mock('../../src/web/voz-manifest.json', async (orig) => {
  const real = (await orig<{ default: Record<string, string> }>()).default;
  const { MOTIVATION } = await import('../../src/shared/motivation');
  return {
    default: {
      ...real,
      ...Object.fromEntries(
        Object.values(MOTIVATION)
          .flat()
          .map((p) => [p, `m-${p}`]),
      ),
    },
  };
});

import { MOTIVATION } from '../../src/shared/motivation';
import { RepStage } from '../../src/web/components/RhythmStage';
import { createMotivator, motivationReady, whenQuiet } from '../../src/web/motivation';
import { beginVoice, isVoiceActive } from '../../src/web/voice-activity';
import { resetAudioContext, speakEs, stopSpeech } from '../../src/web/workout-audio';

let ctx: any;
let delay: number;
let clipSeconds: (url: string) => number;
const speak = vi.fn();
let allowed: boolean;
let motivator: ReturnType<typeof createMotivator>;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const done = async <T,>(p: Promise<T>, ms = 50) => {
  await wait(ms);
  return p;
};
const phrases = () => sounded.filter((s) => s.url.startsWith('/voz/m-')).map((s) => s.url.slice('/voz/m-'.length));

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'Date',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'performance',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ] as any,
  });
  sounded.length = 0;
  speak.mockClear();
  delay = 0;
  allowed = true;
  clipSeconds = () => 1;
  const t0 = Date.now();
  const cached = new Map<string, unknown>();
  vi.stubGlobal('caches', {
    open: async () => ({
      match: async (k: string) => cached.get(k),
      put: async (k: string, r: unknown) => void cached.set(k, r),
      keys: async () => [],
      delete: async () => true,
    }),
  });
  vi.stubGlobal('fetch', async (url: string) => {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const r = {
      ok: true,
      headers: new Headers({ 'content-type': 'audio/mp4' }),
      arrayBuffer: async () => ({ url, slice: () => ({ url }) }),
      clone: () => r,
    };
    return r;
  });
  ctx = {
    state: 'running',
    get currentTime() {
      return (Date.now() - t0) / 1000;
    },
    destination: {},
    resume: async () => {},
    decodeAudioData: async (b: { url: string }) => ({ url: b.url, duration: clipSeconds(b.url) }),
    createBufferSource: () => {
      const s = {
        buffer: null as any,
        connect() {},
        start: (at: number) => void sounded.push({ url: s.buffer.url, at: t0 + at * 1000 }),
        stop() {},
      };
      return s;
    },
    createGain: () => ({ gain: { value: 1 }, connect() {} }),
    createOscillator: () => ({ frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} }),
  };
  vi.stubGlobal('AudioContext', function Mock() {
    return ctx;
  } as any);
  vi.stubGlobal('speechSynthesis', { speaking: false, pending: false, cancel() {}, speak });
  resetAudioContext();
  motivator = createMotivator(
    () => allowed,
    Date.now,
    () => 0,
  );
});
afterEach(async () => {
  cleanup();
  stopSpeech();
  await wait(20_000);
  expect(speak).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAudioContext();
});

it('con todos los clips está lista', () => {
  expect(motivationReady()).toBe(true);
});

it('dice una frase del momento', async () => {
  expect(await done(motivator.say('descanso'))).toBe(true);
  expect(phrases()).toEqual([MOTIVATION.descanso[0]]);
});

it('se calla si no está permitido o si hay otra voz', async () => {
  allowed = false;
  expect(await done(motivator.say('arranque'))).toBe(false);
  allowed = true;
  const end = beginVoice();
  expect(await done(motivator.say('arranque'))).toBe(false);
  end();
  expect(phrases()).toEqual([]);
});

it('una vez por serie y por descanso, y 60 s entre esfuerzo y descanso', async () => {
  expect(await done(motivator.say('esfuerzo'))).toBe(true);
  await wait(61_000);
  expect(await done(motivator.say('esfuerzo'))).toBe(false);
  motivator.newRest();
  expect(await done(motivator.say('descanso'))).toBe(true);
  motivator.newSet();
  await wait(50_000);
  expect(await done(motivator.say('esfuerzo'))).toBe(false);
  await wait(11_000);
  expect(await done(motivator.say('esfuerzo'))).toBe(true);
  const e = phrases().filter((p) => MOTIVATION.esfuerzo.includes(p));
  expect(e[0]).not.toBe(e[1]);
});

it('arranque y cierre no esperan los 60 s', async () => {
  await done(motivator.say('descanso'));
  await wait(2000);
  expect(await done(motivator.say('cierre'))).toBe(true);
});

it('una frase que se calló no cuenta', async () => {
  const end = beginVoice();
  await done(motivator.say('descanso'));
  end();
  expect(await done(motivator.say('descanso'))).toBe(true);
});

it('la primera vez espera a bajar su clip, y suena si nadie habló entre tanto', async () => {
  delay = 2000;
  expect(await done(motivator.say('arranque'), 2100)).toBe(true);
  const quiet = createMotivator(
    () => allowed,
    Date.now,
    () => 0.5,
  );
  await wait(2000);
  const later = quiet.say('arranque');
  await wait(500);
  delay = 0;
  speakEs('3', 'voice');
  expect(await done(later, 2000)).toBe(false);
});

it('en el esfuerzo una descarga lenta la descarta: sonaría fuera de lugar', async () => {
  delay = 2000;
  expect(await done(motivator.say('esfuerzo'), 2100)).toBe(false);
});

it('sin señal no insiste cuatro veces por segundo durante todo el descanso', async () => {
  const net = vi.fn(async () => {
    throw new TypeError('sin red');
  });
  vi.stubGlobal('fetch', net);
  for (let i = 0; i < 40 * 4; i++) {
    void motivator.say('descanso');
    await wait(250);
  }
  // Cada intento pide el clip como mucho dos veces: al guardarlo y al decirlo.
  expect(net.mock.calls.length).toBeLessThanOrEqual(16);
});

it('con el audio sin desbloquear no habla ni cuenta como voz', async () => {
  ctx.state = 'suspended';
  ctx.resume = () => new Promise(() => {});
  expect(await done(motivator.say('arranque'), 1000)).toBe(false);
  expect(isVoiceActive()).toBe(false);
});

it('empezar la serie corta la frase de arranque: gana la cuenta', async () => {
  clipSeconds = () => 2;
  await done(motivator.say('arranque'));
  expect(isVoiceActive()).toBe(true);
  speakEs('3', 'voice');
  await wait(50);
  expect(sounded.at(-1)!.url).not.toContain('/voz/m-');
});

it('whenQuiet espera a que acabe la voz y desiste si tarda demasiado', async () => {
  const fn = vi.fn();
  const end = beginVoice();
  whenQuiet(fn, 150, 1500);
  await wait(1000);
  expect(fn).not.toHaveBeenCalled();
  end();
  await wait(140);
  expect(fn).not.toHaveBeenCalled();
  await wait(20);
  expect(fn).toHaveBeenCalledTimes(1);

  const late = beginVoice();
  whenQuiet(fn, 150, 1500);
  await wait(2000);
  late();
  await wait(500);
  const cancel = whenQuiet(fn, 150, 1500);
  cancel();
  await wait(500);
  expect(fn).toHaveBeenCalledTimes(1);
});

it('en una serie contada la frase cabe entre dos números, con el reproductor de verdad', async () => {
  clipSeconds = (url) => (url.includes('/m-') ? 1.2 : 1.12);
  render(
    <RepStage
      id="fx_Dumbbell_Squat"
      name="Sentadilla"
      images={['/a.jpg', '/b.jpg']}
      target={10}
      start="run"
      kick={0}
      tempo="normal"
      moveVoice="start"
      paused={false}
      sound="voice"
      profile="standard"
      onWaiting={() => {}}
      onBegin={() => {}}
      onPause={() => {}}
      onMilestone={() => {}}
      onEffort={() => void motivator.say('esfuerzo')}
    />,
  );
  for (let t = 0; t < 60_000; t += 50) await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
  const i = sounded.findIndex((s) => s.url.startsWith('/voz/m-'));
  expect(phrases()).toHaveLength(1);
  // Empieza cuando el número anterior ya terminó y acaba antes del siguiente.
  expect(sounded[i]!.at).toBeGreaterThanOrEqual(sounded[i - 1]!.at + 1120);
  expect(sounded[i + 1]!.at).toBeGreaterThanOrEqual(sounded[i]!.at + 1200);
}, 30_000);
