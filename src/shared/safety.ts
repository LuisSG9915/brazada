import { ageOn } from './dates';
import { hasPregnancyOrLactation } from './clinical';

/** Edad mínima para objetivos de déficit calórico. */
export const ADULT_AGE = 18;

/** Preguntas SCOFF adaptadas a español neutro. Dos o más "sí" = cribado positivo. */
export const ED_SCREEN_QUESTIONS = [
  '¿Te haces vomitar porque te sientes incómodo/a después de comer?',
  '¿Te preocupa haber perdido el control sobre cuánto comes?',
  '¿Has perdido más de 6 kg en los últimos 3 meses?',
  '¿Crees que estás gordo/a aunque otras personas digan que estás delgado/a?',
  '¿Dirías que la comida domina tu vida?',
] as const;

/** Cribado SCOFF positivo: 2 o más respuestas afirmativas. */
export function edScreenPositive(answers: readonly (boolean | null | undefined)[]): boolean {
  return answers.filter((a) => a === true).length >= 2;
}

export type SafetyContext = {
  age: number | null;
  edScreenPositive: boolean;
  /** Embarazo o lactancia: no se calculan déficits. */
  pregnantOrLactating?: boolean;
};

export type SafetyBlock = 'menor' | 'embarazo' | 'cribado' | null;

const DEFICIT_GOALS = new Set(['perder', 'recomposicion']);

/** Motivo por el que un objetivo de déficit no está permitido, o null si se permite. */
export function goalBlockedReason(goal: string, ctx: SafetyContext): SafetyBlock {
  if (!DEFICIT_GOALS.has(goal)) return null;
  if (ctx.age != null && ctx.age < ADULT_AGE) return 'menor';
  if (ctx.pregnantOrLactating) return 'embarazo';
  if (ctx.edScreenPositive) return 'cribado';
  return null;
}

export const PREGNANCY_SUPPORT_MESSAGE =
  'En embarazo o lactancia no calculamos metas para bajar de peso. Elige mantener o rendir y revisa tus metas con tu profesional de salud.';

/** Objetivo efectivo para calcular metas: los objetivos de déficit bloqueados se vuelven "mantener". */
export function effectiveGoal<T extends string>(goal: T, ctx: SafetyContext): T | 'mantener' {
  return goalBlockedReason(goal, ctx) ? 'mantener' : goal;
}

/** Piso calórico diario de seguridad (no es una recomendación nutricional). */
export function kcalSafetyFloor(sex: 'M' | 'F', age: number | null): number {
  const minor = age != null && age < ADULT_AGE;
  if (sex === 'F') return minor ? 1600 : 1200;
  return minor ? 1800 : 1500;
}

export function ageFromBirthDate(birthDate: string | null | undefined, today: string): number | null {
  if (!birthDate) return null;
  const age = ageOn(birthDate, today);
  return Number.isFinite(age) && age >= 0 && age <= 120 ? age : null;
}

export const ED_SUPPORT_MESSAGE =
  'Tus respuestas sugieren que sería bueno hablar con un profesional de la salud (psicólogo/a, psiquiatra o nutriólogo/a con experiencia en trastornos de la conducta alimentaria). No calcularemos metas para bajar de peso; la app puede ayudarte a mantener hábitos y entrenar.';
