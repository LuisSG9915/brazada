import { fillPinkNoise, soundTargets } from '../../shared/breath/sound';
import type { PhaseType } from '../../shared/breath/phases';
import { ensureResumed, getContext } from '../workout-audio';

/**
 * Sonido de la respiración con Web Audio, sin archivos: un acorde suave (raíz + quinta) que sube al
 * inhalar y baja al exhalar, y un «oleaje» de ruido rosa filtrado que se abre y se retira. Campana al
 * empezar y al terminar. Todo con rampas (fundidos) para que no haya clics, y todo inofensivo si el
 * navegador no tiene Web Audio. El contexto se comparte con `workout-audio`.
 *
 * Android: el audio se corta con la pantalla apagada; la sesión mantiene la pantalla encendida (wake lock).
 */
export type BreathSound = {
  /** Llamar dentro del toque de «Empezar»: el navegador solo deja arrancar audio con un gesto. */
  prepare(): Promise<boolean>;
  start(): void;
  update(level: number, type: PhaseType): void;
  setMuted(muted: boolean): void;
  bell(kind: 'start' | 'end'): void;
  stop(): void;
};

const FADE_IN_S = 0.8;
const FADE_OUT_S = 0.6;
const MUTE_S = 0.15;
const SMOOTH_TC = 0.12;
const NOISE_SECONDS = 2;

const BELLS = {
  start: { baseHz: 528, decayS: 3.5, partials: [[1, 0.12], [2, 0.05], [2.76, 0.025]] },
  end: { baseHz: 396, decayS: 4.5, partials: [[1, 0.12], [1.5, 0.06], [2.4, 0.03]] },
} as const;

type Nodes = {
  master: GainNode;
  root: OscillatorNode;
  fifth: OscillatorNode;
  toneGain: GainNode;
  fifthGain: GainNode;
  noise: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  noiseGain: GainNode;
};

export function createBreathSound(): BreathSound {
  let nodes: Nodes | null = null;
  let muted = false;

  const rampMaster = (n: Nodes, ctx: AudioContext, to: number, seconds: number) => {
    const now = ctx.currentTime;
    n.master.gain.cancelScheduledValues(now);
    n.master.gain.setValueAtTime(n.master.gain.value, now);
    n.master.gain.linearRampToValueAtTime(to, now + seconds);
  };

  return {
    async prepare() {
      const ctx = getContext();
      return ctx ? ensureResumed(ctx) : false;
    },

    start() {
      if (nodes) return;
      const ctx = getContext();
      if (!ctx) return;
      try {
        const t = ctx.currentTime;
        const init = soundTargets(0, 'inhale');
        const master = ctx.createGain();
        master.gain.setValueAtTime(0, t);
        master.gain.linearRampToValueAtTime(muted ? 0 : 1, t + FADE_IN_S);
        master.connect(ctx.destination);

        const voice = (hz: number, gain: number) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(hz, t);
          g.gain.setValueAtTime(gain, t);
          osc.connect(g);
          g.connect(master);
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
        noiseGain.connect(master);
        noise.start(t);

        nodes = { master, root: root.osc, fifth: fifth.osc, toneGain: root.g, fifthGain: fifth.g, noise, filter, noiseGain };
      } catch {
        nodes = null; // audio bloqueado o no soportado
      }
    },

    update(level, type) {
      const ctx = getContext();
      if (!nodes || !ctx) return;
      try {
        const t = soundTargets(level, type);
        const now = ctx.currentTime;
        nodes.root.frequency.setTargetAtTime(t.rootHz, now, SMOOTH_TC);
        nodes.fifth.frequency.setTargetAtTime(t.fifthHz, now, SMOOTH_TC);
        nodes.toneGain.gain.setTargetAtTime(t.toneGain, now, SMOOTH_TC);
        nodes.fifthGain.gain.setTargetAtTime(t.fifthGain, now, SMOOTH_TC);
        nodes.filter.frequency.setTargetAtTime(t.noiseCutoffHz, now, SMOOTH_TC);
        nodes.noiseGain.gain.setTargetAtTime(t.noiseGain, now, SMOOTH_TC);
      } catch { /* sin audio */ }
    },

    setMuted(next) {
      muted = next;
      const ctx = getContext();
      if (!nodes || !ctx) return;
      try { rampMaster(nodes, ctx, next ? 0 : 1, MUTE_S); } catch { /* sin audio */ }
    },

    bell(kind) {
      const ctx = getContext();
      if (!ctx || muted) return;
      try {
        const { baseHz, decayS, partials } = BELLS[kind];
        const t = ctx.currentTime;
        for (const [ratio, peak] of partials) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(baseHz * ratio, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, t + decayS);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + decayS + 0.05);
        }
      } catch { /* sin audio */ }
    },

    stop() {
      const ctx = getContext();
      const n = nodes;
      nodes = null;
      muted = false; // la pausa no debe dejar mudo el siguiente arranque
      if (!n || !ctx) return;
      try {
        rampMaster(n, ctx, 0, FADE_OUT_S);
        const end = ctx.currentTime + FADE_OUT_S + 0.05;
        n.root.stop(end);
        n.fifth.stop(end);
        n.noise.stop(end);
        setTimeout(() => {
          for (const node of [n.master, n.root, n.fifth, n.toneGain, n.fifthGain, n.noise, n.filter, n.noiseGain]) {
            try { node.disconnect(); } catch { /* ya desconectado */ }
          }
        }, (FADE_OUT_S + 0.2) * 1000);
      } catch { /* sin audio */ }
    },
  };
}
