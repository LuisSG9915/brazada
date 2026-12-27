import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clipsFor, prefetchClips } from '../../src/web/voz-clips';
import { resetAudioContext, speakCue, speakEs, stopSpeech } from '../../src/web/workout-audio';

let sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[];
let gains: { gain: { value: number } }[];
let ctx: any;
let speak: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

const ok = () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
const spoken = () => speak.mock.calls.map((c) => c[0].text);

beforeEach(() => {
  sources = [];
  gains = [];
  ctx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 1 })),
    createBufferSource: () => {
      const s = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      sources.push(s);
      return s;
    },
    createGain: () => {
      const g = { gain: { value: 1 }, connect: vi.fn() };
      gains.push(g);
      return g;
    },
  };
  speak = vi.fn();
  fetchMock = vi.fn(async () => ok());
  vi.stubGlobal('AudioContext', function Mock() {
    return ctx;
  } as any);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('speechSynthesis', { speaking: false, pending: false, cancel: vi.fn(), speak });
  vi.stubGlobal('SpeechSynthesisUtterance', function Utt(this: any, text: string) {
    this.text = text;
  } as any);
  resetAudioContext();
});

afterEach(() => {
  stopSpeech();
  vi.unstubAllGlobals();
  resetAudioContext();
});

it('clipsFor: frase exacta y frase compuesta en orden', () => {
  expect(clipsFor('¡Vamos!')).toHaveLength(1);
  const two = clipsFor('Descansa 45 segundos. Sigue Lagartijas.')!;
  expect(two).toEqual([...clipsFor('Descansa 45 segundos.')!, ...clipsFor('Sigue Lagartijas.')!]);
  expect(two[0]).toMatch(/^\/voz\/[0-9a-f]{12}\.m4a$/);
});

it('clipsFor: null si falta cualquier parte', () => {
  expect(clipsFor('Descansa 47 segundos. Sigue Lagartijas.')).toBeNull();
  expect(clipsFor('Descansa 45 segundos. Sigue Inventado.')).toBeNull();
  expect(clipsFor('constructor')).toBeNull();
});

it('con clip suena el clip y no la voz del sistema', async () => {
  speakEs('Descansa 45 segundos. Sigue Lagartijas.', 'voice');
  await flush();
  expect(sources).toHaveLength(2);
  expect(sources[0].start).toHaveBeenCalledWith(0);
  expect(sources[1].start).toHaveBeenCalledWith(1);
  expect(speak).not.toHaveBeenCalled();
});

it('con clip suena aunque no exista speechSynthesis', async () => {
  vi.stubGlobal('speechSynthesis', undefined);
  delete (window as any).speechSynthesis;
  speakEs('¡Vamos!', 'voice');
  await flush();
  expect(sources[0].start).toHaveBeenCalled();
});

