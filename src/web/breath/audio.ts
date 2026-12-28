import {
  BELL_SPECS,
  fillPinkNoise,
  phaseChimeSpec,
  soundTargets,
  type ChimeSpec,
  type SoundscapeId,
} from '../../shared/breath/sound';
import type { PhaseType } from '../../shared/breath/phases';
import { getContext } from '../workout-audio';

/**
 * Sonido de la respiración con Web Audio, sin archivos:
 * - `oleaje`: acorde suave (raíz + quinta) + ruido rosa filtrado que sigue al pulmón.
 * - `acorde`: acorde suave sin ruido rosa.
 * - `campana`: sin fondo continuo; campanadas armónicas suaves al cambiar de fase.
 * - `silencio`: sin síntesis activa.
 *
 * Todo pasa por un bus `master` cuando la sesión está viva para que pausa/silencio/stop atenúen
 * tanto la cama continua como las campanas largas. El contexto se comparte con `workout-audio`.
 */
export type BreathSound = {
  /** Llamar dentro del toque de arranque: el navegador solo deja arrancar audio con un gesto. */
  prepare(): Promise<boolean>;
  start(mode?: SoundscapeId): void;
  setMode(mode: SoundscapeId): void;
  update(level: number, type: PhaseType): void;
  setMuted(muted: boolean): void;
  bell(kind: 'start' | 'end'): void;
  phaseChime(type: PhaseType): void;
  stop(): void;
};

const FADE_IN_S = 0.8;
const FADE_OUT_S = 0.6;
const MUTE_S = 0.15;
const RESUME_WAIT_MS = 500;
const SMOOTH_TC = 0.12;
const NOISE_SECONDS = 2;

type Nodes = {
  gen: number;
  master: GainNode;
  root: OscillatorNode | null;
  fifth: OscillatorNode | null;
  toneGain: GainNode | null;
  fifthGain: GainNode | null;
  noise: AudioBufferSourceNode | null;
  filter: BiquadFilterNode | null;
  noiseGain: GainNode | null;
};

