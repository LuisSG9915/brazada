/**
 * Prácticas intensas: solo adultos, con aviso y confirmación cada vez. Van aparte del catálogo a propósito, para
 * que ninguna regla de los ritmos suaves (sugerencias, enlaces, SOS, modo libre) pueda recibir una por error.
 * Los límites son criterio propio y prudente, no una indicación clínica.
 */
import { cycleMs } from './engine';
import type { Phase } from './phases';

/** Ids guardables en `practice_logs.pattern`, además de `PATTERN_IDS`. */
export const INTENSE_IDS = ['rondas', 'apnea', 'kapalabhati', 'conectada'] as const;
export type IntenseId = (typeof INTENSE_IDS)[number];

export type IntensePractice = {
  label: string;
  description: string;
  /** Se lee antes de empezar, cada vez. */
  risk: string;
  /** La persona elige cuánto dura la retención. */
  hasHold: boolean;
};

export const INTENSE: Record<IntenseId, IntensePractice> = {
  rondas: {
    label: 'Rondas con retención',
    description: 'Tres rondas de respiración rápida y pausa sin aire.',
    risk: 'Puede hacerte perder el conocimiento, incluso sin sentir antes que te falta el aire. También puede causar mareo, hormigueo o calambres.',
    hasHold: true,
  },
  apnea: {
    label: 'Apnea en seco',
    description: 'Seis retenciones iguales con descansos cada vez más cortos.',
    risk: 'Aguantar la respiración puede hacerte perder el conocimiento sin aviso. Nunca la practiques en el agua ni después de respirar rápido.',
    hasHold: true,
  },
  kapalabhati: {
    label: 'Kapalabhati',
    description: 'Tres rondas de exhalaciones cortas y firmes con el abdomen.',
    risk: 'Puede causar mareo, subir la presión y, en casos raros, lesionar un pulmón. No la hagas con hernia.',
    hasHold: false,
  },
  conectada: {
    label: 'Respiración conectada',
    description: 'Cinco minutos de respiración continua, sin pausas.',
    risk: 'Puede causar mareo, hormigueo, calambres o emociones intensas. Si algo te asusta, para.',
    hasHold: false,
  },
};

export const HOLD_OPTIONS = [30, 45, 60, 90] as const;
export type HoldSec = (typeof HOLD_OPTIONS)[number];

export type Step = {
  kind: 'respirar' | 'retener' | 'recuperar' | 'normal';
  /** Desde 1; 0 en la preparación de Apnea y en el cierre. */
  round: number;
  rounds: number;
  ms: number;
  /** null: sin ritmo guiado. */
  phases: Phase[] | null;
  /** Solo en `retener`. */
  lungs: 'vacio' | 'lleno' | null;
};

const REPS = 30;
const CLOSING_S = 60;
const APNEA_RESTS_S = [120, 90, 75, 60, 45, 30];

const FAST: Phase[] = [
  { type: 'inhale', ms: 1500 },
  { type: 'exhale', ms: 1500 },
];
const RECOVERY: Phase[] = [
  { type: 'inhale', ms: 3000 },
  { type: 'hold', ms: 15_000 },
  { type: 'exhale', ms: 4000 },
];
const PUMP: Phase[] = [
  { type: 'exhale', ms: 300 },
  { type: 'inhale', ms: 700 },
];
const CONNECTED: Phase[] = [
  { type: 'inhale', ms: 2000 },
  { type: 'exhale', ms: 2000 },
];

type Turn = Pick<Step, 'round' | 'rounds'>;
const guided = (kind: 'respirar' | 'recuperar', phases: Phase[], times: number, turn: Turn): Step => ({
  ...turn,
  kind,
  phases,
  ms: cycleMs(phases) * times,
  lungs: null,
});
const normal = (seconds: number, turn: Turn): Step => ({
  ...turn,
  kind: 'normal',
  phases: null,
  ms: seconds * 1000,
  lungs: null,
});
const hold = (seconds: number, lungs: 'vacio' | 'lleno', turn: Turn): Step => ({
  ...turn,
  kind: 'retener',
  phases: null,
  ms: seconds * 1000,
  lungs,
});

/** Los pasos de una práctica, con 60 s de respiración normal al final. */
export function buildSteps(id: IntenseId, holdSec: HoldSec): Step[] {
  if (!HOLD_OPTIONS.includes(holdSec)) throw new RangeError('retencion_invalida');
  const steps: Step[] = [];
  const rounds = { rondas: 3, apnea: 6, kapalabhati: 3, conectada: 1 }[id];
  for (let round = 1; round <= rounds; round++) {
    const turn = { round, rounds };
    const last = round === rounds;
    if (id === 'rondas') {
      steps.push(
        guided('respirar', FAST, REPS, turn),
        hold(holdSec, 'vacio', turn),
        guided('recuperar', RECOVERY, 1, turn),
      );
      if (!last) steps.push(normal(15, turn));
    } else if (id === 'apnea') {
      steps.push(normal(APNEA_RESTS_S[round - 1], { round: round - 1, rounds }), hold(holdSec, 'lleno', turn));
    } else if (id === 'kapalabhati') {
      steps.push(guided('respirar', PUMP, REPS, turn));
      if (!last) steps.push(normal(45, turn));
    } else {
      steps.push(guided('respirar', CONNECTED, 75, turn));
    }
  }
  steps.push(normal(CLOSING_S, { round: 0, rounds }));
  return steps;
}

export const stepsMs = (steps: readonly Step[]): number => steps.reduce((sum, s) => sum + s.ms, 0);