it('sin clip habla el sistema', () => {
  speakEs('Texto sin clip', 'voice');
  expect(spoken()).toEqual(['Texto sin clip']);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('una frase nueva descarta la carga anterior', async () => {
  speakEs('1', 'voice');
  speakEs('2', 'voice');
  await flush();
  expect(sources).toHaveLength(1);
});

it('stopSpeech durante la carga: silencio, aunque la carga falle después', async () => {
  let reject!: (e: Error) => void;
  fetchMock.mockImplementation(
    () =>
      new Promise((_, r) => {
        reject = r;
      }),
  );
  speakEs('¡Vamos!', 'voice');
  await flush();
  stopSpeech();
  reject(new Error('sin red'));
  await flush();
  expect(sources).toHaveLength(0);
  expect(speak).not.toHaveBeenCalled();
});

it('stopSpeech corta el clip que suena', async () => {
  speakEs('¡Vamos!', 'voice');
  await flush();
  stopSpeech();
  expect(sources[0].stop).toHaveBeenCalled();
});

it.each([
  ['fetch rechaza', () => fetchMock.mockRejectedValue(new Error('sin red'))],
  ['respuesta no ok', () => fetchMock.mockResolvedValue({ ok: false })],
  ['no decodifica (index.html con 200)', () => ctx.decodeAudioData.mockRejectedValue(new Error('mal'))],
  [
    'contexto suspendido que no reanuda',
    () => {
      ctx.state = 'suspended';
      ctx.resume.mockRejectedValue(new Error('no'));
    },
  ],
])('%s: habla el sistema con la frase completa', async (_name, fail) => {
  fail();
  speakEs('Descansa 45 segundos. Sigue Lagartijas.', 'voice');
  await flush();
  await flush();
  expect(spoken()).toEqual(['Descansa 45 segundos. Sigue Lagartijas.']);
});

it('en alberca suena más fuerte', async () => {
  speakEs('1', 'voice', 'standard');
  await flush();
  speakEs('1', 'voice', 'pool');
  await flush();
  expect(gains[1].gain.value).toBeGreaterThan(gains[0].gain.value);
});

it.each(['beeps', 'mute'] as const)('en modo %s no carga ni habla', (mode) => {
  speakEs('¡Vamos!', mode);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(speak).not.toHaveBeenCalled();
});

it('en alberca pasa por un limitador para no saturar', async () => {
  const param = () => ({ value: 0 });
  const limiter = {
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    connect: vi.fn(),
  };
  ctx.createDynamicsCompressor = () => limiter;
  speakEs('1', 'voice', 'pool');
  await flush();
  expect((gains[0] as any).connect).toHaveBeenCalledWith(limiter);
  expect(limiter.connect).toHaveBeenCalledWith(ctx.destination);
  expect(limiter.ratio.value).toBeGreaterThanOrEqual(12);
});

/** Cache API mínima. */
function fakeCaches(initial: string[] = []) {
  const store = new Map<string, unknown>(initial.map((u) => [u, { arrayBuffer: async () => new ArrayBuffer(8) }]));
  const path = (k: string | { url: string }) => (typeof k === 'string' ? k : new URL(k.url).pathname);
  vi.stubGlobal('caches', {
    open: async () => ({
      match: async (k: string) => store.get(path(k)),
      put: async (k: string, r: unknown) => {
        store.set(path(k), r);
      },
      keys: async () => [...store.keys()].map((k) => ({ url: `https://x${k}` })),
      delete: async (k: { url: string }) => store.delete(path(k)),
    }),
  });
  return store;
}
const response = (type: string) => {
  const r = {
    ok: true,
    headers: new Headers({ 'content-type': type }),
    arrayBuffer: async () => new ArrayBuffer(8),
    clone: () => r,
  };
  return r;
};

it('la precarga baja solo las frases pedidas, una vez, y después suena sin red', async () => {
  const store = fakeCaches(['/voz/viejo.m4a']);
  fetchMock.mockImplementation(async () => response('audio/mp4'));
  await prefetchClips(['1', '1', '¡Vamos!', 'Sin clip']);
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([...clipsFor('1')!, ...clipsFor('¡Vamos!')!]);
  expect(store.has('/voz/viejo.m4a')).toBe(false);
  fetchMock.mockClear();
  fetchMock.mockRejectedValue(new Error('sin red'));
  speakEs('¡Vamos!', 'voice');
  await flush();
  expect(sources).toHaveLength(1);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('no guarda index.html como clip', async () => {
  const store = fakeCaches();
  fetchMock.mockImplementation(async () => response('text/html'));
  await prefetchClips(['1']);
  expect(store.size).toBe(0);
});

it('si el clip tarda, lo dice la voz del sistema a tiempo y no suena doble', async () => {
  vi.useFakeTimers();
  let done!: (v: unknown) => void;
  fetchMock.mockImplementation(
    () =>
      new Promise((r) => {
        done = r;
      }),
  );
  speakEs('¡Vamos!', 'voice');
  await vi.advanceTimersByTimeAsync(1600);
  expect(spoken()).toEqual(['¡Vamos!']);
  done(ok());
  await vi.advanceTimersByTimeAsync(100);
  expect(sources).toHaveLength(0);
  vi.useRealTimers();
});

it('una palabra de movimiento no corta el número: espera a que acabe', async () => {
  ctx.decodeAudioData = vi.fn(async () => ({ duration: 0.4 }));
  speakEs('3', 'voice');
  await flush();
  speakCue('Bajamos.');
  await flush();
  expect(sources).toHaveLength(2);
  expect(sources[0]!.stop).not.toHaveBeenCalled();
  expect(sources[1]!.start).toHaveBeenCalledWith(0.4);
});

it('si tendría que esperar mucho, o falla, se calla; nunca usa la voz del sistema', async () => {
  speakEs('Dos más.', 'voice');
  await flush();
  speakCue('Bajamos.');
  await flush();
  expect(sources).toHaveLength(1);
  stopSpeech();
  ctx.decodeAudioData = vi.fn(async () => {
    throw new Error('dañado');
  });
  speakCue('Subimos.');
  speakCue('No existe.');
  await flush();
  expect(sources).toHaveLength(1);
  expect(speak).not.toHaveBeenCalled();
});

it('un número nuevo sí corta la palabra', async () => {
  speakCue('Bajamos.');
  await flush();
  expect(sources).toHaveLength(1);
  speakEs('4', 'voice');
  expect(sources[0]!.stop).toHaveBeenCalled();
});
