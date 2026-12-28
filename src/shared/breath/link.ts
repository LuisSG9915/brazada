/** Lectura de `/respiracion?p=&t=&m=&go=1`. Lo desconocido se descarta. */
import { PATTERN_IDS, type PatternId } from './patterns';
import type { BreathTrigger } from './recommender';

export const BREATH_DURATIONS = [1, 1.5, 3, 5, 10] as const;
const TRIGGERS: readonly BreathTrigger[] = ['manual', 'post_workout', 'sleep', 'sos', 'night'];

export type BreathLink = {
  patternId: PatternId | null;
  trigger: BreathTrigger;
  minutes: number | null;
  /** Empieza la cuenta sola: solo con SOS o al venir de Buenas noches. */
  autoGo: boolean;
};

export function parseBreathLink(search: string): BreathLink {
  const q = new URLSearchParams(search);
  const patternId = PATTERN_IDS.find((id) => id !== 'libre' && id === q.get('p')) ?? null;
  const trigger = TRIGGERS.find((t) => t === q.get('t')) ?? 'manual';
  const minutes = BREATH_DURATIONS.find((m) => m === Number(q.get('m'))) ?? null;
  const autoGo = patternId !== null && q.get('go') === '1' && (trigger === 'sos' || trigger === 'night');
  return { patternId, trigger, minutes, autoGo };
}
