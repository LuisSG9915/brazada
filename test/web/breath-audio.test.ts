import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetAudioContext } from '../../src/web/workout-audio';
import { createBreathSound } from '../../src/web/breath/audio';
import { soundTargets } from '../../src/shared/breath/sound';

type Param = ReturnType<typeof makeParam>;
function makeParam(initial = 1) {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
  };
}

let ctx: any;
let oscs: any[];
let gains: any[];
let filters: any[];
let sources: any[];

function installContext(state: 'running' | 'suspended' = 'running') {
  oscs = [];
  gains = [];
  filters = [];
  sources = [];
  ctx = {
    state,
    currentTime: 10,
    sampleRate: 44100,
    destination: { id: 'dest' },
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createOscillator: vi.fn(() => {
      const o: any = {
        type: 'sine',
        frequency: makeParam(0),
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      oscs.push(o);
      return o;
    }),
    createGain: vi.fn(() => {
      const g: any = { gain: makeParam(1), connect: vi.fn(), disconnect: vi.fn() };
      gains.push(g);
      return g;
    }),
    createBiquadFilter: vi.fn(() => {
      const f: any = {
        type: 'lowpass',
        frequency: makeParam(0),
        Q: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(f);
      return f;
    }),
    createBuffer: vi.fn((_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len), length: len })),
    createBufferSource: vi.fn(() => {
      const s: any = {
        buffer: null,
        loop: false,
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      sources.push(s);
      return s;
    }),
  };
  vi.stubGlobal('AudioContext', function MockAudioContext() {
    return ctx;
  } as any);
  resetAudioContext();
}

beforeEach(() => installContext());
afterEach(() => {
  vi.unstubAllGlobals();
  resetAudioContext();
});

const rampTargets = (p: Param) => p.linearRampToValueAtTime.mock.calls.map((c) => c[0] as number);

it('sin Web Audio todo es inofensivo', async () => {
  vi.unstubAllGlobals();
  resetAudioContext();
  const s = createBreathSound();
  expect(await s.prepare()).toBe(false);
  expect(() => {
    s.start();
    s.update(0.5, 'inhale');
    s.setMuted(true);
    s.bell('start');
    s.stop();
  }).not.toThrow();
});

it.each([
  ['queda pendiente hasta un gesto', () => new Promise<void>(() => {})],
  ['termina sin reanudar', async () => {}],
  ['falla', async () => Promise.reject(new Error('no'))],
])('prepare avisa que el audio está bloqueado si resume %s', async (_n, resume) => {
  installContext('suspended');
  ctx.resume = vi.fn(resume);
  expect(await createBreathSound().prepare()).toBe(false);
});

it('prepare reanuda un contexto suspendido (se llama desde el toque de Empezar)', async () => {
  installContext('suspended');
  expect(await createBreathSound().prepare()).toBe(true);
  expect(ctx.resume).toHaveBeenCalledTimes(1);
});

it('start: dos osciladores (raíz y quinta) y ruido rosa en bucle con filtro paso-bajo, con fundido de entrada', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start();
  expect(oscs).toHaveLength(2);
  expect(oscs.every((o) => o.type === 'sine' && o.start.mock.calls.length === 1)).toBe(true);
  expect(sources).toHaveLength(1);
  expect(sources[0].loop).toBe(true);
  expect(sources[0].start).toHaveBeenCalledTimes(1);
  expect(filters).toHaveLength(1);
  expect(filters[0].type).toBe('lowpass');
  // El volumen maestro arranca en 0 y sube con rampa: sin clic.
  const master = gains[0];
  expect(master.gain.setValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
  expect(Math.max(...rampTargets(master.gain))).toBeGreaterThan(0);
  const [, t] = master.gain.linearRampToValueAtTime.mock.calls[0];
  expect(t).toBeGreaterThan(ctx.currentTime);
  // Todo llega al destino a través del maestro.
  expect(master.connect).toHaveBeenCalledWith(ctx.destination);
});

it('start repetido no duplica nodos', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start();
  s.start();
  expect(oscs).toHaveLength(2);
  expect(sources).toHaveLength(1);
});

it('update lleva tono, volumen y filtro a los objetivos con suavizado (sin saltos)', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start();
  s.update(1, 'inhale');
  const t = soundTargets(1, 'inhale');
  expect(oscs[0].frequency.setTargetAtTime).toHaveBeenCalledWith(t.rootHz, expect.any(Number), expect.any(Number));
  expect(oscs[1].frequency.setTargetAtTime).toHaveBeenCalledWith(t.fifthHz, expect.any(Number), expect.any(Number));
  expect(filters[0].frequency.setTargetAtTime).toHaveBeenCalledWith(
    t.noiseCutoffHz,
    expect.any(Number),
    expect.any(Number),
  );
  const tc = oscs[0].frequency.setTargetAtTime.mock.calls[0][2];
  expect(tc).toBeGreaterThanOrEqual(0.05);
  expect(oscs[0].frequency.setValueAtTime).not.toHaveBeenCalledWith(t.rootHz, expect.anything()); // nada de saltos
});

