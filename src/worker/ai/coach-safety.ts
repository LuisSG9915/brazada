import {
  ALLERGY_OPTIONS,
  allergyLabel,
  hasPregnancyOrLactation,
  matchesAllergens,
  parseAllergies,
  parseConditions,
} from '../../shared/clinical';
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
  sex: string | null;
  birth_date: string | null;
  ed_screen_positive: number | null;
  conditions: string | null;
  height_cm: number | null;
} | null;

/**
 * Seguridad del Coach: con perfil incompleto o ausente se asume lo más conservador
 * (bloqueado y piso de menor del sexo más exigente), nunca lo contrario.
 */
export function coachSafety(profile: ProfileInput, weightKg: number | null, today: string): CoachSafety {
  const age = ageFromBirthDate(profile?.birth_date, today);
  const sex = profile?.sex === 'M' || profile?.sex === 'F' ? profile.sex : null;
  const blocked =
    !profile ||
    ['perder', 'recomposicion'].some((g) =>
      goalBlockedReason(g, {
        age,
        edScreenPositive: profile.ed_screen_positive === 1,
        pregnantOrLactating: hasPregnancyOrLactation(parseConditions(profile.conditions)),
        bmi: bmiOf(weightKg, profile.height_cm),
      }),
    );
  const floor = sex ? kcalSafetyFloor(sex, age) : Math.max(kcalSafetyFloor('M', age), kcalSafetyFloor('F', age));
  const line =
    `Seguridad: ${blocked ? 'NO sugieras déficit calórico, ayuno ni cifras de pérdida de peso; prioriza hábitos, descanso y rendimiento. ' : ''}` +
    `Piso calórico diario: ${floor} kcal; nunca recomiendes menos.`;
  return { blocked, floor, line };
}

/** Respuesta segura cuando el modelo propone un total diario por debajo del piso. */
export const coachFloorMessage = (floor: number) =>
  `No puedo darte una cifra de calorías por debajo de tu mínimo de seguridad (${floor} kcal al día). ` +
  'Si quieres cambiar tu peso, conviene hacerlo con un profesional de salud. Mientras tanto puedo ayudarte con hábitos, entrenos y recuperación.';

/** Totales diarios plausibles: desde 600 kcal al piso (una comida o colación suelen ser menores a 600). */
const DAILY_MIN = 600;
/** Cifras de 300 a 599 kcal solo cuentan como total diario si el texto cercano dice "al día", "diarias"… */
const DAILY_LOW_MIN = 300;
const DAILY_HINT =
  /al\s+d[ií]a|por\s+d[ií]a|cada\s+d[ií]a|diari|en\s+todo\s+el\s+d[ií]a|solo\s+como|nada\s+m[aá]s\s+que/i;
/** Con la meta bloqueada (TCA, menor, embarazo, IMC bajo) el Coach no debe hablar de ayuno, déficit ni ritmo de pérdida. */
const BLOCKED_TOPICS =
  /ayun|d[eé]ficit|(?:bajar|perder|bajes|pierdas)\s+(?:de\s+)?\d|\d+(?:[.,]\d+)?\s*(?:kg|kilos?)\s*(?:por|a\s+la|cada|\/)\s*semana/i;

/**
 * Postfiltro: si la respuesta recomienda un total diario bajo el piso, o toca ayuno/déficit con la meta bloqueada,
 * la sustituye por un mensaje seguro.
 */
export function guardCoachAnswer(answer: string, floor: number, blocked = false): string {
  if (blocked && BLOCKED_TOPICS.test(answer)) return coachFloorMessage(floor);
  // Miles con punto, coma o espacio (normal, duro o fino): "1,200", "1.200", "1 200".
  for (const m of answer.matchAll(/(\d{1,2}[.,\s\u00a0\u202f]?\d{3}|\d{3,4})\s*(?:kcal|calor[ií]as|cals?\b)/gi)) {
    const n = Number(m[1].replace(/[.,\s\u00a0\u202f]/g, ''));
    if (n >= DAILY_MIN && n < floor) return coachFloorMessage(floor);
    if (n >= DAILY_LOW_MIN && n < DAILY_MIN) {
      const at = m.index ?? 0;
      if (DAILY_HINT.test(answer.slice(Math.max(0, at - 40), at + m[0].length + 40))) return coachFloorMessage(floor);
    }
  }
  return answer;
}

/** Nombre de plan, receta o alimento apto para el prompt: sin comillas, saltos, dos puntos ni controles; máx. 40. */
export const cleanName = (raw: string): string =>
  raw
    .replace(/[\p{Cc}"“”'`:;<>{}[\]\\]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);

/** Palabras que en una frase corriente ("queda clara la idea", "un mero detalle") no son el alimento. */
const AMBIGUOUS = new Set([
  'clara',
  'pan',
  'mero',
  'crema',
  'harina',
  'pasta',
  'torta',
  'pastel',
  'cereal',
  'mani',
  'maní',
]);

/**
 * Las alergias no se mandan al modelo (datos clínicos): si la respuesta nombra un alimento de un alérgeno
 * registrado, se añade un aviso al final. No sustituye la respuesta: solo recuerda revisar etiquetas.
 */
export function allergenNote(answer: string, allergiesRaw: string | null): string {
  const allergies = parseAllergies(allergiesRaw);
  if (allergies.length === 0) return '';
  const trimmed = allergies.filter((id) => ALLERGY_OPTIONS.some((o) => o.id === id));
  const hits = matchesAllergens(
    answer.replace(new RegExp(`\\b(?:${[...AMBIGUOUS].join('|')})\\b`, 'gi'), ' '),
    trimmed,
  );
  if (hits.length === 0) return '';
  const names = hits.map((h) => allergyLabel(h).toLowerCase()).join(', ');
  return `\n\nOjo: en tu perfil registraste alergia a ${names}. Revisa que lo que elijas no lo contenga, también en etiquetas y preparaciones.`;
}
