/**
 * Respiración y descanso: patrones propios (sin audio ni clips licenciados) y duraciones.
 * La pantalla dibuja el círculo con CSS y cuenta el tiempo; aquí solo hay datos puros.
 */

export type PracticeKind = 'respiracion' | 'descanso';
export type PracticePattern = 'caja' | '478' | 'suave';

export type BreathingPhase = { kind: 'inhala' | 'sostiene' | 'exhala'; seconds: number };

export const PATTERNS: Record<PracticePattern, { label: string; description: string; phases: BreathingPhase[] }> = {
  caja: {
    label: 'Caja 4-4-4-4',
    description: 'Inhala, sostén, exhala y sostén, cuatro tiempos cada uno. Calma y enfoque.',
    phases: [
      { kind: 'inhala', seconds: 4 }, { kind: 'sostiene', seconds: 4 },
      { kind: 'exhala', seconds: 4 }, { kind: 'sostiene', seconds: 4 },
    ],
  },
  '478': {
    label: '4-7-8',
    description: 'Inhala 4, sostén 7, exhala 8. Ritmo largo para relajarte o dormir.',
    phases: [
      { kind: 'inhala', seconds: 4 }, { kind: 'sostiene', seconds: 7 }, { kind: 'exhala', seconds: 8 },
    ],
  },
  suave: {
    label: 'Suave 4-6',
    description: 'Inhala 4, exhala 6. El deshalo largo baja las revoluciones.',
    phases: [
      { kind: 'inhala', seconds: 4 }, { kind: 'exhala', seconds: 6 },
    ],
  },
};

export const PRACTICE_PATTERNS: PracticePattern[] = ['caja', '478', 'suave'];

/** Duraciones sugeridas de sesión, en minutos. */
export const PRACTICE_DURATIONS = [1, 3, 5] as const;

export const PHASE_LABEL: Record<BreathingPhase['kind'], string> = {
  inhala: 'Inhala', sostiene: 'Sostén', exhala: 'Exhala',
};

/** Segundos de un ciclo completo del patrón. */
export function patternCycleSeconds(pattern: PracticePattern): number {
  return PATTERNS[pattern].phases.reduce((s, p) => s + p.seconds, 0);
}

/** Fase activa dentro de un ciclo: `secondsIntoCycle` va de 0 a `patternCycleSeconds` - 1. */
export function phaseAt(pattern: PracticePattern, secondsIntoCycle: number): { phase: BreathingPhase; index: number; remaining: number } {
  const phases = PATTERNS[pattern].phases;
  let t = ((secondsIntoCycle % patternCycleSeconds(pattern)) + patternCycleSeconds(pattern)) % patternCycleSeconds(pattern);
  for (let i = 0; i < phases.length; i++) {
    if (t < phases[i].seconds) return { phase: phases[i], index: i, remaining: phases[i].seconds - t };
    t -= phases[i].seconds;
  }
  return { phase: phases[0], index: 0, remaining: phases[0].seconds };
}