export function createBreathSound(): BreathSound {
  let nodes: Nodes | null = null;
  let muted = false;
  let mode: SoundscapeId = 'oleaje';
  let generation = 0;
  let lastLevel = 0;
  let lastType: PhaseType = 'inhale';

  const rampMaster = (n: Nodes, ctx: AudioContext, to: number, seconds: number) => {
    const now = ctx.currentTime;
    n.master.gain.cancelScheduledValues(now);
    n.master.gain.setValueAtTime(n.master.gain.value, now);
    n.master.gain.linearRampToValueAtTime(to, now + seconds);
  };

  const disconnectBed = (n: Nodes) => {
    for (const node of [n.root, n.fifth, n.toneGain, n.fifthGain, n.noise, n.filter, n.noiseGain]) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        /* ya desconectado */
      }
    }
  };

  const stopBed = (n: Nodes, ctx: AudioContext) => {
    const bedGen = n.gen;
    const end = ctx.currentTime + FADE_OUT_S + 0.05;
    const { root, fifth, toneGain, fifthGain, noise, filter, noiseGain } = n;
    n.root = null;
    n.fifth = null;
    n.toneGain = null;
    n.fifthGain = null;
    n.noise = null;
    n.filter = null;
    n.noiseGain = null;
    if (toneGain) {
      const now = ctx.currentTime;
      toneGain.gain.cancelScheduledValues(now);
      toneGain.gain.setTargetAtTime(0, now, SMOOTH_TC);
    }
    if (fifthGain) {
      const now = ctx.currentTime;
      fifthGain.gain.cancelScheduledValues(now);
      fifthGain.gain.setTargetAtTime(0, now, SMOOTH_TC);
    }
    if (noiseGain) {
      const now = ctx.currentTime;
      noiseGain.gain.cancelScheduledValues(now);
      noiseGain.gain.setTargetAtTime(0, now, SMOOTH_TC);
    }
    for (const src of [root, fifth, noise]) {
      if (!src) continue;
      try {
        src.stop(end);
      } catch {
        /* ya detenido */
      }
    }
    setTimeout(
      () => {
        if (nodes?.gen !== bedGen) return;
        for (const node of [root, fifth, toneGain, fifthGain, noise, filter, noiseGain]) {
          if (!node) continue;
          try {
            node.disconnect();
          } catch {
            /* ya desconectado */
          }
        }
      },
      (FADE_OUT_S + 0.2) * 1000,
    );
  };

  const attachBed = (n: Nodes, ctx: AudioContext) => {
    if (n.root) return;
    const t = ctx.currentTime;
    const init = soundTargets(lastLevel, lastType, mode);

    const voice = (hz: number, gain: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(gain, t);
      osc.connect(g);
      g.connect(n.master);
      osc.start(t);
      return { osc, g };
    };
    const root = voice(init.rootHz, init.toneGain);
    const fifth = voice(init.fifthHz, init.fifthGain);

    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
    fillPinkNoise(buffer.getChannelData(0));
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(init.noiseCutoffHz, t);
    filter.Q.setValueAtTime(0.7, t);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(init.noiseGain, t);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(n.master);
    noise.start(t);

    n.root = root.osc;
    n.fifth = fifth.osc;
    n.toneGain = root.g;
    n.fifthGain = fifth.g;
    n.noise = noise;
    n.filter = filter;
    n.noiseGain = noiseGain;
  };

  const applyTargets = (ctx: AudioContext) => {
    if (
      !nodes ||
      !nodes.root ||
      !nodes.fifth ||
      !nodes.toneGain ||
      !nodes.fifthGain ||
      !nodes.filter ||
      !nodes.noiseGain
    )
      return;
    const t = soundTargets(lastLevel, lastType, mode);
    const now = ctx.currentTime;
    nodes.root.frequency.setTargetAtTime(t.rootHz, now, SMOOTH_TC);
    nodes.fifth.frequency.setTargetAtTime(t.fifthHz, now, SMOOTH_TC);
    nodes.toneGain.gain.setTargetAtTime(t.toneGain, now, SMOOTH_TC);
    nodes.fifthGain.gain.setTargetAtTime(t.fifthGain, now, SMOOTH_TC);
    nodes.filter.frequency.setTargetAtTime(t.noiseCutoffHz, now, SMOOTH_TC);
    nodes.noiseGain.gain.setTargetAtTime(t.noiseGain, now, SMOOTH_TC);
  };

  const playSpec = (spec: ChimeSpec) => {
    const ctx = getContext();
    if (!ctx || muted) return;
    try {
      const dest: AudioNode = nodes?.master ?? ctx.destination;
      const t = ctx.currentTime;
      for (const [ratio, peak] of spec.partials) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(spec.baseHz * ratio, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t + spec.decayS);
        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + spec.decayS + 0.05);
      }
    } catch {
      /* sin audio */
    }
  };

  const ensureNodes = (ctx: AudioContext): Nodes => {
    if (nodes) return nodes;
    generation += 1;
    const t = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0, t);
    master.gain.linearRampToValueAtTime(muted ? 0 : 1, t + FADE_IN_S);
    master.connect(ctx.destination);
    nodes = {
      gen: generation,
      master,
      root: null,
      fifth: null,
      toneGain: null,
      fifthGain: null,
      noise: null,
      filter: null,
      noiseGain: null,
    };
    return nodes;
  };

  return {
    async prepare() {
      const ctx = getContext();
      if (!ctx) return false;
      // Sin un gesto, `resume()` puede quedar pendiente para siempre: pasado un momento cuenta como bloqueado.
      if (ctx.state !== 'running')
        await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, RESUME_WAIT_MS))]);
      return (ctx.state as AudioContextState) === 'running';
    },

    start(nextMode: SoundscapeId = 'oleaje') {
      mode = nextMode;
      if (mode === 'silencio') return;
      const ctx = getContext();
      if (!ctx) return;
      try {
        if (nodes) {
          this.setMode(nextMode);
          return;
        }
        const n = ensureNodes(ctx);
        if (mode === 'oleaje' || mode === 'acorde') attachBed(n, ctx);
      } catch {
        nodes = null;
      }
    },

    setMode(nextMode: SoundscapeId) {
      mode = nextMode;
      const ctx = getContext();
      if (!ctx) return;
      try {
        if (mode === 'silencio') {
          if (nodes) {
            rampMaster(nodes, ctx, 0, MUTE_S);
            if (nodes.root) stopBed(nodes, ctx);
          }
          return;
        }
        const n = ensureNodes(ctx);
        rampMaster(n, ctx, muted ? 0 : 1, MUTE_S);
        if (mode === 'campana') {
          if (n.root) stopBed(n, ctx);
        } else if (n.root) {
          applyTargets(ctx);
        } else {
          attachBed(n, ctx);
        }
      } catch {
        /* sin audio */
      }
    },

    update(level, type) {
      lastLevel = level;
      lastType = type;
      if (mode === 'campana' || mode === 'silencio') return;
      const ctx = getContext();
      if (!nodes || !ctx) return;
      try {
        applyTargets(ctx);
      } catch {
        /* sin audio */
      }
    },

    setMuted(next) {
      muted = next;
      const ctx = getContext();
      if (!nodes || !ctx) return;
      try {
        rampMaster(nodes, ctx, next ? 0 : 1, MUTE_S);
      } catch {
        /* sin audio */
      }
    },

    bell(kind) {
      playSpec(BELL_SPECS[kind]);
    },

    phaseChime(type) {
      if (mode !== 'campana') return;
      playSpec(phaseChimeSpec(type));
    },

    stop() {
      const ctx = getContext();
      const n = nodes;
      nodes = null;
      muted = false; // la pausa no debe dejar mudo el siguiente arranque
      generation += 1;
      const stopGen = generation;
      if (!n || !ctx) return;
      try {
        rampMaster(n, ctx, 0, FADE_OUT_S);
        const end = ctx.currentTime + FADE_OUT_S + 0.05;
        for (const src of [n.root, n.fifth, n.noise]) {
          if (!src) continue;
          try {
            src.stop(end);
          } catch {
            /* ya detenido */
          }
        }
        setTimeout(
          () => {
            if (stopGen < generation - 10) return;
            disconnectBed(n);
            try {
              n.master.disconnect();
            } catch {
              /* ya desconectado */
            }
          },
          (FADE_OUT_S + 0.2) * 1000,
        );
      } catch {
        /* sin audio */
      }
    },
  };
}
