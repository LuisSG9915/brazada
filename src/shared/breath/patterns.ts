/**
 * Catálogo de protocolos de respiración, por intención. Puro y sin audio licenciado.
 * Los ids `caja`, `478` y `suave` son los de las filas ya guardadas: no cambian.
 * La claim de cada protocolo es modesta a propósito (se muestra «para relajarte», no una cura).
 */
import { parseCustomPhases, type Phase, type PhaseType } from './phases';

export const BREATH_INTENTS = ['calmar', 'dormir', 'energia', 'enfoque', 'recuperar', 'equilibrio', 'libre'] as const;
export type BreathIntent = (typeof BREATH_INTENTS)[number];

export type Airway = 'nariz' | 'boca';

export type BreathPattern = {
  label: string;
  intent: BreathIntent;
  description: string;
  phases: Phase[];
  /** Por dónde entra y sale el aire. */
  airway: { in: Airway; out: Airway };
  /** Tema visual atenuado y cálido (sin luz azul antes de acostarte). */
  night?: boolean;
  /** Solo se ofrece si la persona lo elige expresamente. */
  optIn?: boolean;
  minorAllowed: boolean;
  /** Tope de minutos de una sesión. */
  maxMinutes?: number;
  /** Aviso que hay que mostrar antes de empezar. */
  safety?: string;
};

/** Caja con `seconds` por lado: 3 principiante, 4 estándar, 5–6 avanzado. */
export function boxPhases(seconds: number): Phase[] {
  if (!Number.isInteger(seconds) || seconds < 3 || seconds > 6) throw new RangeError('caja_3_a_6_segundos');
  const ms = seconds * 1000;
  return [
    { type: 'inhale', ms },
    { type: 'hold', ms },
    { type: 'exhale', ms },
    { type: 'hold', ms },
  ];
}

export type CatalogPatternId = 'caja' | '478' | 'suave' | 'suspiro' | 'coherente' | 'bajar' | 'activacion';

export const BREATH_PATTERNS: Record<CatalogPatternId, BreathPattern> = {
  caja: {
    label: 'Caja 4-4-4-4',
    intent: 'enfoque',
    description: 'Inhala, sostén, exhala y sostén, cuatro tiempos cada uno. Para centrar la atención.',
    phases: boxPhases(4),
    airway: { in: 'nariz', out: 'nariz' },
    minorAllowed: true,
  },
  '478': {
    label: '4-7-8',
    intent: 'dormir',
    description: 'Inhala 4, sostén 7, exhala 8. Ritmo largo para relajarte antes de dormir.',
    phases: [
      { type: 'inhale', ms: 4000 },
      { type: 'hold', ms: 7000 },
      { type: 'exhale', ms: 8000 },
    ],
    airway: { in: 'nariz', out: 'boca' },
    night: true,
    minorAllowed: true,
  },
  suave: {
    label: 'Suave 4-6',
    intent: 'calmar',
    description: 'Inhala 4, exhala 6. La exhalación larga baja las revoluciones.',
    phases: [
      { type: 'inhale', ms: 4000 },
      { type: 'exhale', ms: 6000 },
    ],
    airway: { in: 'nariz', out: 'boca' },
    minorAllowed: true,
  },
  suspiro: {
    label: 'Suspiro fisiológico',
    intent: 'calmar',
    description:
      'Doble inhalación por la nariz (larga y un sorbo extra) y exhalación lenta. Un minuto o dos para soltar la tensión.',
    phases: [
      { type: 'inhale', ms: 2000 },
      { type: 'inhale_topup', ms: 1000 },
      { type: 'exhale', ms: 6000 },
    ],
    airway: { in: 'nariz', out: 'boca' },
    minorAllowed: true,
  },
  coherente: {
    label: 'Coherente 5.5',
    intent: 'equilibrio',
    description:
      'Inhala 5.5 y exhala 5.5, sin retenciones: unas 5 respiraciones por minuto. Para sesiones de 5 a 10 minutos.',
    phases: [
      { type: 'inhale', ms: 5500 },
      { type: 'exhale', ms: 5500 },
    ],
    airway: { in: 'nariz', out: 'nariz' },
    minorAllowed: true,
  },
  bajar: {
    label: 'Bajar tras entrenar',
    intent: 'recuperar',
    description: 'Inhala 3 y exhala 6. Exhalar el doble de lo que inhalas ayuda a bajar el ritmo después de entrenar.',
    phases: [
      { type: 'inhale', ms: 3000 },
      { type: 'exhale', ms: 6000 },
    ],
    airway: { in: 'nariz', out: 'boca' },
    minorAllowed: true,
  },
  activacion: {
    label: 'Activación suave',
    intent: 'energia',
    description: 'Inhala 3 y exhala 2, por la nariz, durante un minuto como máximo. Para despertar el cuerpo.',
    phases: [
      { type: 'inhale', ms: 3000 },
      { type: 'exhale', ms: 2000 },
    ],
    airway: { in: 'nariz', out: 'nariz' },
    optIn: true,
    minorAllowed: false,
    maxMinutes: 1,
    safety:
      'Hazla sentado/a, nunca en el agua ni manejando. Si sientes mareo u hormigueo, para y respira normal. No la uses con embarazo, epilepsia o problemas del corazón.',
  },
};

/** Ids guardables en `practice_logs.pattern`: los originales primero, luego los nuevos y `libre` (fases propias). */
export const PATTERN_IDS = ['caja', '478', 'suave', 'suspiro', 'coherente', 'bajar', 'activacion', 'libre'] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

const DEFAULT_MINUTES: Partial<Record<PatternId, number>> = { coherente: 5, suspiro: 1.5, activacion: 1 };

/** Duración con la que se ofrece un ritmo mientras la persona no elija otra. */
export const defaultMinutes = (id: PatternId): number => DEFAULT_MINUTES[id] ?? 3;

export function patternCycleMs(id: CatalogPatternId): number {
  return BREATH_PATTERNS[id].phases.reduce((s, p) => s + p.ms, 0);
}

export function patternsByIntent(intent: BreathIntent): CatalogPatternId[] {
  return (Object.keys(BREATH_PATTERNS) as CatalogPatternId[]).filter((id) => BREATH_PATTERNS[id].intent === intent);
}

/** Micro-indicación bajo la fase («Por la nariz»…); null en retenciones. */
export function airwayHint(id: CatalogPatternId, type: PhaseType): string | null {
  const { airway } = BREATH_PATTERNS[id];
  if (type === 'hold') return null;
  const way = type === 'exhale' ? airway.out : airway.in;
  if (way === 'nariz') return 'Por la nariz';
  return type === 'exhale' ? 'Suelta suave por la boca' : 'Por la boca';
}

/** Fases de un patrón: del catálogo, o las propias (`custom_phases`) si es `libre`. Null si no hay fases seguras. */
export function resolvePhases(id: PatternId, customPhases?: string | null): Phase[] | null {
  if (id === 'libre') return customPhases ? parseCustomPhases(customPhases) : null;
  return BREATH_PATTERNS[id].phases;
}
