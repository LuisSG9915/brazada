import { ageOn } from './dates';
import { hasPregnancyOrLactation } from './clinical';
import { CRISIS_RESOURCES_LINE } from './crisis';

/** Edad mínima para objetivos de déficit calórico. */
export const ADULT_AGE = 18;

/** Preguntas SCOFF adaptadas a español neutro. Dos o más "sí" = cribado positivo. */
export const ED_SCREEN_QUESTIONS = [
  '¿Te provocas el vómito porque te sientes incómodamente lleno/a?',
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
  /** IMC (kg/m²) si se conocen peso y estatura; null si no. */
  bmi?: number | null;
};

export type SafetyBlock = 'menor' | 'embarazo' | 'cribado' | 'bajo_peso' | 'sin_edad' | null;

/** IMC mínimo para permitir objetivos de déficit (OMS: bajo peso < 18.5). */
export const BMI_MIN_FOR_DEFICIT = 18.5;

export function bmiOf(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
  if (!weightKg || !heightCm || weightKg <= 0 || heightCm <= 0) return null;
  const m = heightCm / 100;
  return weightKg / (m * m);
}

export const NO_AGE_MESSAGE =
  'Para calcular metas de déficit necesitamos tu fecha de nacimiento (por seguridad no se permite bajar de peso a menores de 18 años).';

export const LOW_WEIGHT_MESSAGE =
  'Con tu peso y estatura actuales no calculamos metas para bajar de peso. Elige mantener, ganar o rendir y, si tienes dudas, consulta a un profesional de salud.';

const DEFICIT_GOALS = new Set(['perder', 'recomposicion']);

/** Motivo por el que un objetivo de déficit no está permitido, o null si se permite. */
export function goalBlockedReason(goal: string, ctx: SafetyContext): SafetyBlock {
  if (!DEFICIT_GOALS.has(goal)) return null;
  if (ctx.age != null && ctx.age < ADULT_AGE) return 'menor';
  if (ctx.pregnantOrLactating) return 'embarazo';
  if (ctx.edScreenPositive) return 'cribado';
  if (ctx.bmi != null && ctx.bmi < BMI_MIN_FOR_DEFICIT) return 'bajo_peso';
  if (ctx.age == null) return 'sin_edad';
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
  // Edad desconocida: se asume la opción más conservadora (menor).
  const minor = age == null || age < ADULT_AGE;
  if (sex === 'F') return minor ? 1600 : 1200;
  return minor ? 1800 : 1500;
}

export function ageFromBirthDate(birthDate: string | null | undefined, today: string): number | null {
  if (!birthDate) return null;
  const age = ageOn(birthDate, today);
  return Number.isFinite(age) && age >= 0 && age <= 120 ? age : null;
}

/** Días entre cribados de alimentación (SCOFF) antes de sugerir repetirlo. */
export const ED_RESCREEN_DAYS = 180;
/** Un resultado positivo no se reemplaza por uno negativo antes de estos días (repetir el cuestionario hasta salir negativo no apaga las protecciones). */
export const ED_POSITIVE_LOCK_DAYS = 30;

/** True si un cribado positivo hecho en `edScreenAt` aún no puede ser reemplazado por uno negativo. */
export function edPositiveLocked(edScreenAt: string | null | undefined, now: Date): boolean {
  if (!edScreenAt) return false;
  const t = Date.parse(edScreenAt);
  return Number.isFinite(t) && now.getTime() - t < ED_POSITIVE_LOCK_DAYS * 86_400_000;
}

/** True si nunca se hizo el cribado o pasaron más de `ED_RESCREEN_DAYS` desde `edScreenAt` (ISO). */
export function edRescreenDue(edScreenAt: string | null | undefined, now: Date): boolean {
  if (!edScreenAt) return true;
  const t = Date.parse(edScreenAt);
  if (!Number.isFinite(t)) return true;
  return now.getTime() - t > ED_RESCREEN_DAYS * 86_400_000;
}

export const ED_SUPPORT_MESSAGE =
  'Tus respuestas sugieren que sería bueno hablar con un profesional de la salud (psicólogo/a, psiquiatra o nutriólogo/a con experiencia en trastornos de la conducta alimentaria). No calcularemos metas para bajar de peso; la app puede ayudarte a mantener hábitos y entrenar. ' +
  CRISIS_RESOURCES_LINE;