it('update antes de start o después de stop no hace nada', async () => {
  const s = createBreathSound();
  await s.prepare();
  expect(() => s.update(0.5, 'hold')).not.toThrow();
  s.start();
  s.stop();
  const calls = oscs[0].frequency.setTargetAtTime.mock.calls.length;
  s.update(0.5, 'hold');
  expect(oscs[0].frequency.setTargetAtTime.mock.calls.length).toBe(calls);
});

it('silenciar baja el maestro a 0 con rampa y sin parar nada; reactivar lo devuelve', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start();
  const master = gains[0];
  const before = master.gain.linearRampToValueAtTime.mock.calls.length;
  s.setMuted(true);
  const muteCall = master.gain.linearRampToValueAtTime.mock.calls[before];
  expect(muteCall[0]).toBe(0);
  expect(oscs.every((o) => o.stop.mock.calls.length === 0)).toBe(true);
  s.setMuted(false);
  const unmute = master.gain.linearRampToValueAtTime.mock.calls[before + 1];
  expect(unmute[0]).toBeGreaterThan(0);
});

it('stop: fundido de salida, para las fuentes después del fundido y permite volver a empezar', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start();
  const master = gains[0];
  s.stop();
  const last = master.gain.linearRampToValueAtTime.mock.calls.at(-1);
  expect(last[0]).toBe(0);
  const fadeEnd = last[1];
  for (const node of [...oscs, sources[0]]) {
    expect(node.stop).toHaveBeenCalledTimes(1);
    expect(node.stop.mock.calls[0][0]).toBeGreaterThanOrEqual(fadeEnd);
  }
  s.start();
  expect(oscs).toHaveLength(4); // nodos nuevos
});

it('campana: parciales con caída natural y fin distinto del inicio; en silencio no suena', async () => {
  const s = createBreathSound();
  await s.prepare();
  const countBefore = oscs.length;
  s.bell('start');
  const startBell = oscs.slice(countBefore);
  expect(startBell.length).toBeGreaterThanOrEqual(2);
  for (const o of startBell) {
    expect(o.start).toHaveBeenCalledTimes(1);
    expect(o.stop.mock.calls[0][0]).toBeGreaterThan(ctx.currentTime + 1); // decae durante más de 1 s
  }
  const decay = gains.at(-1).gain.exponentialRampToValueAtTime.mock.calls.at(-1);
  expect(decay[0]).toBeLessThan(0.01);
  const startFreq = startBell[0].frequency.setValueAtTime.mock.calls[0][0];

  const n2 = oscs.length;
  s.bell('end');
  const endFreq = oscs[n2].frequency.setValueAtTime.mock.calls[0][0];
  expect(endFreq).not.toBe(startFreq);

  s.setMuted(true);
  const n3 = oscs.length;
  s.bell('end');
  expect(oscs.length).toBe(n3);
});

it('pausar (silencio) y terminar no deja mudo el siguiente arranque ni la campana', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start();
  s.setMuted(true); // pausa
  s.stop(); // Terminar estando en pausa
  const masters = gains.length;
  s.start(); // nueva sesión con la misma instancia
  const master = gains[masters];
  const ramp = master.gain.linearRampToValueAtTime.mock.calls[0];
  expect(ramp[0]).toBeGreaterThan(0); // sube, no se queda en 0
  const n = oscs.length;
  s.bell('start');
  expect(oscs.length).toBeGreaterThan(n); // la campana suena
});

it('acorde silencia el ruido rosa; campana dispara campanadas por fase solo en modo campana y no en silencio', async () => {
  const s = createBreathSound();
  await s.prepare();
  s.start('acorde');
  s.update(0.8, 'inhale');
  const noiseTarget = gains[3].gain.setTargetAtTime.mock.calls.at(-1);
  expect(noiseTarget[0]).toBe(0);

  const oscsBefore = oscs.length;
  s.phaseChime('inhale');
  expect(oscs.length).toBe(oscsBefore); // no suena en modo acorde

  s.setMode('campana');
  s.phaseChime('inhale');
  expect(oscs.length).toBeGreaterThan(oscsBefore);

  const mutedBefore = oscs.length;
  s.setMuted(true);
  s.phaseChime('exhale');
  expect(oscs.length).toBe(mutedBefore);
});
