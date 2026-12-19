/**
 * Sonido procedural de la respiración: puro, sin Web Audio. Convierte el nivel del pulmón (0..1) y la fase
 * en objetivos de tono, volumen y filtro; y genera el ruido rosa. `src/web/breath/audio.ts` los reproduce.
 */
import type { PhaseType } from './phases';

export const SOUND = {
  /** Sol3: grave y cálido. */
  rootHz: 196,
  /** Al llenar el pulmón el tono sube menos de un tono entero. */
  pitchRise: 0.08,
  fifthRatio: 1.5,
  noiseMinCutoffHz: 250,
  noiseMaxCutoffHz: 1900,
} as const;

export type SoundTargets = {
  rootHz: number;
  fifthHz: number;
  toneGain: number;
  fifthGain: number;
  noiseCutoffHz: number;
  noiseGain: number;
};

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/**
 * Inhalar: el tono sube y el «oleaje» (ruido filtrado) se abre. Retener: el tono se queda quieto y la quinta
 * sostiene el armónico. Exhalar: todo baja y se retira, como una ola. Volumen total bajo (< 0.3).
 */
export function soundTargets(level: number, type: PhaseType): SoundTargets {
  const l = clamp01(level);
  const rootHz = SOUND.rootHz * (1 + SOUND.pitchRise * l);
  return {
    rootHz,
    fifthHz: rootHz * SOUND.fifthRatio,
    toneGain: 0.05 + 0.04 * l,
    fifthGain: type === 'hold' ? 0.04 : 0.015 * l,
    noiseCutoffHz: SOUND.noiseMinCutoffHz + (SOUND.noiseMaxCutoffHz - SOUND.noiseMinCutoffHz) * l,
    noiseGain: 0.03 + 0.06 * l,
  };
}

/** Ruido rosa (filtro de Paul Kellet) acotado a [-1, 1], con fundido en los extremos para que el bucle no haga clic. */
export function fillPinkNoise(out: Float32Array, rand: () => number = Math.random): void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  const n = out.length;
  const fade = Math.max(1, Math.floor(n * 0.02));
  for (let i = 0; i < n; i++) {
    const white = rand() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    const edge = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = Math.max(-1, Math.min(1, pink * edge));
  }
}
