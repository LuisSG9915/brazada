import {
  ALLERGY_OPTIONS,
  allergyLabel,
  hasPregnancyOrLactation,
  matchesAllergens,
  mayContainAllergens,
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

/** Una cifra suelta de 600 kcal al piso se toma como total diario; las menores, solo si el texto dice "al día", "diarias"… */
const DAILY_MIN = 600;
const DAILY_HINT =
  /al\s+d[ií]a|por\s+d[ií]a|cada\s+d[ií]a|diari|en\s+todo\s+el\s+d[ií]a|solo\s+como|nada\s+m[aá]s\s+que/i;
/** Con la meta bloqueada (TCA, menor, embarazo, IMC bajo) el Coach no debe hablar de ayuno, déficit ni ritmo de pérdida. */
const BLOCKED_TOPICS =
  /ayun|d[eé]ficit|(?:bajar|perder|bajes|pierdas)\s+(?:de\s+)?\d|\d+(?:[.,]\d+)?\s*(?:kg|kilos?)\s*(?:por|a\s+la|cada|\/)\s*semana/i;

const HUNDREDS: Record<string, number> = {
  cien: 100,
  ciento: 100,
  doscientas: 200,
  trescientas: 300,
  cuatrocientas: 400,
  quinientas: 500,
  seiscientas: 600,
  setecientas: 700,
  ochocientas: 800,
  novecientas: 900,
};
const UNIT = '(?:kcal|kilocalor[ií]as|calor[ií]as|cals?\\b)';
/** "mil doscientas calorías" → "1200 calorías". Solo junto a la unidad, para no tocar el resto. */
const WORD_NUMBER = new RegExp(
  `\\b(?:(mil)(?:\\s+(${Object.keys(HUNDREDS).join('|')}))?|(${Object.keys(HUNDREDS).join('|')}))(?=\\s*${UNIT})`,
  'gi',
);
// Miles con punto, coma o espacio (normal, duro o fino): "1,200", "1.200", "1 200".
const NUM = '(\\d{1,2}[.,\\s\\u00a0\\u202f]\\d{3}|\\d{3,4})';
/** Cifra o rango ("entre 800 y 1200 kcal", "1000-1500 kcal"): de un rango cuenta el extremo menor. */
const KCAL = new RegExp(`(?:${NUM}\\s*(?:${UNIT})?\\s*(?:-|–|—|a|y|o)\\s*)?${NUM}\\s*${UNIT}`, 'gi');

/** Justo antes de la cifra: gasto, avance del día, lo que falta o un ajuste; no es un total recomendado. */
const NOT_A_TOTAL =
  /(?:quem\w*|gast\w*|llevas|llevabas|has\s+(?:comido|consumido|registrado)|com[ií]ste|consumiste|registraste|(?:te\s+)?(?:faltan?|quedan?|sobran?|restan?)|d[eé]ficit|super[aá]vit)(?:\s+[^\s,.;:]+){0,3}\s*$/i;
const NOT_A_TOTAL_AFTER =
  /^\s*(?:quemad|gastad|registrad|consumid|activas|de\s+(?:ejercicio|d[eé]ficit|super[aá]vit))/i;
const ADJUSTMENT =
  /(?:agreg\w*|sum\w*|a[ñn]ad\w*|aument\w*|sub\w*|reduc\w*|baj\w*|quit\w*|rest\w*|m[aá]s|menos|extra)(?:\s+[^\s,.;:]+){0,2}\s*$/i;
const ONE_MEAL =
  /(?:desayuno|comida|cena|colaci[oó]n|platillo|licuado|snack|merienda)\s+(?:\S+\s+)?(?:de|con)\s+(?:unas?\s+)?$/i;

const toNumber = (raw: string) => Number(raw.replace(/[.,\s\u00a0\u202f]/g, ''));

/**
 * Postfiltro: si la respuesta recomienda un total diario bajo el piso, o toca ayuno/déficit con la meta bloqueada,
 * la sustituye por un mensaje seguro. Lo quemado, lo que se lleva o lo que falta sí puede citarse.
 */
export function guardCoachAnswer(answer: string, floor: number, blocked = false): string {
  if (blocked && BLOCKED_TOPICS.test(answer)) return coachFloorMessage(floor);
  const text = answer.replace(WORD_NUMBER, (_m, mil?: string, rest?: string, only?: string) =>
    String((mil ? 1000 : 0) + (HUNDREDS[(rest ?? only ?? '').toLowerCase()] ?? 0)),
  );
  for (const m of text.matchAll(KCAL)) {
    const n = Math.min(...[m[1], m[2]].filter(Boolean).map((x) => toNumber(x!)));
    if (n >= floor) continue;
    const at = m.index ?? 0;
    const end = at + m[0].length;
    // Solo la misma frase: "Quemaste 650 kcal. Come 900 kcal al día" son dos cosas distintas.
    const before = text
      .slice(Math.max(0, at - 60), at)
      .split(/[.;:!?\n]\s/)
      .at(-1)!;
    const after = text.slice(end, end + 40).split(/[.;:!?\n](?:\s|$)/)[0]!;
    if (NOT_A_TOTAL.test(before) || NOT_A_TOTAL_AFTER.test(after)) continue;
    const daily = DAILY_HINT.test(before) || DAILY_HINT.test(after);
    if (daily ? n < DAILY_MIN && ADJUSTMENT.test(before) : n < DAILY_MIN || ONE_MEAL.test(before)) continue;
    return coachFloorMessage(floor);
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
  const text = answer.replace(new RegExp(`\\b(?:${[...AMBIGUOUS].join('|')})\\b`, 'gi'), ' ');
  const hits = [...matchesAllergens(text, trimmed), ...mayContainAllergens(text, trimmed)];
  if (hits.length === 0) return '';
  const names = hits.map((h) => allergyLabel(h).toLowerCase()).join(', ');
  return `\n\nOjo: en tu perfil registraste alergia a ${names}. Revisa que lo que elijas no lo contenga, también en etiquetas y preparaciones.`;
}
