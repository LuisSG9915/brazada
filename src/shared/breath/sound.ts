/**
 * Sonido procedural de la respiración: puro, sin Web Audio. Convierte el nivel del pulmón (0..1),
 * la fase y el paisaje sonoro en objetivos de tono, volumen y filtro; define las campanas y genera
 * el ruido rosa. `src/web/breath/audio.ts` los reproduce.
 */
import type { PhaseType } from './phases';

export const SOUNDSCAPE_IDS = ['oleaje', 'acorde', 'campana', 'silencio'] as const;
export type SoundscapeId = (typeof SOUNDSCAPE_IDS)[number];

export const SOUNDSCAPE_LABEL: Record<SoundscapeId, string> = {
  oleaje: 'Oleaje',
  acorde: 'Acorde',
  campana: 'Campana',
  silencio: 'Silencio',
};

export const SOUND = {
  /** Sol3: grave y cálido. */
  rootHz: 196,
  /** Al llenar el pulmón el tono sube menos de un tono entero. */
  pitchRise: 0.08,
  fifthRatio: 1.5,
  noiseMinCutoffHz: 250,
  noiseMaxCutoffHz: 1900,
} as const;

export type ChimeSpec = {
  baseHz: number;
  decayS: number;
  /** Pares [multiplicador de frecuencia, pico de ganancia]. */
  partials: readonly (readonly [number, number])[];
};

export const BELL_SPECS: Record<'start' | 'end', ChimeSpec> = {
  start: {
    baseHz: 528,
    decayS: 3.5,
    partials: [
      [1, 0.12],
      [2, 0.05],
      [2.76, 0.025],
    ],
  },
  end: {
    baseHz: 396,
    decayS: 4.5,
    partials: [
      [1, 0.12],
      [1.5, 0.06],
      [2.4, 0.03],
    ],
  },
};

const PHASE_CHIME_SPECS: Record<PhaseType, ChimeSpec> = {
  inhale: {
    baseHz: 396,
    decayS: 1.4,
    partials: [
      [1, 0.08],
      [2, 0.03],
    ],
  },
  inhale_topup: {
    baseHz: 495,
    decayS: 0.75,
    partials: [
      [1, 0.07],
      [1.5, 0.025],
    ],
  },
  hold: {
    baseHz: 330,
    decayS: 1.2,
    partials: [
      [1, 0.06],
      [1.5, 0.025],
    ],
  },
  exhale: {
    baseHz: 264,
    decayS: 1.8,
    partials: [
      [1, 0.08],
      [1.5, 0.03],
    ],
  },
};

export function phaseChimeSpec(type: PhaseType): ChimeSpec {
  return PHASE_CHIME_SPECS[type];
}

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
 * En `acorde`, el ruido rosa queda en 0. En `campana` y `silencio`, toda la cama continua queda en 0.
 */
export function soundTargets(level: number, type: PhaseType, mode: SoundscapeId = 'oleaje'): SoundTargets {
  const l = clamp01(level);
  const rootHz = SOUND.rootHz * (1 + SOUND.pitchRise * l);
  const fifthHz = rootHz * SOUND.fifthRatio;
  const noiseCutoffHz = SOUND.noiseMinCutoffHz + (SOUND.noiseMaxCutoffHz - SOUND.noiseMinCutoffHz) * l;
  if (mode === 'campana' || mode === 'silencio') {
    return { rootHz, fifthHz, toneGain: 0, fifthGain: 0, noiseCutoffHz, noiseGain: 0 };
  }
  return {
    rootHz,
    fifthHz,
    toneGain: 0.05 + 0.04 * l,
    fifthGain: type === 'hold' ? 0.04 : 0.015 * l,
    noiseCutoffHz,
    noiseGain: mode === 'acorde' ? 0 : 0.03 + 0.06 * l,
  };
}

/** Ruido rosa (filtro de Paul Kellet) acotado a [-1, 1], con fundido en los extremos para que el bucle no haga clic. */
export function fillPinkNoise(out: Float32Array, rand: () => number = Math.random): void {
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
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
