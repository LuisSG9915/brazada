/** Voz de respiración: qué frase toca en cada momento. Las mismas frases y límites que `scripts/voz/generar.py`. */
import type { PhaseType } from './phases';
import type { SessionState } from './session';

export const VOICE_MODES = ['no', 'inicio', 'toda'] as const;
export type VoiceMode = (typeof VOICE_MODES)[number];
export const VOICE_LABEL: Record<VoiceMode, string> = { no: 'No', inicio: 'Al inicio', toda: 'Toda la sesión' };

export const BREATH_WORDS = {
  prepare: { text: 'Busca una postura cómoda.', maxS: 2.5 },
  inhale: { text: 'Inhala.', maxS: 1.15 },
  inhale_topup: { text: 'Y más.', maxS: 0.8 },
  hold: { text: 'Sostén.', maxS: 1.15 },
  exhale: { text: 'Exhala.', maxS: 1.15 },
  closing: { text: 'Vamos cerrando.', maxS: 1.5 },
  end: { text: 'Listo. Respira normal.', maxS: 3 },
} as const satisfies Record<PhaseType | 'prepare' | 'closing' | 'end', { text: string; maxS: number }>;
export type BreathWord = (typeof BREATH_WORDS)[keyof typeof BREATH_WORDS]['text'];

/** Sin arco no hay entrada: «Al inicio» son estos ciclos. */
const INTRO_CYCLES = 3;

/** La palabra de la fase que acaba de empezar; null si en este modo se calla. */
export function phaseWord(
  mode: VoiceMode,
  st: Pick<SessionState, 'part' | 'partCycle' | 'phaseIdx' | 'phase'>,
): BreathWord | null {
  if (mode === 'no') return null;
  if (st.part === 'cierre' && st.partCycle === 0 && st.phaseIdx === 0) return BREATH_WORDS.closing.text;
  const intro = st.part === 'entrada' || (st.part === null && st.partCycle < INTRO_CYCLES);
  return mode === 'toda' || intro ? BREATH_WORDS[st.phase.type].text : null;
}
