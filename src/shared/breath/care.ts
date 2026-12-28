/**
 * Cuidado con las retenciones según las condiciones del perfil. Es criterio propio y prudente, no una
 * indicación clínica. Los textos no nombran la condición a quien la marcó: otra persona puede ver la pantalla.
 */
import { parseConditions } from '../clinical';
import type { CatalogPatternId, PatternId } from './patterns';
import { isValidPhases, type Phase } from './phases';
import type { Suggestion } from './recommender';

/** `evitar`: marcó embarazo o hipertensión. `sin_dato`: no se pudo leer, que no es lo mismo que «ninguna». */
export type HoldCare = 'libre' | 'evitar' | 'sin_dato';
export type BreathCare = { holds: HoldCare; hideActivation: boolean };

export const CARE_UNREADABLE: BreathCare = { holds: 'sin_dato', hideActivation: true };

export function breathCareFrom(rawConditions: unknown): BreathCare {
  let list = rawConditions ?? [];
  if (typeof list === 'string') {
    try {
      list = list.trim() ? JSON.parse(list) : [];
    } catch {
      return CARE_UNREADABLE;
    }
  }
  if (!Array.isArray(list)) return CARE_UNREADABLE;
  const conditions = parseConditions(list);
  // Una entrada que no se reconoce podría ser justo la que importa.
  if (conditions.length !== new Set(list).size) return CARE_UNREADABLE;
  const pregnant = conditions.includes('embarazo');
  return {
    holds: pregnant || conditions.includes('hipertension') ? 'evitar' : 'libre',
    hideActivation: pregnant,
  };
}

export const hasHolds = (phases: readonly Phase[]): boolean => phases.some((p) => p.type === 'hold');

/** Las mismas fases sin retener; null si el ciclo queda demasiado corto para ser seguro. */
export function withoutHolds(phases: readonly Phase[]): Phase[] | null {
  const next = phases.filter((p) => p.type !== 'hold');
  return isValidPhases(next) ? next : null;
}

const HOLD_FREE: Partial<Record<PatternId, CatalogPatternId>> = {
  '478': 'suave',
  caja: 'coherente',
  pausa_breve: 'suave',
  descanso_exhalar: 'coherente',
};

export function holdFreePattern<T extends PatternId>(id: T): T | CatalogPatternId {
  return HOLD_FREE[id] ?? id;
}

export function careSuggestion<T extends Suggestion>(s: T, care: BreathCare): T {
  return care.holds === 'libre' ? s : { ...s, patternId: holdFreePattern(s.patternId) };
}

const HOLD_NOTE =
  'Lleva retención. Si tienes asma, problemas del corazón o respiratorios, o estás en embarazo, consulta antes.';
const HOLD_NOTE_PROFILE = 'Lleva retención. Por lo que marcaste en tu perfil, consulta antes de usarlo.';
const SWAP_NOTE = 'Elegimos un ritmo sin retener el aire.';
const SWAP_NOTE_PROFILE = 'Elegimos un ritmo sin retener el aire por lo que marcaste en tu perfil.';

export const holdNote = (care: HoldCare): string => (care === 'evitar' ? HOLD_NOTE_PROFILE : HOLD_NOTE);
export const swapNote = (care: HoldCare): string => (care === 'evitar' ? SWAP_NOTE_PROFILE : SWAP_NOTE);
