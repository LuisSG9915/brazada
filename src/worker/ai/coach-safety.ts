import { hasPregnancyOrLactation, parseConditions } from '../../shared/clinical';
import { ageFromBirthDate, bmiOf, goalBlockedReason, kcalSafetyFloor } from '../../shared/safety';

export type CoachSafety = {
  /** No debe sugerirse déficit, ayuno ni pérdida de peso. */
  blocked: boolean;
  /** Piso calórico diario que el Coach nunca debe rebasar. */
  floor: number;
  /** Línea para el contexto del modelo. */
  line: string;
};

type ProfileInput = {
  sex: string | null; birth_date: string | null; ed_screen_positive: number | null;
  conditions: string | null; height_cm: number | null;
} | null;

/**
 * Seguridad del Coach: con perfil incompleto o ausente se asume lo más conservador
 * (bloqueado y piso de menor del sexo más exigente), nunca lo contrario.
 */
export function coachSafety(profile: ProfileInput, weightKg: number | null, today: string): CoachSafety {
  const age = ageFromBirthDate(profile?.birth_date, today);
  const sex = profile?.sex === 'M' || profile?.sex === 'F' ? profile.sex : null;
  const blocked = !profile || ['perder', 'recomposicion'].some((g) => goalBlockedReason(g, {
    age,
    edScreenPositive: profile.ed_screen_positive === 1,
    pregnantOrLactating: hasPregnancyOrLactation(parseConditions(profile.conditions)),
    bmi: bmiOf(weightKg, profile.height_cm),
  }));
  const floor = sex ? kcalSafetyFloor(sex, age) : Math.max(kcalSafetyFloor('M', age), kcalSafetyFloor('F', age));
  const line = `Seguridad: ${blocked ? 'NO sugieras déficit calórico, ayuno ni cifras de pérdida de peso; prioriza hábitos, descanso y rendimiento. ' : ''}`
    + `Piso calórico diario: ${floor} kcal; nunca recomiendes menos.`;
  return { blocked, floor, line };
}

/** Respuesta segura cuando el modelo propone un total diario por debajo del piso. */
export const coachFloorMessage = (floor: number) =>
  `No puedo darte una cifra de calorías por debajo de tu mínimo de seguridad (${floor} kcal al día). `
  + 'Si quieres cambiar tu peso, conviene hacerlo con un profesional de salud. Mientras tanto puedo ayudarte con hábitos, entrenos y recuperación.';

/** Totales diarios plausibles: de 600 kcal al piso (una comida o colación suelen ser menores a 600). */
const DAILY_MIN = 600;

/** Postfiltro: si la respuesta recomienda un total diario bajo el piso, la sustituye por un mensaje seguro. */
export function guardCoachAnswer(answer: string, floor: number): string {
  for (const m of answer.matchAll(/(\d{1,2}[.,]?\d{3}|\d{3,4})\s*(?:kcal|calor[ií]as|cals?\b)/gi)) {
    const n = Number(m[1].replace(/[.,]/g, ''));
    if (n >= DAILY_MIN && n < floor) return coachFloorMessage(floor);
  }
  return answer;
}

/** Nombre de plan, receta o alimento apto para el prompt: sin comillas, saltos, dos puntos ni controles; máx. 40. */
export const cleanName = (raw: string): string =>
  raw.replace(/[\p{Cc}"“”'`:;<>{}[\]\\]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
